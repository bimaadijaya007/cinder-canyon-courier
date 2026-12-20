// The canyon itself: a winding turquoise river between layered red mesas,
// a dirt strip on the home mesa, nine sun-gates, three river camps, and the
// scattered dressing (cacti, rocks, scrub, balloons, birds) that makes the
// place recognisable from the air. Everything is derived from the seed.
//
// Coordinates: x = east, y = up (metres), z = north. Heading 0 flies +z.
// The river floor sits at y=0, the mesa tops at y=MESA_Y. The home strip is
// on the mesa at the origin, pointing north into the canyon mouth.

import { mulberry32, clamp } from './rng.js';

export const MESA_Y = 180;
export const GATE_COUNT = 9;
export const CAMP_COUNT = 3;

// Difficulty changes the weather and the margins, never the geography.
export const DIFFICULTIES = [
  { name: 'Calm Evening', wind: 0.35, gateRadius: 68, fuel: 950, hull: 100, pouchRadius: 105 },
  { name: 'Canyon Breeze', wind: 0.8, gateRadius: 60, fuel: 850, hull: 100, pouchRadius: 92 },
  { name: 'Dust Devil', wind: 1.5, gateRadius: 52, fuel: 760, hull: 80, pouchRadius: 80 },
];

export function buildWorld(seed) {
  const rng = mulberry32(seed * 2654435761 + 97);
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const ampA = 240 + rng() * 90;
  const ampB = 110 + rng() * 70;

  // River centreline. Shifted so the canyon mouth lines up with the strip.
  const rawCentre = (z) =>
    ampA * Math.sin(z * 0.00042 + phaseA) + ampB * Math.sin(z * 0.00113 + phaseB);
  // Centreline blends from x=0 at the strip into the full meander.
  const centre = (z) => {
    const blend = clamp((z - 500) / 2200, 0, 1);
    const smooth = blend * blend * (3 - 2 * blend);
    return (rawCentre(z) - rawCentre(500)) * smooth;
  };

  // Half-width of the canyon floor; it breathes a little along its length.
  const halfWidth = (z) => 205 + 55 * Math.sin(z * 0.0007 + phaseB * 2);

  // Terrain height under a point: river floor, strata wall, mesa top.
  function terrainHeight(x, z) {
    if (z < 420 && Math.abs(x) < 620) return MESA_Y; // home mesa & strip apron
    const d = Math.abs(x - centre(z));
    const hw = halfWidth(z);
    if (d <= hw) return 0;
    if (d >= hw + 330) return MESA_Y;
    const t = (d - hw) / 330;
    // Stepped strata: the wall climbs in benches, like real sandstone.
    const stepped = Math.floor(t * 5) / 5 + (t * 5 - Math.floor(t * 5)) * 0.35 / 5;
    return MESA_Y * clamp(stepped, 0, 1);
  }

  const onRunway = (x, z) => Math.abs(x) <= 26 && z >= -380 && z <= 380;

  // Nine sun-gates threaded down the canyon, alternating offsets so the
  // pilot must bank through the bends rather than fly a straight line.
  const gates = [];
  for (let i = 0; i < GATE_COUNT; i++) {
    const z = 1700 + i * 1350;
    const side = i % 2 === 0 ? 1 : -1;
    gates.push({
      index: i,
      x: centre(z) + side * (55 + rng() * 95),
      y: 88 + rng() * 62,
      z,
      passed: false,
    });
  }

  // Three river camps, each just past a trio of gates, on a sandy bank.
  const camps = [];
  for (let i = 0; i < CAMP_COUNT; i++) {
    const z = 1700 + (i * 3 + 2) * 1350 + 720;
    const side = i % 2 === 0 ? 1 : -1; // same bank as the gate before it
    camps.push({
      index: i,
      x: centre(z) + side * (85 + rng() * 55),
      y: 3,
      z,
      delivered: false,
      bestDrop: null,
      tentHue: rng(),
    });
  }

  // Objective order: three gates, a camp, three gates, a camp, three gates,
  // a camp, then home. This is the mail run the HUD walks the pilot through.
  const objectives = [];
  for (let trio = 0; trio < 3; trio++) {
    for (let k = 0; k < 3; k++) objectives.push({ kind: 'gate', ref: gates[trio * 3 + k] });
    objectives.push({ kind: 'camp', ref: camps[trio] });
  }
  objectives.push({ kind: 'home', ref: { x: 0, y: MESA_Y, z: 0 } });

  // Dressing. Props live on the floor banks, the wall benches and mesa tops.
  const props = [];
  for (let i = 0; i < 900; i++) {
    const z = -700 + rng() * 14800;
    const band = rng();
    let x, y;
    if (band < 0.42) { // river bank
      const side = rng() < 0.5 ? -1 : 1;
      x = centre(z) + side * (95 + rng() * 105);
      y = 0;
    } else if (band < 0.72) { // mesa top
      const side = rng() < 0.5 ? -1 : 1;
      x = centre(z) + side * (560 + rng() * 900);
      y = MESA_Y;
    } else { // wall bench
      const side = rng() < 0.5 ? -1 : 1;
      x = centre(z) + side * (halfWidth(z) + 60 + rng() * 240);
      y = terrainHeight(x, z);
    }
    if (onRunway(x, z)) continue;
    const kindRoll = rng();
    props.push({
      kind: kindRoll < 0.4 ? 'cactus' : kindRoll < 0.72 ? 'rock' : 'scrub',
      x, y, z,
      size: 0.7 + rng() * 1.1,
      lean: (rng() - 0.5) * 0.22,
      shade: rng(),
    });
  }
  props.sort((a, b) => a.z - b.z);

  // Hot-air balloons drifting over the far mesas, and bird flocks.
  const balloons = [];
  for (let i = 0; i < 7; i++) {
    balloons.push({
      x: (rng() - 0.5) * 4200,
      y: 400 + rng() * 240,
      z: 800 + rng() * 12500,
      r: 42 + rng() * 30,
      stripe: Math.floor(rng() * 4),
      drift: 2 + rng() * 3,
    });
  }
  const flocks = [];
  for (let i = 0; i < 6; i++) {
    flocks.push({
      x: centre(1500 + i * 2000) + (rng() - 0.5) * 500,
      y: 210 + rng() * 130,
      z: 1500 + i * 2000 + rng() * 600,
      heading: rng() * Math.PI * 2,
      count: 5 + Math.floor(rng() * 5),
      phase: rng() * Math.PI * 2,
    });
  }

  // Distant butte silhouettes ringing the horizon (drawn by bearing).
  const buttes = [];
  for (let i = 0; i < 26; i++) {
    buttes.push({
      bearing: (i / 26) * Math.PI * 2 + rng() * 0.16,
      width: 0.1 + rng() * 0.17,
      height: 0.05 + rng() * 0.11,
      tone: rng(),
    });
  }

  const clouds = [];
  for (let i = 0; i < 22; i++) {
    clouds.push({
      bearing: rng() * Math.PI * 2,
      elev: 0.14 + rng() * 0.5,
      width: 90 + rng() * 240,
      puff: 3 + Math.floor(rng() * 4),
      shade: rng(),
    });
  }

  return {
    seed, centre, halfWidth, terrainHeight, onRunway,
    gates, camps, objectives, props, balloons, flocks, buttes, clouds,
    runway: { x: 0, y: MESA_Y, z: 0, halfLen: 380, halfWid: 26 },
    canyonEndZ: 1700 + 8 * 1350 + 1600,
  };
}
