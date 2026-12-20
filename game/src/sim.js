// Flight model, mail-drop physics, scoring and the scripted autopilot.
//
// The model is deliberately arcade-honest: throttle drives speed, pitch
// trades speed for height, bank turns the nose, slow flight stalls and
// sinks, and the canyon wind shoves the little biplane around in gusts.
// Everything advances in fixed steps from seeded state only — no wall
// clock, no Math.random — so a sortie replays bit-for-bit.

import { clamp, angleDelta } from './rng.js';
import { MESA_Y, DIFFICULTIES } from './world.js';

export const STALL_SPEED = 23;
export const MAX_SPEED = 82;

export function newSortie(world, difficultyIndex) {
  const diff = DIFFICULTIES[difficultyIndex];
  return {
    world,
    diff,
    difficultyIndex,
    time: 0,
    // Parked at the south end of the mesa strip, nose north.
    x: 0, y: MESA_Y + 3, z: -300,
    heading: 0, pitch: 0, roll: 0,
    speed: 0, throttle: 0, verticalSpeed: 0,
    fuel: diff.fuel, hull: diff.hull,
    airborne: false, landed: false, crashed: false, finished: false,
    objectiveIndex: 0,
    gatesPassed: 0, campsDelivered: 0,
    pouchesLeft: 7, pouchesDropped: 0,
    pouches: [], // falling mail: {x,y,z,vx,vy,vz,spin}
    score: 0, events: [],
    gust: 0, windX: 0, windZ: 0,
    dropCooldown: 0, scrapeCooldown: 0, homePhase: 0, reapproach: false,
    message: 'Throttle up (Shift) and lift off north!',
    messageUntil: 6,
    result: null,
  };
}

export function currentObjective(s) {
  return s.world.objectives[Math.min(s.objectiveIndex, s.world.objectives.length - 1)];
}

function say(s, text, seconds = 4) {
  s.message = text;
  s.messageUntil = s.time + seconds;
}

// Deterministic canyon wind: a slow veer plus seeded gust sine stack.
function updateWind(s) {
  const t = s.time;
  const seedPhase = s.world.seed * 1.37;
  s.gust = Math.sin(t * 0.53 + seedPhase) * 0.55
    + Math.sin(t * 1.31 + seedPhase * 2.1) * 0.3
    + Math.sin(t * 2.7 + seedPhase * 0.7) * 0.15;
  const strength = s.diff.wind * (3.2 + 4.5 * Math.max(0, s.gust));
  // Wind funnels along the canyon, mostly a cross push near the walls.
  s.windX = Math.sin(t * 0.21 + seedPhase) * strength;
  s.windZ = -strength * 0.35;
}

// Where a pouch dropped right now would land (same integrator as the real
// pouch, so the HUD marker never lies).
export function predictDrop(s) {
  let { x, y, z } = s;
  let vx = Math.sin(s.heading) * Math.cos(s.pitch) * s.speed;
  let vy = Math.sin(s.pitch) * s.speed;
  let vz = Math.cos(s.heading) * Math.cos(s.pitch) * s.speed;
  const dt = 1 / 30;
  for (let i = 0; i < 30 * 14; i++) {
    vy -= 9.8 * dt;
    vx *= 1 - 0.12 * dt; vz *= 1 - 0.12 * dt; vy *= 1 - 0.02 * dt;
    x += (vx + s.windX * 0.6) * dt;
    y += vy * dt;
    z += (vz + s.windZ * 0.6) * dt;
    const ground = s.world.terrainHeight(x, z);
    if (y <= ground + 1) return { x, y: ground, z };
  }
  return { x, y, z };
}

export function dropPouch(s) {
  if (!s.airborne || s.pouchesLeft <= 0 || s.dropCooldown > 0 || s.finished) return false;
  s.pouchesLeft--;
  s.pouchesDropped++;
  s.dropCooldown = 1.2;
  s.pouches.push({
    x: s.x, y: s.y - 3, z: s.z,
    vx: Math.sin(s.heading) * Math.cos(s.pitch) * s.speed,
    vy: Math.sin(s.pitch) * s.speed - 1,
    vz: Math.cos(s.heading) * Math.cos(s.pitch) * s.speed,
    spin: 0,
  });
  s.events.push({ type: 'drop' });
  return true;
}

function advanceObjective(s) {
  s.objectiveIndex++;
  const next = currentObjective(s);
  if (next.kind === 'gate') say(s, `Sun-gate ${next.ref.index + 1} ahead — thread the ring!`);
  else if (next.kind === 'camp') say(s, `Mail camp ${next.ref.index + 1}: line up the drop marker, Space to drop!`, 5);
  else say(s, 'All mail delivered — bring her home to the mesa strip!', 6);
}

function finish(s, won, reason) {
  if (s.finished) return;
  s.finished = true;
  s.crashed = !won && reason !== 'out of pouches' && reason !== 'out of fuel';
  let bonus = 0;
  if (won) {
    bonus = Math.round(s.fuel * 1.2 + s.hull * 6 + Math.max(0, 900 - s.time) * 2);
    s.score += bonus;
  }
  s.result = {
    won, reason, score: s.score, bonus,
    gates: s.gatesPassed, camps: s.campsDelivered,
    time: Math.round(s.time * 10) / 10,
    fuelLeft: Math.round(s.fuel * 10) / 10,
    hullLeft: Math.round(s.hull),
    pouchesUsed: s.pouchesDropped,
  };
  s.events.push({ type: won ? 'win' : 'lose' });
}

// One fixed step. `input` = {throttleDelta, pitch, roll, drop} with pitch /
// roll in [-1, 1] (positive pitch = nose up, positive roll = bank right).
export function step(s, input, dt) {
  if (s.finished) return;
  s.time += dt;
  s.dropCooldown = Math.max(0, s.dropCooldown - dt);
  s.scrapeCooldown = Math.max(0, s.scrapeCooldown - dt);
  updateWind(s);

  if (input.drop) dropPouch(s);

  // --- controls ---------------------------------------------------------
  s.throttle = clamp(s.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  if (s.fuel <= 0) s.throttle = 0;
  const targetRoll = input.roll * 1.05;
  s.roll += (targetRoll - s.roll) * Math.min(1, dt * 3.2);
  const targetPitch = input.pitch * 0.52;
  s.pitch += (targetPitch - s.pitch) * Math.min(1, dt * 2.6);

  // --- speed: engine vs drag vs gravity along the flight path -----------
  const engine = s.throttle * 26;
  const drag = 0.0042 * s.speed * s.speed + (s.airborne ? 0 : 1.6);
  const gravityAlong = -Math.sin(s.pitch) * 9.8;
  s.speed = clamp(s.speed + (engine - drag + gravityAlong) * dt, 0, MAX_SPEED);
  if (s.fuel > 0) s.fuel = Math.max(0, s.fuel - dt * (0.25 + s.throttle * 1.15));

  // --- heading from bank (coordinated turn), weaker when slow -----------
  if (s.airborne) {
    const turnRate = Math.tan(s.roll) * 9.8 / Math.max(18, s.speed) * 1.9; // arcade-agile biplane
    s.heading += clamp(turnRate, -1.15, 1.15) * dt;
  }

  // --- velocity ----------------------------------------------------------
  const stalled = s.airborne && s.speed < STALL_SPEED;
  let vy = Math.sin(s.pitch) * s.speed;
  if (stalled) vy -= (STALL_SPEED - s.speed) * 0.55;
  if (!s.airborne) vy = 0;
  s.verticalSpeed = vy;
  const vx = Math.sin(s.heading) * Math.cos(s.pitch) * s.speed;
  const vz = Math.cos(s.heading) * Math.cos(s.pitch) * s.speed;
  const windFactor = s.airborne ? 1 : 0;
  s.x += (vx + s.windX * windFactor) * dt;
  s.z += (vz + s.windZ * windFactor) * dt;
  s.y += vy * dt;

  // --- ground interaction -------------------------------------------------
  const ground = s.world.terrainHeight(s.x, s.z);
  const gearY = ground + 3;
  if (!s.airborne) {
    s.y = gearY;
    // Lift off when fast enough and the pilot pulls (or the strip ends).
    if (s.speed > 34 && (s.pitch > 0.06 || s.z > 360)) {
      s.airborne = true;
      s.y = gearY + 1;
      say(s, 'Airborne! Follow the gold arrow to sun-gate 1.');
      s.events.push({ type: 'takeoff' });
    } else if (s.z > 430 && s.speed <= 34) {
      s.hull -= 35;
      s.speed *= 0.4;
      say(s, 'Ran off the strip into the scrub! Throttle up and pull back.', 5);
      s.events.push({ type: 'thud' });
      s.z = 430;
    }
    // Keep the rollout on the mesa.
    s.x = clamp(s.x, -60, 60);
  } else if (s.y <= gearY) {
    const onStrip = s.world.onRunway(s.x, s.z);
    const aligned = Math.abs(angleDelta(s.heading, 0)) < 0.35
      || Math.abs(angleDelta(s.heading, Math.PI)) < 0.35;
    const gentle = s.verticalSpeed > -7 && Math.abs(s.roll) < 0.35 && s.speed < 58;
    if (onStrip && aligned && gentle && currentObjective(s).kind === 'home') {
      s.y = gearY;
      s.airborne = false;
      s.landed = true;
      s.score += 1500;
      say(s, 'Touchdown! The evening mail run is complete.', 8);
      s.events.push({ type: 'land' });
      finish(s, true, 'landed home');
      return;
    }
    if (gentle && s.speed < 40 && ground >= MESA_Y - 1) {
      // A rough mesa-top arrival: survivable, expensive, and not home.
      s.y = gearY;
      s.airborne = false;
      s.hull -= 18;
      s.speed = Math.min(s.speed, 12);
      say(s, 'Bounced onto the mesa! Take off again and find the strip.', 5);
      s.events.push({ type: 'thud' });
    } else if (s.scrapeCooldown <= 0) {
      const impact = Math.max(0, -s.verticalSpeed) + s.speed * 0.35;
      s.hull -= impact * 0.7;
      s.scrapeCooldown = 0.8;
      s.y = gearY + 6;
      s.pitch = Math.max(s.pitch, 0.12);
      s.speed *= 0.72;
      say(s, ground < 40 ? 'Clipped the river bank!' : 'Scraped the canyon wall!', 3);
      s.events.push({ type: 'thud' });
    } else {
      s.y = gearY + 4;
    }
  }

  if (s.hull <= 0) { finish(s, false, 'hull destroyed'); return; }
  if (s.fuel <= 0 && !s.airborne && s.speed < 2) { finish(s, false, 'out of fuel'); return; }
  if (s.y > 900) s.y = 900;

  // --- falling pouches -----------------------------------------------------
  for (let i = s.pouches.length - 1; i >= 0; i--) {
    const p = s.pouches[i];
    p.vy -= 9.8 * dt;
    p.vx *= 1 - 0.12 * dt; p.vz *= 1 - 0.12 * dt; p.vy *= 1 - 0.02 * dt;
    p.x += (p.vx + s.windX * 0.6) * dt;
    p.y += p.vy * dt;
    p.z += (p.vz + s.windZ * 0.6) * dt;
    p.spin += dt * 6;
    const g = s.world.terrainHeight(p.x, p.z);
    if (p.y <= g + 1) {
      s.pouches.splice(i, 1);
      const obj = currentObjective(s);
      // Credit the nearest undelivered camp, not only the current objective,
      // so a lucky early drop still counts.
      let best = null, bestDist = Infinity;
      for (const camp of s.world.camps) {
        if (camp.delivered) continue;
        const d = Math.hypot(p.x - camp.x, p.z - camp.z);
        if (d < bestDist) { bestDist = d; best = camp; }
      }
      if (best && bestDist <= s.diff.pouchRadius) {
        best.delivered = true;
        best.bestDrop = Math.round(bestDist);
        s.campsDelivered++;
        const points = Math.round(1200 - bestDist * 6);
        s.score += points;
        say(s, `Mail delivered to camp ${best.index + 1}! ${Math.round(bestDist)} m from the fire (+${points})`, 5);
        s.events.push({ type: 'deliver', camp: best.index });
        if (obj.kind === 'camp' && obj.ref === best) advanceObjective(s);
      } else {
        say(s, best ? `Pouch down ${Math.round(bestDist)} m from camp — too far. ${s.pouchesLeft} left.` : 'Pouch lost in the river.', 4);
        s.events.push({ type: 'splash' });
        if (s.pouchesLeft <= 0 && s.campsDelivered < 3 && s.pouches.length === 0) {
          finish(s, false, 'out of pouches');
          return;
        }
      }
    }
  }

  // --- sun-gates -------------------------------------------------------------
  const obj = currentObjective(s);
  if (obj.kind === 'gate' && s.airborne) {
    const g = obj.ref;
    const dist = Math.hypot(s.x - g.x, s.y - g.y, s.z - g.z);
    if (dist <= s.diff.gateRadius) {
      g.passed = true;
      s.gatesPassed++;
      // Centre bonus: threading the middle pays more than clipping the rim.
      const points = Math.round(700 + 500 * (1 - dist / s.diff.gateRadius));
      s.score += points;
      say(s, `Sun-gate ${g.index + 1} threaded! (+${points})`, 3.5);
      s.events.push({ type: 'gate', index: g.index });
      advanceObjective(s);
    }
  }
}

// ---------------------------------------------------------------------------
// Autopilot: a competent mail pilot used for the headless verification
// sortie (?autopilot=1) and to pose the screenshot scenes. Pure pursuit
// with bank/pitch PD, a drop solution from predictDrop, and a proper
// circuit back to the strip: downwind offset, final approach, flare.
// ---------------------------------------------------------------------------
export function autopilotInput(s) {
  const obj = currentObjective(s);
  let tx, ty, tz, cruise = 0.74;
  if (!s.airborne && obj.kind !== 'home') {
    return { throttleDelta: 1, pitch: s.speed > 36 ? 0.75 : 0, roll: 0, drop: false };
  }
  if (obj.kind === 'gate') {
    ({ x: tx, y: ty, z: tz } = obj.ref);
  } else if (obj.kind === 'camp') {
    // Fly a straight run over the camp (aim beyond it); the drop solution
    // decides the release. If we overshoot, climb out and re-approach from
    // the south rather than circling inside the canyon walls.
    cruise = 0.56;
    if (s.z > obj.ref.z + 380) s.reapproach = true;
    if (s.reapproach && s.z < obj.ref.z - 1100) s.reapproach = false;
    if (s.reapproach) {
      tx = s.world.centre(obj.ref.z - 1500); ty = 215; tz = obj.ref.z - 1500;
    } else {
      tx = obj.ref.x; ty = 102; tz = obj.ref.z + 650;
    }
  } else {
    // Home circuit in phases: wide west downwind, base south of the strip,
    // then a northbound final. Phase state prevents circling a waypoint.
    if (s.homePhase === 0) { tx = -1050; ty = 345; tz = -2050; }
    else if (s.homePhase === 1) { tx = 0; ty = 272; tz = -1750; }
    else { tx = 0; ty = MESA_Y - 6; tz = 180; cruise = 0.26; } // aim through the strip
    if (s.homePhase < 2 && Math.hypot(tx - s.x, tz - s.z) < 520) s.homePhase++;
  }

  const desiredHeading = Math.atan2(tx - s.x, tz - s.z);
  const headingErr = angleDelta(s.heading, desiredHeading);
  const dist = Math.hypot(tx - s.x, tz - s.z);
  // Terrain clearance: never aim below the ground under (and just ahead of)
  // the nose until close to the target — the mesa departure and the canyon
  // walls both demand it.
  if (dist > 420) {
    const aheadX = s.x + Math.sin(s.heading) * 320;
    const aheadZ = s.z + Math.cos(s.heading) * 320;
    const floor = Math.max(
      s.world.terrainHeight(s.x, s.z),
      s.world.terrainHeight(aheadX, aheadZ),
    ) + 52;
    ty = Math.max(ty, floor);
  }
  const desiredPitch = clamp(Math.atan2(ty - s.y, Math.max(60, dist)), -0.34, 0.34);
  const roll = clamp(headingErr * 2.4, -1, 1);
  const pitch = clamp(desiredPitch / 0.52 + (ty - s.y) * 0.0012, -1, 1);

  let drop = false;
  if (obj.kind === 'camp' && s.airborne && s.dropCooldown <= 0 && s.pouchesLeft > 0 && s.pouches.length === 0) {
    const predicted = predictDrop(s);
    const miss = Math.hypot(predicted.x - obj.ref.x, predicted.z - obj.ref.z);
    if (miss < 62) drop = true;
  }

  const throttleDelta = s.throttle < cruise ? 1 : s.throttle > cruise + 0.04 ? -1 : 0;
  return { throttleDelta, pitch, roll, drop };
}

// Run a whole sortie headlessly in fixed steps. Returns the result object.
export function runAutopilot(world, difficultyIndex, maxSeconds = 1500) {
  const s = newSortie(world, difficultyIndex);
  const dt = 1 / 60;
  const steps = Math.floor(maxSeconds / dt);
  for (let i = 0; i < steps && !s.finished; i++) {
    step(s, autopilotInput(s), dt);
    s.events.length = 0;
  }
  if (!s.result) {
    s.result = {
      won: false, reason: 'timeout', score: s.score, bonus: 0,
      gates: s.gatesPassed, camps: s.campsDelivered,
      time: Math.round(s.time * 10) / 10,
      fuelLeft: Math.round(s.fuel * 10) / 10,
      hullLeft: Math.round(s.hull), pouchesUsed: s.pouchesDropped,
    };
  }
  return { sortie: s, result: s.result };
}
