// Heads-up display and the paper-and-brass menu screens.
//
// The HUD always answers the brief's three questions — altitude, speed,
// heading — plus where the mail goes next: an objective arrow with range,
// a canyon minimap, fuel/hull bars, throttle, pouches and score. Menus are
// styled like a 1920s air-mail poster over the live canyon scene.

import { clamp, headingDeg, compassPoint, angleDelta } from './rng.js';
import { currentObjective } from './sim.js';
import { DIFFICULTIES } from './world.js';

function panel(ctx, x, y, w, h, alpha = 0.55) {
  ctx.fillStyle = `rgba(36,20,12,${alpha})`;
  ctx.strokeStyle = 'rgba(255,205,130,0.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 9);
  ctx.fill(); ctx.stroke();
}

function bar(ctx, x, y, w, h, frac, colour, label, valueText) {
  ctx.fillStyle = 'rgba(255,240,210,0.92)';
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + h / 2);
  const bx = x + 52;
  ctx.fillStyle = 'rgba(20,12,8,0.75)';
  ctx.beginPath(); ctx.roundRect(bx, y, w, h, 4); ctx.fill();
  ctx.fillStyle = frac < 0.2 ? '#ff6a4d' : colour;
  if (frac > 0.01) {
    ctx.beginPath(); ctx.roundRect(bx + 1, y + 1, (w - 2) * clamp(frac, 0, 1), h - 2, 3); ctx.fill();
  }
  ctx.fillStyle = '#ffe9b8';
  ctx.textAlign = 'right';
  ctx.fillText(valueText, bx + w + 44, y + h / 2);
}

export function drawHud(ctx, W, H, world, sortie, cameraMode, muted) {
  const obj = currentObjective(sortie);
  const target = obj.kind === 'home' ? { x: 0, y: 183, z: 0 } : obj.ref;
  const dist = Math.hypot(target.x - sortie.x, target.z - sortie.z);
  const bearing = Math.atan2(target.x - sortie.x, target.z - sortie.z);
  const relBearing = angleDelta(sortie.heading, bearing);

  // --- heading tape across the top -------------------------------------
  const tapeW = Math.min(460, W * 0.44);
  panel(ctx, W / 2 - tapeW / 2, 12, tapeW, 40, 0.5);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(W / 2 - tapeW / 2, 12, tapeW, 40, 9); ctx.clip();
  const deg = headingDeg(sortie.heading);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const firstTick = Math.floor((deg - 65) / 15) * 15;
  for (let tick = firstTick; tick <= deg + 65; tick += 15) {
    const shown = ((tick % 360) + 360) % 360;
    const d = tick - deg;
    const x = W / 2 + d * (tapeW / 130);
    const major = shown % 45 === 0;
    ctx.strokeStyle = 'rgba(255,233,184,0.85)';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, 38); ctx.lineTo(x, major ? 26 : 32); ctx.stroke();
    if (major) {
      ctx.fillStyle = shown === 0 ? '#ffd24d' : '#ffe9b8';
      ctx.font = '700 14px Georgia, serif';
      ctx.fillText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][shown / 45], x, 22);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffd24d';
  ctx.beginPath();
  ctx.moveTo(W / 2, 52); ctx.lineTo(W / 2 - 7, 40); ctx.lineTo(W / 2 + 7, 40);
  ctx.closePath(); ctx.fill();

  // --- objective banner ---------------------------------------------------
  const objText = obj.kind === 'gate'
    ? `SUN-GATE ${obj.ref.index + 1} OF 9`
    : obj.kind === 'camp'
      ? `MAIL CAMP ${obj.ref.index + 1} OF 3 — SPACE TO DROP`
      : 'LAND ON THE MESA STRIP';
  panel(ctx, W / 2 - 190, 60, 380, 34, 0.5);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(objText, W / 2, 72);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = '#ffcf8a';
  ctx.fillText(`${(dist / 1000).toFixed(2)} km · bearing ${String(headingDeg(bearing)).padStart(3, '0')}°`, W / 2, 88);

  // Objective arrow orbiting the gunsight area.
  const arrowR = Math.min(W, H) * 0.21;
  const ax = W / 2 + Math.sin(relBearing) * arrowR;
  const ay = H * 0.44 - Math.cos(relBearing) * arrowR * 0.72;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(relBearing);
  ctx.fillStyle = '#ffd24d';
  ctx.strokeStyle = 'rgba(90,45,15,0.9)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -17); ctx.lineTo(11, 10); ctx.lineTo(0, 3); ctx.lineTo(-11, 10);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();

  // --- left flight data -----------------------------------------------------
  panel(ctx, 14, 14, 196, 118, 0.52);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const rows = [
    ['ALT', `${Math.round(sortie.y * 3.28)} ft`],
    ['SPEED', `${Math.round(sortie.speed * 2.24)} mph`],
    ['HEADING', `${String(deg).padStart(3, '0')}° ${compassPoint(sortie.heading)}`],
    ['CLIMB', `${sortie.verticalSpeed >= 0 ? '+' : ''}${Math.round(sortie.verticalSpeed * 197)} ft/min`],
  ];
  rows.forEach(([label, value], i) => {
    const y = 34 + i * 26;
    ctx.fillStyle = '#ffcf8a';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillText(label, 28, y);
    ctx.fillStyle = '#fff3d6';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(value, 196, y);
    ctx.textAlign = 'left';
  });
  if (sortie.airborne && sortie.speed < 26) {
    ctx.fillStyle = Math.sin(sortie.time * 8) > 0 ? '#ff6a4d' : '#ffd24d';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STALL — NOSE DOWN!', W / 2, H * 0.3);
  }

  // --- score / progress top right -------------------------------------------
  panel(ctx, W - 210, 14, 196, 118, 0.52);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffcf8a';
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText('SCORE', W - 28, 34);
  ctx.fillStyle = '#fff3d6';
  ctx.font = '800 24px Georgia, serif';
  ctx.fillText(sortie.score.toLocaleString('en-US'), W - 28, 60);
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(`Gates ${sortie.gatesPassed}/9 · Mail ${sortie.campsDelivered}/3`, W - 28, 88);
  const mins = Math.floor(sortie.time / 60);
  const secs = Math.floor(sortie.time % 60);
  ctx.fillText(`Time ${mins}:${String(secs).padStart(2, '0')} · Pouches ${sortie.pouchesLeft}`, W - 28, 110);

  // --- fuel / hull / throttle bottom left ------------------------------------
  panel(ctx, 14, H - 112, 300, 98, 0.52);
  bar(ctx, 26, H - 96, 150, 13, sortie.fuel / sortie.diff.fuel, '#ffb84d', 'FUEL', `${Math.round(sortie.fuel)}`);
  bar(ctx, 26, H - 70, 150, 13, sortie.hull / sortie.diff.hull, '#7dd87d', 'HULL', `${Math.max(0, Math.round(sortie.hull))}`);
  bar(ctx, 26, H - 44, 150, 13, sortie.throttle, '#ffd24d', 'THR', `${Math.round(sortie.throttle * 100)}%`);

  // --- minimap bottom right -----------------------------------------------------
  drawMinimap(ctx, W, H, world, sortie, obj);

  // --- message line ---------------------------------------------------------------
  if (sortie.time < sortie.messageUntil && sortie.message) {
    ctx.font = '700 17px system-ui, sans-serif';
    const w = ctx.measureText(sortie.message).width + 36;
    const msgY = cameraMode === 'cockpit' ? H * 0.615 : H - 58;
    panel(ctx, W / 2 - w / 2, msgY, w, 36, 0.62);
    ctx.fillStyle = '#fff3d6';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(sortie.message, W / 2, (cameraMode === 'cockpit' ? H * 0.615 : H - 58) + 18);
  }

  // Camera / mute hint.
  ctx.fillStyle = 'rgba(255,233,184,0.75)';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${cameraMode === 'cockpit' ? 'COCKPIT' : 'CHASE'} · C camera · H help${muted ? ' · MUTED' : ''}`, 16, H - 122);
}

function drawMinimap(ctx, W, H, world, sortie, obj) {
  const mw = 148, mh = 196;
  const x0 = W - mw - 14, y0 = H - mh - 14;
  panel(ctx, x0, y0, mw, mh, 0.55);
  ctx.fillStyle = '#ffcf8a';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('CINDER CANYON', x0 + 10, y0 + 13);
  // Map z from -1200..14200 to vertical, x from -1600..1600 to horizontal.
  const mx = (x) => x0 + mw / 2 + (x / 1600) * (mw / 2 - 8);
  const mz = (z) => y0 + mh - 12 - ((z + 1200) / 15400) * (mh - 34);
  // River ribbon.
  ctx.strokeStyle = '#35c4bc';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let z = -600; z <= 14000; z += 350) {
    const px = mx(world.centre(z)), py = mz(z);
    if (z === -600) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // Runway.
  ctx.strokeStyle = '#fff3d6';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(mx(0), mz(-380)); ctx.lineTo(mx(0), mz(380)); ctx.stroke();
  // Gates and camps.
  for (const gate of world.gates) {
    ctx.fillStyle = gate.passed ? '#7dd87d' : '#ffd24d';
    ctx.beginPath(); ctx.arc(mx(gate.x), mz(gate.z), 3.4, 0, Math.PI * 2); ctx.fill();
  }
  for (const camp of world.camps) {
    ctx.fillStyle = camp.delivered ? '#7dd87d' : '#ff8a5c';
    ctx.fillRect(mx(camp.x) - 3.4, mz(camp.z) - 3.4, 6.8, 6.8);
  }
  // Objective pulse.
  const target = obj.kind === 'home' ? { x: 0, z: 0 } : obj.ref;
  ctx.strokeStyle = '#ffd24d';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(mx(target.x), mz(target.z), 7 + Math.sin(sortie.time * 5) * 2, 0, Math.PI * 2);
  ctx.stroke();
  // Aircraft arrow.
  ctx.save();
  ctx.translate(mx(sortie.x), mz(sortie.z));
  ctx.rotate(sortie.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -7); ctx.lineTo(4.6, 5); ctx.lineTo(0, 2); ctx.lineTo(-4.6, 5);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillText('N ↑', x0 + mw - 27, y0 + 13);
}

// --- menu screens ---------------------------------------------------------------
function posterPanel(ctx, W, H, w, h) {
  const x = W / 2 - w / 2, y = H / 2 - h / 2;
  ctx.fillStyle = 'rgba(43,24,14,0.88)';
  ctx.strokeStyle = '#c9a24d';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 16); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,205,130,0.5)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.roundRect(x + 9, y + 9, w - 18, h - 18, 11); ctx.stroke();
  return { x, y };
}

export function drawTitle(ctx, W, H, difficultyIndex, seed) {
  ctx.fillStyle = 'rgba(30,14,10,0.34)';
  ctx.fillRect(0, 0, W, H);
  const w = Math.min(680, W * 0.92), h = Math.min(540, H * 0.92);
  const { x, y } = posterPanel(ctx, W, H, w, h);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffcf8a';
  ctx.font = '700 15px Georgia, serif';
  ctx.fillText('· U.S. AIR MAIL · EVENING RUN ·', W / 2, y + 42);
  ctx.fillStyle = '#fff3d6';
  ctx.font = `800 ${Math.min(58, w * 0.088)}px Georgia, serif`;
  ctx.fillText('CINDER CANYON', W / 2, y + 92);
  ctx.fillStyle = '#ffd24d';
  ctx.fillText('COURIER', W / 2, y + 146);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = 'italic 16px Georgia, serif';
  ctx.fillText('Thread nine sun-gates down the river canyon, drop the mail', W / 2, y + 190);
  ctx.fillText('on three camps, and bring her home before dark.', W / 2, y + 214);

  // Difficulty selector.
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = '#ffcf8a';
  ctx.fillText('WEATHER  (← → or 1/2/3)', W / 2, y + 252);
  DIFFICULTIES.forEach((diff, i) => {
    const bw = 178, bh = 44;
    const bx = W / 2 + (i - 1) * (bw + 14) - bw / 2;
    const by = y + 268;
    const selected = i === difficultyIndex;
    ctx.fillStyle = selected ? '#c4502f' : 'rgba(90,55,30,0.7)';
    ctx.strokeStyle = selected ? '#ffd24d' : 'rgba(255,205,130,0.5)';
    ctx.lineWidth = selected ? 2.6 : 1.2;
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 9); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff3d6';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(diff.name, bx + bw / 2, by + bh / 2);
  });

  ctx.fillStyle = '#ffe9b8';
  ctx.font = '600 14.5px system-ui, sans-serif';
  const lines = [
    'Shift / Ctrl or W / S — throttle      Arrows / A D — pitch & bank',
    'Mouse — steer (hold)      Space — drop mail pouch      C — camera',
    'P — pause      R — restart      M — mute      H — help',
  ];
  lines.forEach((line, i) => ctx.fillText(line, W / 2, y + 348 + i * 26));

  const pulse = 0.72 + Math.sin(performance.now() / 380) * 0.28;
  ctx.fillStyle = `rgba(255,210,77,${pulse})`;
  ctx.font = '800 21px Georgia, serif';
  ctx.fillText('PRESS ENTER TO FLY', W / 2, y + h - 58);
  ctx.fillStyle = 'rgba(255,233,184,0.65)';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText(`Canyon seed ${seed} · ?seed=N for a new canyon`, W / 2, y + h - 30);
  void x;
}

export function drawHelp(ctx, W, H) {
  ctx.fillStyle = 'rgba(30,14,10,0.45)';
  ctx.fillRect(0, 0, W, H);
  const w = Math.min(620, W * 0.92), h = Math.min(500, H * 0.9);
  const { y } = posterPanel(ctx, W, H, w, h);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd24d';
  ctx.font = '800 30px Georgia, serif';
  ctx.fillText('PILOT’S NOTES', W / 2, y + 46);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '600 15.5px system-ui, sans-serif';
  const lines = [
    ['Take off', 'Shift for full throttle, pull ↑ once past 75 mph'],
    ['Sun-gates', 'Fly through the gold rings — centre hits pay more'],
    ['Mail drops', 'The gold marker predicts the pouch landing spot'],
    ['Camps', 'Green marker = inside the delivery ring. Space!'],
    ['Wind', 'Gusts funnel along the canyon — crab into them'],
    ['Stall', 'Below ~52 mph she sinks. Nose down, add throttle'],
    ['Landing', 'Slow, level, aligned with the strip, gentle sink'],
    ['Cameras', 'C swaps chase view and the lit cockpit'],
    ['Pause / restart', 'P pauses · R restarts the run · M mutes'],
  ];
  lines.forEach(([label, text], i) => {
    const ly = y + 96 + i * 38;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffcf8a';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(label, W / 2 - 18, ly);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff3d6';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(text, W / 2 + 4, ly);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd24d';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('H or Esc to return to the sky', W / 2, y + h - 34);
}

export function drawEnd(ctx, W, H, sortie) {
  const result = sortie.result;
  if (!result) return;
  ctx.fillStyle = result.won ? 'rgba(30,40,16,0.4)' : 'rgba(40,14,10,0.5)';
  ctx.fillRect(0, 0, W, H);
  const w = Math.min(560, W * 0.92), h = Math.min(460, H * 0.9);
  const { y } = posterPanel(ctx, W, H, w, h);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = result.won ? '#a8e88a' : '#ff9a7a';
  ctx.font = '800 38px Georgia, serif';
  ctx.fillText(result.won ? 'MAIL DELIVERED!' : 'RUN OVER', W / 2, y + 56);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = 'italic 16px Georgia, serif';
  ctx.fillText(
    result.won
      ? 'Nine gates, three camps, one sunset landing.'
      : `The evening ended early: ${result.reason}.`,
    W / 2, y + 94,
  );
  const mins = Math.floor(result.time / 60);
  const secs = Math.floor(result.time % 60);
  const rows = [
    ['Sun-gates', `${result.gates} / 9`],
    ['Camps supplied', `${result.camps} / 3`],
    ['Pouches used', String(result.pouchesUsed)],
    ['Flight time', `${mins}:${String(secs).padStart(2, '0')}`],
    ['Fuel left', String(Math.round(result.fuelLeft))],
    ['Hull left', String(Math.max(0, result.hullLeft))],
    ...(result.won ? [['Landing bonus', `+${result.bonus.toLocaleString('en-US')}`]] : []),
  ];
  rows.forEach(([label, value], i) => {
    const ly = y + 136 + i * 32;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffcf8a';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(label, W / 2 - 170, ly);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff3d6';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText(value, W / 2 + 170, ly);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd24d';
  ctx.font = '800 30px Georgia, serif';
  ctx.fillText(`SCORE ${result.score.toLocaleString('en-US')}`, W / 2, y + h - 84);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('Enter — fly again · R — restart', W / 2, y + h - 40);
}

export function drawPaused(ctx, W, H) {
  ctx.fillStyle = 'rgba(30,14,10,0.45)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff3d6';
  ctx.font = '800 44px Georgia, serif';
  ctx.fillText('PAUSED', W / 2, H / 2 - 24);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('P or Esc to resume · R to restart', W / 2, H / 2 + 24);
}
