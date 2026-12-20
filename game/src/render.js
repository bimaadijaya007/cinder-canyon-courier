// Pseudo-3D canvas renderer for the golden-hour canyon.
//
// The world is real 3D coordinates (see world.js); this module projects
// them through a banked camera. Terrain is drawn as cross-section slices
// along the river, far to near, so the strata walls, turquoise water and
// mesa tops layer correctly. Gates, camps, props, balloons and birds are
// projected sprites sorted by depth. The biplane itself is a detailed
// hand-drawn canvas illustration in chase view; cockpit view swaps it for
// a lit instrument panel and windshield frame.

import { clamp, lerp, hash01, angleDelta } from './rng.js';
import { MESA_Y } from './world.js';
import { currentObjective, predictDrop } from './sim.js';

// Sunset palette. Rock bands cycle through these sandstone strata.
const STRATA = ['#8a3b22', '#a34a28', '#c05f33', '#d17a45', '#e09a5f', '#b65330'];
const HAZE = [244, 178, 128];

function mixHaze(hex, t) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  const k = clamp(t, 0, 0.82);
  return `rgb(${Math.round(lerp(r, HAZE[0], k))},${Math.round(lerp(g, HAZE[1], k))},${Math.round(lerp(b, HAZE[2], k))})`;
}

// Camera basis from heading/pitch/roll. Forward, right and up are unit
// vectors; roll rotates right/up around forward so the horizon banks.
export function makeCamera(sortie, mode, W, H) {
  const { heading: h } = sortie;
  const p = sortie.pitch - (mode === 'cockpit' ? 0.02 : 0.13); // look slightly down
  const r = sortie.roll * 0.62; // horizon banks less than the aircraft
  const fwd = [Math.sin(h) * Math.cos(p), Math.sin(p), Math.cos(h) * Math.cos(p)];
  let right = [Math.cos(h), 0, -Math.sin(h)];
  let up = [ // fwd x right
    fwd[1] * right[2] - fwd[2] * right[1],
    fwd[2] * right[0] - fwd[0] * right[2],
    fwd[0] * right[1] - fwd[1] * right[0],
  ];
  const cr = Math.cos(r), sr = Math.sin(r);
  const right2 = right.map((v, i) => v * cr + up[i] * sr);
  const up2 = up.map((v, i) => v * cr - right[i] * sr);
  right = right2; up = up2;

  let pos;
  if (mode === 'cockpit') {
    pos = [sortie.x + up[0] * 2.2, sortie.y + 2.2, sortie.z + up[2] * 2.2];
  } else {
    // Chase: behind and above, looking slightly down the flight path.
    pos = [
      sortie.x - fwd[0] * 40 + up[0] * 13,
      sortie.y - fwd[1] * 40 + 13,
      sortie.z - fwd[2] * 40 + up[2] * 13,
    ];
  }
  const focal = H * 1.12;
  const cx = W / 2, cy = H * (mode === 'cockpit' ? 0.46 : 0.44);
  return {
    pos, fwd, right, up, focal, cx, cy, W, H, mode, camPitch: p, camRoll: r,
    project(x, y, z) {
      const dx = x - pos[0], dy = y - pos[1], dz = z - pos[2];
      const cz = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
      if (cz < 3) return null;
      const px = dx * right[0] + dy * right[1] + dz * right[2];
      const py = dx * up[0] + dy * up[1] + dz * up[2];
      return { x: cx + (px / cz) * focal, y: cy - (py / cz) * focal, z: cz, scale: focal / cz };
    },
  };
}

function poly(ctx, points, fill) {
  if (points.some((p) => !p)) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fill();
}

// --- sky, sun, distant buttes, clouds --------------------------------------
function drawSky(ctx, cam, world, sortie, time) {
  const { W, H } = cam;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#2e2a5e');
  grad.addColorStop(0.34, '#7a3d6e');
  grad.addColorStop(0.55, '#c85a4e');
  grad.addColorStop(0.72, '#f08a4b');
  grad.addColorStop(0.86, '#ffc46b');
  grad.addColorStop(1, '#ffe3a3');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Horizon line moves with pitch and tilts with bank.
  const horizonY = cam.cy + Math.tan(cam.camPitch) * cam.focal * 0.92;
  ctx.save();
  ctx.translate(W / 2, horizonY);
  ctx.rotate(cam.camRoll);

  // Sun low in the west (bearing -PI/2): a big disc with a halo, placed by
  // relative bearing so turning toward it really brings it into frame.
  const sunDelta = angleDelta(sortie.heading, -0.38);
  const sunX = Math.tan(clamp(sunDelta, -1.2, 1.2)) * cam.focal;
  if (Math.abs(sunDelta) < 1.25) {
    const halo = ctx.createRadialGradient(sunX, -H * 0.06, 10, sunX, -H * 0.06, H * 0.55);
    halo.addColorStop(0, 'rgba(255,236,180,0.95)');
    halo.addColorStop(0.25, 'rgba(255,190,110,0.45)');
    halo.addColorStop(1, 'rgba(255,160,90,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sunX - H * 0.55, -H * 0.61, H * 1.1, H * 1.1);
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath(); ctx.arc(sunX, -H * 0.06, H * 0.085, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath(); ctx.arc(sunX, -H * 0.06, H * 0.068, 0, Math.PI * 2); ctx.fill();
  }

  // Clouds: flat-bottomed sunset puffs at fixed bearings.
  for (const cloud of world.clouds) {
    const d = angleDelta(sortie.heading, cloud.bearing);
    if (Math.abs(d) > 1.15) continue;
    const x = Math.tan(d) * cam.focal;
    const y = -cloud.elev * H - 26;
    const w = cloud.width * 0.72 * (H / 720);
    ctx.fillStyle = cloud.shade < 0.5 ? 'rgba(255,183,140,0.5)' : 'rgba(214,120,130,0.42)';
    for (let i = 0; i < cloud.puff; i++) {
      const px = x + (i - (cloud.puff - 1) / 2) * w * 0.24;
      const pr = w * (0.2 + hash01(i * 31 + Math.round(cloud.bearing * 100)) * 0.14);
      ctx.beginPath(); ctx.ellipse(px, y - pr * 0.25, pr, pr * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillRect(x - w / 2, y - 3, w, 5);
  }

  // Distant butte silhouettes with flat tops and strata lines.
  for (const butte of world.buttes) {
    const d = angleDelta(sortie.heading, butte.bearing);
    if (Math.abs(d) > 1.2) continue;
    const x = Math.tan(d) * cam.focal;
    const w = butte.width * cam.focal;
    const hgt = butte.height * H * 1.05;
    const tone = butte.tone < 0.5 ? 'rgba(146,76,72,0.72)' : 'rgba(168,92,74,0.68)';
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, 6);
    ctx.lineTo(x - w * 0.34, -hgt);
    ctx.lineTo(x + w * 0.3, -hgt);
    ctx.lineTo(x + w / 2, 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,190,130,0.35)';
    ctx.fillRect(x - w * 0.34, -hgt, w * 0.64, 4);
    ctx.fillStyle = 'rgba(80,36,48,0.4)';
    ctx.fillRect(x - w * 0.4, -hgt * 0.55, w * 0.8, 3);
    ctx.fillRect(x - w * 0.45, -hgt * 0.3, w * 0.9, 3);
  }
  ctx.restore();
  return horizonY;
}

// --- terrain slices ----------------------------------------------------------
// Cross-section offsets across the canyon, as [lateral, height] pairs from
// far west mesa to far east mesa. Heights step up the strata wall.
function crossSection(world, z) {
  const c = world.centre(z);
  const hw = world.halfWidth(z);
  const homeMesa = z < 420;
  const pts = [];
  const lateral = [-2400, -1150, -hw - 330, -hw - 215, -hw - 120, -hw - 45, -hw, -54, 0, 54, hw, hw + 45, hw + 120, hw + 215, hw + 330, 1150, 2400];
  for (const off of lateral) {
    const x = c + off;
    let y;
    if (homeMesa && Math.abs(x) < 1500) y = MESA_Y;
    else if (Math.abs(off) <= 54) y = 1.5; // river surface
    else y = world.terrainHeight(x, z);
    pts.push([x, y, off]);
  }
  return pts;
}

const BAND_FILL = [
  '#c98a54', // far mesa
  '#c98a54', '#a34a28', '#c05f33', '#d17a45', '#8a3b22', // west wall strata
  '#d9a05f', // west bank sand
  '#1f8a8c', // river west half
  '#27a3a0', // river east half
  '#d9a05f', // east bank
  '#8a3b22', '#d17a45', '#c05f33', '#a34a28', // east wall
  '#c98a54', '#c98a54',
];

function drawTerrain(ctx, cam, world, sortie, time) {
  // Slice positions: dense near the camera, sparse far away, both ways so
  // the return flight south is covered too.
  const zs = [];
  const z0 = Math.floor((sortie.z - 900) / 150) * 150;
  for (let z = z0; z < sortie.z + 9500; z += z < sortie.z + 1800 ? 150 : 340) zs.push(z);
  const slices = zs.map((z) => ({
    z,
    pts: crossSection(world, z),
    dist: Math.hypot(world.centre(z) - cam.pos[0], z - cam.pos[2]),
  }));
  slices.sort((a, b) => b.dist - a.dist);
  const byZ = new Map(slices.map((s) => [s.z, s]));

  for (const slice of slices) {
    const nextZ = zs[zs.indexOf(slice.z) + 1];
    if (nextZ === undefined) continue;
    const next = byZ.get(nextZ);
    const haze = clamp(slice.dist / 9500, 0, 1) * 0.78;
    for (let i = 0; i < slice.pts.length - 1; i++) {
      const a = slice.pts[i], b = slice.pts[i + 1];
      const a2 = next.pts[i], b2 = next.pts[i + 1];
      const quad = [
        cam.project(a[0], a[1], slice.z),
        cam.project(b[0], b[1], slice.z),
        cam.project(b2[0], b2[1], nextZ),
        cam.project(a2[0], a2[1], nextZ),
      ];
      if (quad.some((p) => !p)) continue;
      // Slight per-slice shade jitter keeps the strata from looking flat.
      const jitter = hash01(Math.round(slice.z / 150) * 17 + i * 131);
      let fill = BAND_FILL[i];
      if (slice.z < 420 && i >= 6 && i <= 9) fill = '#c98a54'; // home mesa, no river
      if ((i === 7 || i === 8) && slice.z >= 420) {
        // River: turquoise with a moving sparkle sheen.
        const sparkle = 0.5 + 0.5 * Math.sin(time * 2.2 + slice.z * 0.02 + jitter * 9);
        fill = sparkle > 0.86 ? '#7fe0d4' : (i === 7 ? '#1f8a8c' : '#27a3a0');
      }
      ctx.globalAlpha = 1;
      poly(ctx, quad, mixHaze(fill, haze + (jitter - 0.5) * 0.13));
    }
  }
  ctx.globalAlpha = 1;
}

// --- runway, hangar, windsock ------------------------------------------------
function drawRunway(ctx, cam, world, time) {
  const { runway } = world;
  const corners = [
    cam.project(-runway.halfWid, MESA_Y + 0.6, -runway.halfLen),
    cam.project(runway.halfWid, MESA_Y + 0.6, -runway.halfLen),
    cam.project(runway.halfWid, MESA_Y + 0.6, runway.halfLen),
    cam.project(-runway.halfWid, MESA_Y + 0.6, runway.halfLen),
  ];
  if (!corners.some((p) => !p)) {
    poly(ctx, corners, '#e8cf9e');
    // Edge stones and centreline dashes.
    for (let z = -360; z <= 360; z += 60) {
      const c = cam.project(0, MESA_Y + 0.8, z);
      const c2 = cam.project(0, MESA_Y + 0.8, z + 30);
      if (c && c2) {
        ctx.strokeStyle = 'rgba(255,252,240,0.9)';
        ctx.lineWidth = Math.max(1, c.scale * 2.4);
        ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c2.x, c2.y); ctx.stroke();
      }
      for (const side of [-1, 1]) {
        const e = cam.project(side * runway.halfWid, MESA_Y + 1.6, z);
        if (e) {
          ctx.fillStyle = '#fff7e0';
          ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(1, e.scale * 1.5), 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    // Threshold chevrons at the south end.
    for (let i = -2; i <= 2; i++) {
      const a = cam.project(i * 9, MESA_Y + 0.8, -370);
      const b = cam.project(i * 9, MESA_Y + 0.8, -318);
      if (a && b) {
        ctx.strokeStyle = '#b65330';
        ctx.lineWidth = Math.max(1, a.scale * 3.4);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
  }
  // Hangar: a red barn with a cream roof west of the strip.
  drawBox(ctx, cam, -105, MESA_Y, -210, 46, 24, 60, '#9c3d2a', '#e8d9b0');
  drawBox(ctx, cam, 92, MESA_Y, 150, 30, 16, 40, '#8a5a34', '#d9c08a');
  // Windsock, streaming with the gust.
  const poleBase = cam.project(52, MESA_Y, -330);
  const poleTop = cam.project(52, MESA_Y + 17, -330);
  if (poleBase && poleTop) {
    ctx.strokeStyle = '#5a4030';
    ctx.lineWidth = Math.max(1, poleBase.scale * 0.7);
    ctx.beginPath(); ctx.moveTo(poleBase.x, poleBase.y); ctx.lineTo(poleTop.x, poleTop.y); ctx.stroke();
    const wave = Math.sin(time * 5) * 0.18;
    const sockEnd = cam.project(52 + 13, MESA_Y + 15.4 + wave * 4, -330 + 4);
    if (sockEnd) {
      ctx.strokeStyle = '#ff7a3c';
      ctx.lineWidth = Math.max(2, poleBase.scale * 2.6);
      ctx.beginPath(); ctx.moveTo(poleTop.x, poleTop.y); ctx.lineTo(sockEnd.x, sockEnd.y); ctx.stroke();
      ctx.strokeStyle = '#fff3d6';
      ctx.lineWidth = Math.max(1, poleBase.scale * 1.6);
      const mid = { x: (poleTop.x + sockEnd.x) / 2, y: (poleTop.y + sockEnd.y) / 2 };
      ctx.beginPath(); ctx.moveTo(mid.x, mid.y); ctx.lineTo(sockEnd.x, sockEnd.y); ctx.stroke();
    }
  }
}

function drawBox(ctx, cam, x, y, z, w, h, d, wall, roof) {
  const hw = w / 2, hd = d / 2;
  const p = (dx, dy, dz) => cam.project(x + dx, y + dy, z + dz);
  const faces = [
    { pts: [p(-hw, 0, hd), p(hw, 0, hd), p(hw, h, hd), p(-hw, h, hd)], fill: wall },
    { pts: [p(hw, 0, -hd), p(hw, 0, hd), p(hw, h, hd), p(hw, h, -hd)], fill: wall },
    { pts: [p(-hw, h, -hd), p(hw, h, -hd), p(hw, h + h * 0.34, 0), p(-hw, h + h * 0.34, 0)], fill: roof },
    { pts: [p(hw, h, hd), p(-hw, h, hd), p(-hw, h + h * 0.34, 0), p(hw, h + h * 0.34, 0)], fill: roof },
  ];
  for (const face of faces) if (!face.pts.some((q) => !q)) poly(ctx, face.pts, face.fill);
}

// --- sun-gates, camps, props, balloons, birds --------------------------------
function drawGate(ctx, cam, gate, isTarget, radius, time) {
  const centre = cam.project(gate.x, gate.y, gate.z);
  if (!centre || centre.z > 9000 || centre.z < 170) return;
  const r = radius * centre.scale;
  if (r < 2) return;
  const pulse = isTarget ? 1 + Math.sin(time * 4) * 0.045 : 1;
  // Sun rays around the ring.
  ctx.strokeStyle = gate.passed ? 'rgba(140,220,170,0.5)' : 'rgba(255,190,80,0.75)';
  ctx.lineWidth = Math.max(1, r * 0.045);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + time * 0.25;
    ctx.beginPath();
    ctx.moveTo(centre.x + Math.cos(a) * r * 1.08, centre.y + Math.sin(a) * r * 1.08);
    ctx.lineTo(centre.x + Math.cos(a) * r * 1.34, centre.y + Math.sin(a) * r * 1.34);
    ctx.stroke();
  }
  // Glowing ring: wide soft halo, bright core, translucent disc.
  ctx.fillStyle = gate.passed ? 'rgba(140,230,180,0.10)' : 'rgba(255,205,90,0.13)';
  ctx.beginPath(); ctx.arc(centre.x, centre.y, r * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = gate.passed ? 'rgba(150,235,185,0.85)' : 'rgba(255,170,50,0.55)';
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.beginPath(); ctx.arc(centre.x, centre.y, r * pulse, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = gate.passed ? '#d8ffe8' : '#ffe9a8';
  ctx.lineWidth = Math.max(1.5, r * 0.055);
  ctx.beginPath(); ctx.arc(centre.x, centre.y, r * pulse, 0, Math.PI * 2); ctx.stroke();
  // Number pennant at the top of the ring.
  if (r > 16) {
    ctx.fillStyle = '#7a2d1e';
    ctx.font = `700 ${Math.max(11, r * 0.34)}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(gate.index + 1), centre.x, centre.y - r * pulse - r * 0.22);
  }
}

function drawCamp(ctx, cam, camp, isTarget, time) {
  const base = cam.project(camp.x, camp.y, camp.z);
  if (!base || base.z > 8000) return;
  const s = base.scale;
  // Target rings painted on the sand.
  for (const [rr, col] of [[58, 'rgba(255,240,200,0.5)'], [38, 'rgba(220,90,50,0.55)'], [18, 'rgba(255,240,200,0.7)']]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1, s * 2.2);
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, rr * s, rr * s * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Tents: canvas A-frames in cream and rust.
  const tents = [[-34, 10, '#e8d9b0'], [30, 22, '#c96a3f'], [-6, 42, '#e0c896']];
  for (const [ox, oz, col] of tents) {
    const a = cam.project(camp.x + ox - 11, camp.y, camp.z + oz);
    const b = cam.project(camp.x + ox + 11, camp.y, camp.z + oz);
    const top = cam.project(camp.x + ox, camp.y + 13, camp.z + oz);
    if (a && b && top) poly(ctx, [a, b, top], col);
    const door = cam.project(camp.x + ox, camp.y + 6, camp.z + oz - 1);
    if (door) {
      ctx.fillStyle = 'rgba(70,40,25,0.85)';
      ctx.beginPath(); ctx.ellipse(door.x, door.y, 3.4 * s, 5.5 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Campfire with rising smoke puffs and a warm glow.
  const fire = cam.project(camp.x, camp.y + 2, camp.z);
  if (fire) {
    const glow = ctx.createRadialGradient(fire.x, fire.y, 1, fire.x, fire.y, Math.max(6, 26 * s));
    glow.addColorStop(0, 'rgba(255,190,90,0.85)');
    glow.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(fire.x, fire.y, Math.max(6, 26 * s), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffcf6e';
    ctx.beginPath(); ctx.ellipse(fire.x, fire.y, 3 * s, 5.5 * s * (1 + Math.sin(time * 9) * 0.2), 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 4; i++) {
      const rise = ((time * 0.14 + i * 0.25) % 1);
      const smoke = cam.project(camp.x + rise * 22, camp.y + 8 + rise * 46, camp.z);
      if (smoke) {
        ctx.fillStyle = `rgba(240,225,210,${0.34 * (1 - rise)})`;
        ctx.beginPath(); ctx.arc(smoke.x, smoke.y, (4 + rise * 13) * s, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  // Mail flag on a pole — green once delivered, gold while waiting.
  const poleB = cam.project(camp.x + 46, camp.y, camp.z - 16);
  const poleT = cam.project(camp.x + 46, camp.y + 30, camp.z - 16);
  if (poleB && poleT) {
    ctx.strokeStyle = '#5a4030';
    ctx.lineWidth = Math.max(1, s * 0.8);
    ctx.beginPath(); ctx.moveTo(poleB.x, poleB.y); ctx.lineTo(poleT.x, poleT.y); ctx.stroke();
    const flutter = Math.sin(time * 6 + camp.index) * 3 * s;
    ctx.fillStyle = camp.delivered ? '#3fae6a' : (isTarget ? '#ffd24d' : '#e8e0c8');
    ctx.beginPath();
    ctx.moveTo(poleT.x, poleT.y);
    ctx.lineTo(poleT.x + 20 * s, poleT.y + 5 * s + flutter);
    ctx.lineTo(poleT.x, poleT.y + 11 * s);
    ctx.closePath(); ctx.fill();
  }
  // Crates and a beached rowboat on the bank.
  drawBox(ctx, cam, camp.x - 48, camp.y, camp.z + 30, 12, 9, 12, '#9a6a3d', '#b5854d');
  drawBox(ctx, cam, camp.x + 52, camp.y, camp.z + 38, 10, 7, 10, '#8a5a34', '#a87444');
}

function drawProp(ctx, cam, prop) {
  const base = cam.project(prop.x, prop.y, prop.z);
  if (!base || base.z > 4200 || base.z < 55) return;
  const s = base.scale * prop.size;
  if (prop.kind === 'cactus') {
    const h = 11.5 * s;
    ctx.strokeStyle = prop.shade < 0.5 ? '#2e7d4f' : '#37945e';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.4, 3.4 * s);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.quadraticCurveTo(base.x + prop.lean * h, base.y - h * 0.6, base.x + prop.lean * h * 1.6, base.y - h);
    ctx.stroke();
    // Two arms, classic saguaro.
    ctx.lineWidth = Math.max(1.1, 2.5 * s);
    for (const side of [-1, 1]) {
      const shoulderY = base.y - h * (side < 0 ? 0.58 : 0.72);
      ctx.beginPath();
      ctx.moveTo(base.x + prop.lean * h * 0.8, shoulderY);
      ctx.lineTo(base.x + side * 5.5 * s, shoulderY);
      ctx.lineTo(base.x + side * 5.5 * s, shoulderY - h * 0.3);
      ctx.stroke();
    }
    // A pink desert bloom on top.
    ctx.fillStyle = '#ff8fb0';
    ctx.beginPath(); ctx.arc(base.x + prop.lean * h * 1.6, base.y - h - 1.5 * s, Math.max(1, 1.7 * s), 0, Math.PI * 2); ctx.fill();
  } else if (prop.kind === 'rock') {
    const w = 9.5 * s, h = 6 * s;
    poly(ctx, [
      { x: base.x - w / 2, y: base.y },
      { x: base.x - w * 0.28, y: base.y - h },
      { x: base.x + w * 0.18, y: base.y - h * 1.15 },
      { x: base.x + w / 2, y: base.y },
    ], prop.shade < 0.5 ? '#9a5a40' : '#b06a48');
    poly(ctx, [
      { x: base.x - w * 0.28, y: base.y - h },
      { x: base.x + w * 0.18, y: base.y - h * 1.15 },
      { x: base.x + w * 0.05, y: base.y - h * 0.4 },
    ], 'rgba(255,205,160,0.5)');
  } else {
    // Scrub: a tuft of dry olive strokes.
    ctx.strokeStyle = prop.shade < 0.5 ? '#7a7d3a' : '#94964a';
    ctx.lineWidth = Math.max(1, 1.5 * s);
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.quadraticCurveTo(base.x + i * 2.4 * s, base.y - 5 * s, base.x + i * 3.6 * s, base.y - (7 - Math.abs(i)) * s);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
}

const BALLOON_STRIPES = [
  ['#d94f3d', '#f4e3c0'], ['#2e7d8c', '#f4e3c0'],
  ['#e8a13c', '#a63d5e'], ['#5e7dc9', '#f4e3c0'],
];
function drawBalloon(ctx, cam, balloon, time) {
  const driftX = balloon.x + Math.sin(time * 0.05 + balloon.z) * 60 + time * balloon.drift % 400;
  const bobY = balloon.y + Math.sin(time * 0.4 + balloon.x) * 7;
  const c = cam.project(driftX, bobY, balloon.z);
  if (!c || c.z > 11000) return;
  const r = balloon.r * c.scale;
  if (r < 3) return;
  const [a, b] = BALLOON_STRIPES[balloon.stripe];
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = i % 2 ? a : b;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, r * (1 - Math.abs(i - 3) * 0.16), r * 1.14, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,220,170,0.35)';
  ctx.beginPath(); ctx.ellipse(c.x - r * 0.34, c.y - r * 0.4, r * 0.3, r * 0.48, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(70,45,30,0.8)';
  ctx.lineWidth = Math.max(1, r * 0.03);
  ctx.beginPath();
  ctx.moveTo(c.x - r * 0.4, c.y + r * 0.95); ctx.lineTo(c.x - r * 0.22, c.y + r * 1.5);
  ctx.moveTo(c.x + r * 0.4, c.y + r * 0.95); ctx.lineTo(c.x + r * 0.22, c.y + r * 1.5);
  ctx.stroke();
  ctx.fillStyle = '#8a5a34';
  ctx.fillRect(c.x - r * 0.26, c.y + r * 1.48, r * 0.52, r * 0.4);
}

function drawFlock(ctx, cam, flock, time) {
  const cx = flock.x + Math.sin(flock.heading) * ((time * 14 + flock.phase * 100) % 900 - 450);
  const cz = flock.z + Math.cos(flock.heading) * ((time * 14 + flock.phase * 100) % 900 - 450);
  for (let i = 0; i < flock.count; i++) {
    const off = i - (flock.count - 1) / 2;
    const bx = cx + Math.cos(flock.heading) * off * 22;
    const bz = cz - Math.sin(flock.heading) * off * 22 - Math.abs(off) * 16;
    const by = flock.y + Math.sin(time * 1.7 + i) * 3;
    const p = cam.project(bx, by, bz);
    if (!p || p.z > 6000) continue;
    const w = Math.max(2, 7 * p.scale);
    const flap = Math.sin(time * 9 + i * 1.3 + flock.phase) * w * 0.55;
    ctx.strokeStyle = 'rgba(46,32,44,0.9)';
    ctx.lineWidth = Math.max(1, w * 0.14);
    ctx.beginPath();
    ctx.moveTo(p.x - w, p.y + flap);
    ctx.quadraticCurveTo(p.x - w * 0.4, p.y - w * 0.3, p.x, p.y);
    ctx.quadraticCurveTo(p.x + w * 0.4, p.y - w * 0.3, p.x + w, p.y + flap);
    ctx.stroke();
  }
}

// Falling pouches and the predicted landing marker.
function drawPouches(ctx, cam, sortie, time) {
  const obj = currentObjective(sortie);
  if (obj.kind === 'camp' && sortie.airborne && sortie.pouchesLeft > 0) {
    const predicted = predictDrop(sortie);
    const p = cam.project(predicted.x, predicted.y + 1.5, predicted.z);
    if (p) {
      const miss = Math.hypot(predicted.x - obj.ref.x, predicted.z - obj.ref.z);
      const good = miss <= sortie.diff.pouchRadius;
      const r = Math.max(7, 15 * p.scale);
      ctx.strokeStyle = good ? '#7dff9a' : '#ffd24d';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - r * 1.5, p.y); ctx.lineTo(p.x - r * 0.5, p.y);
      ctx.moveTo(p.x + r * 0.5, p.y); ctx.lineTo(p.x + r * 1.5, p.y);
      ctx.moveTo(p.x, p.y - r * 1.5); ctx.lineTo(p.x, p.y - r * 0.5);
      ctx.moveTo(p.x, p.y + r * 0.5); ctx.lineTo(p.x, p.y + r * 1.5);
      ctx.stroke();
      ctx.fillStyle = good ? '#7dff9a' : '#ffd24d';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(good ? 'DROP!' : `${Math.round(miss)} m`, p.x, p.y - r * 1.9);
    }
  }
  for (const pouch of sortie.pouches) {
    const p = cam.project(pouch.x, pouch.y, pouch.z);
    if (!p) continue;
    const s = Math.max(2, 4.2 * p.scale);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(pouch.spin);
    ctx.fillStyle = '#b5854d';
    ctx.fillRect(-s, -s * 0.75, s * 2, s * 1.5);
    ctx.fillStyle = '#8a5a34';
    ctx.fillRect(-s, -s * 0.2, s * 2, s * 0.4);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(-s * 0.45, -s * 0.5, s * 0.9, s * 0.65);
    ctx.restore();
    // Little streamer ribbon.
    ctx.strokeStyle = 'rgba(255,90,70,0.9)';
    ctx.lineWidth = Math.max(1, s * 0.35);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - s);
    ctx.quadraticCurveTo(p.x + Math.sin(time * 10) * s * 2, p.y - s * 3, p.x + s * 1.6, p.y - s * 5);
    ctx.stroke();
  }
}

// --- the mail biplane (chase view) -------------------------------------------
// Drawn large at frame centre, banked with the aircraft: cream wings with
// rust tips, cabane struts and rigging wires, a red fuselage, tail feathers,
// fixed gear with spats, the pilot's helmet and streaming scarf, mail sacks
// in the front cockpit, and a translucent propeller blur.
export function drawBiplane(ctx, W, H, sortie, time) {
  const u = Math.min(W, H) / 720; // unit scale
  const cx = W / 2;
  const cy = H * 0.62 + Math.sin(time * 2.1) * 3 * u - sortie.pitch * H * 0.1;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(sortie.roll * 0.72);
  ctx.scale(u, u);

  // Soft shadow glow under the aircraft against the terrain.
  ctx.fillStyle = 'rgba(60,20,10,0.18)';
  ctx.beginPath(); ctx.ellipse(0, 118, 240, 26, 0, 0, Math.PI * 2); ctx.fill();

  const wing = (y, halfSpan, chord, fill, tipFill) => {
    // Slight dihedral: tips rise.
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(-halfSpan, y - 16);
    ctx.quadraticCurveTo(-halfSpan * 0.4, y - chord * 0.62, 0, y - chord * 0.55);
    ctx.quadraticCurveTo(halfSpan * 0.4, y - chord * 0.62, halfSpan, y - 16);
    ctx.lineTo(halfSpan - 8, y + chord * 0.42);
    ctx.quadraticCurveTo(0, y + chord * 0.62, -halfSpan + 8, y + chord * 0.42);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,45,25,0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Rust wingtips.
    for (const side of [-1, 1]) {
      ctx.fillStyle = tipFill;
      ctx.beginPath();
      ctx.moveTo(side * halfSpan, y - 16);
      ctx.lineTo(side * (halfSpan - 62), y - 22);
      ctx.lineTo(side * (halfSpan - 54), y + chord * 0.3);
      ctx.lineTo(side * (halfSpan - 8), y + chord * 0.42);
      ctx.closePath(); ctx.fill();
    }
    // Rib stitching lines.
    ctx.strokeStyle = 'rgba(140,90,55,0.35)';
    ctx.lineWidth = 1.4;
    for (let i = -7; i <= 7; i++) {
      if (i === 0) continue;
      const x = i * halfSpan / 8;
      ctx.beginPath();
      ctx.moveTo(x, y - chord * 0.5 + Math.abs(i) * 1.6);
      ctx.lineTo(x, y + chord * 0.45);
      ctx.stroke();
    }
    // Roundels.
    for (const side of [-1, 1]) {
      const x = side * halfSpan * 0.66;
      ctx.fillStyle = '#2e6d8c';
      ctx.beginPath(); ctx.ellipse(x, y - 2, 30, 13, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f4e3c0';
      ctx.beginPath(); ctx.ellipse(x, y - 2, 20, 8.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d94f3d';
      ctx.beginPath(); ctx.ellipse(x, y - 2, 10, 4.4, 0, 0, Math.PI * 2); ctx.fill();
    }
  };

  // Lower wing first (behind the fuselage from this angle), then tail.
  wing(46, 238, 44, '#e8d3a0', '#c4502f');

  // Tailplane and fin, nearest the camera.
  ctx.fillStyle = '#e8d3a0';
  ctx.beginPath();
  ctx.moveTo(-118, 96); ctx.quadraticCurveTo(0, 82, 118, 96);
  ctx.lineTo(106, 118); ctx.quadraticCurveTo(0, 128, -106, 118);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,45,25,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#c4502f';
    ctx.fillRect(side > 0 ? 74 : -112, 92, 38, 24);
  }
  ctx.fillStyle = '#c4502f';
  ctx.beginPath();
  ctx.moveTo(-7, 118); ctx.quadraticCurveTo(-9, 58, 2, 44);
  ctx.quadraticCurveTo(16, 58, 13, 118);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4e3c0';
  ctx.font = '700 17px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('7', 3, 92);

  // Fuselage: a tapered red body running away from the camera.
  const bodyGrad = ctx.createLinearGradient(-34, 0, 34, 0);
  bodyGrad.addColorStop(0, '#8f3220');
  bodyGrad.addColorStop(0.42, '#c4502f');
  bodyGrad.addColorStop(0.62, '#e0683f');
  bodyGrad.addColorStop(1, '#7e2c1c');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-30, 112);
  ctx.quadraticCurveTo(-38, 30, -27, -34);
  ctx.quadraticCurveTo(-20, -86, 0, -96);
  ctx.quadraticCurveTo(20, -86, 27, -34);
  ctx.quadraticCurveTo(38, 30, 30, 112);
  ctx.quadraticCurveTo(0, 124, -30, 112);
  ctx.closePath(); ctx.fill();
  // Cream cheatline.
  ctx.strokeStyle = 'rgba(244,227,192,0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-31, 60); ctx.quadraticCurveTo(-30, -10, -20, -62);
  ctx.moveTo(31, 60); ctx.quadraticCurveTo(30, -10, 20, -62);
  ctx.stroke();

  // Upper wing over the cabane.
  wing(-58, 262, 48, '#f0dcab', '#c4502f');

  // Struts and rigging between the wings.
  ctx.strokeStyle = '#6e4526';
  ctx.lineWidth = 5;
  for (const side of [-1, 1]) {
    for (const xOff of [86, 168]) {
      ctx.beginPath();
      ctx.moveTo(side * xOff, 34);
      ctx.lineTo(side * (xOff + 14), -48);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(side * 16, -30); ctx.lineTo(side * 44, -66); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(50,35,30,0.5)';
  ctx.lineWidth = 1.3;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 86, 34); ctx.lineTo(side * 182, -48); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 168, 34); ctx.lineTo(side * 100, -48); ctx.stroke();
  }

  // Front cockpit with mail sacks, rear cockpit with the pilot.
  ctx.fillStyle = '#4a2c1c';
  ctx.beginPath(); ctx.ellipse(0, -38, 21, 15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#b5854d';
  ctx.beginPath(); ctx.ellipse(-8, -42, 11, 9, -0.3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(9, -40, 10, 8, 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff3d6';
  ctx.fillRect(-13, -48, 9, 7);
  ctx.fillRect(4, -46, 8, 6);

  ctx.fillStyle = '#4a2c1c';
  ctx.beginPath(); ctx.ellipse(0, 6, 23, 17, 0, 0, Math.PI * 2); ctx.fill();
  // Pilot: leather helmet, goggles strap, shoulders, streaming scarf.
  ctx.fillStyle = '#7a4a2a';
  ctx.beginPath(); ctx.ellipse(0, 16, 20, 13, 0, 0, Math.PI * 2); ctx.fill(); // jacket
  ctx.fillStyle = '#e8b08a';
  ctx.beginPath(); ctx.arc(0, -2, 13.5, 0, Math.PI * 2); ctx.fill(); // head
  ctx.fillStyle = '#5e3a22';
  ctx.beginPath(); ctx.arc(0, -5, 14, Math.PI * 1.02, Math.PI * 1.98); ctx.fill(); // helmet
  ctx.fillRect(-14, -8, 28, 5); // goggle strap
  const scarfWave = Math.sin(time * 11) * 7;
  ctx.strokeStyle = '#f4e3c0';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(6, 8);
  ctx.quadraticCurveTo(30, 16 + scarfWave, 52, 30 + scarfWave * 1.6);
  ctx.quadraticCurveTo(70, 42 + scarfWave, 88, 38 - scarfWave);
  ctx.stroke();
  ctx.lineCap = 'butt';

  // Engine cowling and propeller blur at the nose (far end).
  ctx.fillStyle = '#3d3436';
  ctx.beginPath(); ctx.ellipse(0, -92, 24, 15, 0, 0, Math.PI * 2); ctx.fill();
  const propAlpha = sortie.throttle > 0.04 || sortie.speed > 8 ? 0.34 : 0.1;
  ctx.fillStyle = `rgba(240,225,200,${propAlpha})`;
  ctx.beginPath(); ctx.ellipse(0, -98, 96, 17, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(120,85,55,${propAlpha + 0.25})`;
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(0, -98, 96, 17, 0, 0, Math.PI * 2); ctx.stroke();
  const bladeAngle = time * (6 + sortie.throttle * 46);
  ctx.strokeStyle = 'rgba(90,58,34,0.75)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(Math.cos(bladeAngle) * -88, -98 + Math.sin(bladeAngle) * -14);
  ctx.lineTo(Math.cos(bladeAngle) * 88, -98 + Math.sin(bladeAngle) * 14);
  ctx.stroke();
  ctx.fillStyle = '#d9c08a';
  ctx.beginPath(); ctx.arc(0, -98, 8, 0, Math.PI * 2); ctx.fill();

  // Fixed landing gear with cream spats.
  ctx.strokeStyle = '#5e3a22';
  ctx.lineWidth = 6;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 18, 52); ctx.lineTo(side * 58, 104); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 8, 78); ctx.lineTo(side * 58, 104); ctx.stroke();
    ctx.fillStyle = '#f0dcab';
    ctx.beginPath(); ctx.ellipse(side * 62, 108, 17, 24, side * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(90,45,25,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#2c2422';
    ctx.beginPath(); ctx.ellipse(side * 62, 124, 13, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#5e3a22'; ctx.lineWidth = 6;
  }

  // Dust streaming off the wheels on the strip / low over the river.
  if (sortie.speed > 14 && sortie.y - (sortie.world.terrainHeight(sortie.x, sortie.z)) < 26) {
    for (let i = 0; i < 14; i++) {
      const t = (time * 1.6 + i / 14) % 1;
      ctx.fillStyle = `rgba(232,190,140,${0.4 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc((hash01(i * 77) - 0.5) * 150 + t * 40, 126 + t * 46, 8 + t * 30, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// --- cockpit view --------------------------------------------------------------
export function drawCockpit(ctx, W, H, sortie, time) {
  const u = Math.min(W, H) / 720;
  // Propeller blur arc across the top of the nose.
  ctx.fillStyle = 'rgba(240,225,200,0.16)';
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.52, W * 0.3, H * 0.3, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.fill();
  const blade = time * (6 + sortie.throttle * 46);
  ctx.strokeStyle = 'rgba(90,58,34,0.5)';
  ctx.lineWidth = 9 * u;
  ctx.beginPath();
  ctx.moveTo(W / 2 + Math.cos(blade) * W * 0.29, H * 0.52 + Math.sin(blade) * H * 0.29);
  ctx.lineTo(W / 2 - Math.cos(blade) * W * 0.29, H * 0.52 - Math.sin(blade) * H * 0.29);
  ctx.stroke();

  // Engine cowling nose.
  const noseGrad = ctx.createLinearGradient(W / 2 - 90 * u, 0, W / 2 + 90 * u, 0);
  noseGrad.addColorStop(0, '#7e2c1c');
  noseGrad.addColorStop(0.5, '#c4502f');
  noseGrad.addColorStop(1, '#7e2c1c');
  ctx.fillStyle = noseGrad;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 118 * u, H);
  ctx.quadraticCurveTo(W / 2 - 74 * u, H * 0.6, W / 2 - 30 * u, H * 0.545);
  ctx.quadraticCurveTo(W / 2, H * 0.525, W / 2 + 30 * u, H * 0.545);
  ctx.quadraticCurveTo(W / 2 + 74 * u, H * 0.6, W / 2 + 118 * u, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3d3436';
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.545, 30 * u, 13 * u, 0, 0, Math.PI * 2); ctx.fill();

  // Lower wing roots either side.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#e8d3a0';
    ctx.beginPath();
    ctx.moveTo(side < 0 ? 0 : W, H * 0.86);
    ctx.lineTo(W / 2 + side * 150 * u, H * 0.8);
    ctx.lineTo(W / 2 + side * 150 * u, H);
    ctx.lineTo(side < 0 ? 0 : W, H);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c4502f';
    ctx.fillRect(side < 0 ? 0 : W - 70 * u, H * 0.845, 70 * u, H * 0.155);
  }

  // Windshield frame and cabane struts.
  ctx.strokeStyle = '#4a2c1c';
  ctx.lineWidth = 13 * u;
  ctx.beginPath();
  ctx.moveTo(W * 0.06, H); ctx.lineTo(W * 0.2, H * 0.3);
  ctx.moveTo(W * 0.94, H); ctx.lineTo(W * 0.8, H * 0.3);
  ctx.moveTo(W * 0.2, H * 0.3); ctx.quadraticCurveTo(W / 2, H * 0.19, W * 0.8, H * 0.3);
  ctx.stroke();
  ctx.lineWidth = 7 * u;
  ctx.beginPath();
  ctx.moveTo(W * 0.2, H * 0.3); ctx.lineTo(W * 0.34, H * 0.68);
  ctx.moveTo(W * 0.8, H * 0.3); ctx.lineTo(W * 0.66, H * 0.68);
  ctx.stroke();
  // Glass sheen.
  ctx.fillStyle = 'rgba(255,230,190,0.07)';
  ctx.beginPath();
  ctx.moveTo(W * 0.24, H * 0.32); ctx.lineTo(W * 0.44, H * 0.24);
  ctx.lineTo(W * 0.36, H * 0.66); ctx.lineTo(W * 0.27, H * 0.66);
  ctx.closePath(); ctx.fill();

  // Ring gunsight (for aiming the drop, honest work).
  ctx.strokeStyle = 'rgba(40,30,25,0.85)';
  ctx.lineWidth = 3 * u;
  ctx.beginPath(); ctx.arc(W / 2, H * 0.44, 34 * u, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H * 0.44, 17 * u, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 44 * u, H * 0.44); ctx.lineTo(W / 2 + 44 * u, H * 0.44);
  ctx.moveTo(W / 2, H * 0.44 - 44 * u); ctx.lineTo(W / 2, H * 0.44 + 44 * u);
  ctx.stroke();

  drawInstrumentPanel(ctx, W, H, sortie, time);
}

// Lit brass-rimmed gauges: airspeed, artificial horizon, altimeter on the
// top row; compass, fuel and vertical speed below. Amber backlight.
function gauge(ctx, x, y, r, label, drawFace) {
  ctx.fillStyle = '#2c1e14';
  ctx.beginPath(); ctx.arc(x, y, r + 5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#c9a24d';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke();
  const face = ctx.createRadialGradient(x, y - r * 0.3, r * 0.2, x, y, r);
  face.addColorStop(0, '#4a3620');
  face.addColorStop(1, '#241812');
  ctx.fillStyle = face;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r - 1, 0, Math.PI * 2); ctx.clip();
  drawFace(x, y, r);
  ctx.restore();
  ctx.fillStyle = '#ffd98a';
  ctx.font = `700 ${Math.max(9, r * 0.24)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r * 0.62);
}

function needle(ctx, x, y, r, angle, colour = '#ffd24d') {
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(angle) * r * 0.18, y - Math.sin(angle) * r * 0.18);
  ctx.lineTo(x + Math.cos(angle) * r * 0.8, y + Math.sin(angle) * r * 0.8);
  ctx.stroke();
  ctx.fillStyle = '#e8d9b0';
  ctx.beginPath(); ctx.arc(x, y, r * 0.1, 0, Math.PI * 2); ctx.fill();
}

function ticks(ctx, x, y, r, count, a0, a1) {
  ctx.strokeStyle = 'rgba(255,220,160,0.8)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i <= count; i++) {
    const a = a0 + (a1 - a0) * (i / count);
    const inner = i % 2 === 0 ? 0.78 : 0.86;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * inner, y + Math.sin(a) * r * inner);
    ctx.lineTo(x + Math.cos(a) * r * 0.94, y + Math.sin(a) * r * 0.94);
    ctx.stroke();
  }
}

export function drawInstrumentPanel(ctx, W, H, sortie, time) {
  const u = Math.min(W, H) / 720;
  const panelY = H * 0.695;
  // Leather coaming and wooden panel.
  ctx.fillStyle = '#5e3a22';
  ctx.beginPath();
  ctx.moveTo(W * 0.13, H);
  ctx.lineTo(W * 0.17, panelY + 26 * u);
  ctx.quadraticCurveTo(W / 2, panelY - 34 * u, W * 0.83, panelY + 26 * u);
  ctx.lineTo(W * 0.87, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3d2716';
  ctx.beginPath();
  ctx.moveTo(W * 0.16, H);
  ctx.lineTo(W * 0.195, panelY + 34 * u);
  ctx.quadraticCurveTo(W / 2, panelY - 16 * u, W * 0.805, panelY + 34 * u);
  ctx.lineTo(W * 0.84, H);
  ctx.closePath(); ctx.fill();
  // Wood grain.
  ctx.strokeStyle = 'rgba(160,105,60,0.35)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.moveTo(W * 0.2, panelY + (46 + i * 26) * u);
    ctx.quadraticCurveTo(W / 2, panelY + (30 + i * 26) * u, W * 0.8, panelY + (46 + i * 26) * u);
    ctx.stroke();
  }

  const r = 49 * u;
  const topY = panelY + 62 * u;
  const botY = panelY + 158 * u;
  const xs = [W / 2 - 196 * u, W / 2 - 66 * u, W / 2 + 66 * u, W / 2 + 196 * u];

  // Airspeed (knots-ish: m/s shown x2 for period flavour, labelled MPH).
  gauge(ctx, xs[0], topY, r, 'MPH', (x, y, rr) => {
    ticks(ctx, x, y, rr, 16, Math.PI * 0.75, Math.PI * 2.25);
    const mph = sortie.speed * 2.24;
    needle(ctx, x, y, rr, Math.PI * 0.75 + clamp(mph / 180, 0, 1) * Math.PI * 1.5);
    ctx.fillStyle = '#ffe9b8';
    ctx.font = `700 ${rr * 0.34}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(mph)), x, y + rr * 0.34);
  });
  // Artificial horizon.
  gauge(ctx, xs[1], topY, r, 'HORIZON', (x, y, rr) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-sortie.roll);
    const pitchOff = sortie.pitch * rr * 1.5;
    ctx.fillStyle = '#7fb2d9';
    ctx.fillRect(-rr, -rr + pitchOff, rr * 2, rr);
    ctx.fillStyle = '#a3622f';
    ctx.fillRect(-rr, pitchOff, rr * 2, rr);
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-rr, pitchOff); ctx.lineTo(rr, pitchOff); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#ffd24d';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(x - rr * 0.55, y); ctx.lineTo(x - rr * 0.16, y); ctx.lineTo(x, y + rr * 0.14);
    ctx.lineTo(x + rr * 0.16, y); ctx.lineTo(x + rr * 0.55, y);
    ctx.stroke();
  });
  // Altimeter (feet).
  gauge(ctx, xs[2], topY, r, 'ALT FT', (x, y, rr) => {
    ticks(ctx, x, y, rr, 10, -Math.PI / 2, Math.PI * 1.5);
    const feet = Math.max(0, sortie.y * 3.28);
    needle(ctx, x, y, rr, -Math.PI / 2 + ((feet % 1000) / 1000) * Math.PI * 2);
    needle(ctx, x, y, rr * 0.62, -Math.PI / 2 + ((feet % 10000) / 10000) * Math.PI * 2, '#e8d9b0');
    ctx.fillStyle = '#ffe9b8';
    ctx.font = `700 ${rr * 0.3}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(feet)), x, y + rr * 0.36);
  });
  // Compass card.
  gauge(ctx, xs[3], topY, r, 'COMPASS', (x, y, rr) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-sortie.heading);
    ctx.fillStyle = '#ffe9b8';
    ctx.font = `700 ${rr * 0.36}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const points = ['N', 'E', 'S', 'W'];
    points.forEach((label, i) => {
      const a = -Math.PI / 2 + i * Math.PI / 2;
      ctx.fillText(label, Math.cos(a) * rr * 0.68, Math.sin(a) * rr * 0.68);
    });
    ticks(ctx, 0, 0, rr, 12, 0, Math.PI * 2);
    ctx.restore();
    ctx.fillStyle = '#ffd24d';
    ctx.beginPath();
    ctx.moveTo(x, y - rr * 0.92); ctx.lineTo(x - 6, y - rr * 0.72); ctx.lineTo(x + 6, y - rr * 0.72);
    ctx.closePath(); ctx.fill();
  });
  // Fuel.
  gauge(ctx, xs[0] + 66 * u, botY, r * 0.82, 'FUEL', (x, y, rr) => {
    ticks(ctx, x, y, rr, 8, Math.PI * 0.8, Math.PI * 2.2);
    const frac = clamp(sortie.fuel / sortie.diff.fuel, 0, 1);
    needle(ctx, x, y, rr, Math.PI * 0.8 + frac * Math.PI * 1.4, frac < 0.18 ? '#ff6a4d' : '#ffd24d');
  });
  // Vertical speed.
  gauge(ctx, xs[2] + 66 * u, botY, r * 0.82, 'CLIMB', (x, y, rr) => {
    ticks(ctx, x, y, rr, 8, Math.PI * 0.75, Math.PI * 2.25);
    const frac = clamp(0.5 + sortie.verticalSpeed / 36, 0, 1);
    needle(ctx, x, y, rr, Math.PI * 0.75 + frac * Math.PI * 1.5);
  });
  // Throttle quadrant on the left of the panel.
  const tx = W * 0.772, ty = panelY + 150 * u;
  ctx.fillStyle = '#241812';
  ctx.fillRect(tx - 13 * u, ty - 74 * u, 26 * u, 148 * u);
  ctx.strokeStyle = '#c9a24d'; ctx.lineWidth = 2;
  ctx.strokeRect(tx - 13 * u, ty - 74 * u, 26 * u, 148 * u);
  const leverY = ty + 62 * u - sortie.throttle * 124 * u;
  ctx.strokeStyle = '#8a8f96'; ctx.lineWidth = 6 * u;
  ctx.beginPath(); ctx.moveTo(tx, ty + 66 * u); ctx.lineTo(tx, leverY); ctx.stroke();
  ctx.fillStyle = '#c4502f';
  ctx.beginPath(); ctx.arc(tx, leverY, 13 * u, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd98a';
  ctx.font = `700 ${11 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('THROTTLE', tx, ty + 94 * u);
  void time;
}

// --- full scene ------------------------------------------------------------------
export function drawScene(ctx, W, H, world, sortie, cameraMode, time) {
  const cam = makeCamera(sortie, cameraMode, W, H);
  drawSky(ctx, cam, world, sortie, time);
  drawTerrain(ctx, cam, world, sortie, time);

  // Depth-sorted world objects.
  const obj = currentObjective(sortie);
  const drawables = [];
  drawables.push({ d: Math.hypot(sortie.x, sortie.z), draw: () => drawRunway(ctx, cam, world, time) });
  for (const gate of world.gates) {
    drawables.push({
      d: Math.hypot(gate.x - cam.pos[0], gate.z - cam.pos[2]),
      draw: () => drawGate(ctx, cam, gate, obj.kind === 'gate' && obj.ref === gate, sortie.diff.gateRadius, time),
    });
  }
  for (const camp of world.camps) {
    drawables.push({
      d: Math.hypot(camp.x - cam.pos[0], camp.z - cam.pos[2]),
      draw: () => drawCamp(ctx, cam, camp, obj.kind === 'camp' && obj.ref === camp, time),
    });
  }
  for (const prop of world.props) {
    const d = Math.hypot(prop.x - cam.pos[0], prop.z - cam.pos[2]);
    if (d < 4200) drawables.push({ d, draw: () => drawProp(ctx, cam, prop) });
  }
  for (const balloon of world.balloons) {
    drawables.push({
      d: Math.hypot(balloon.x - cam.pos[0], balloon.z - cam.pos[2]),
      draw: () => drawBalloon(ctx, cam, balloon, time),
    });
  }
  for (const flock of world.flocks) {
    drawables.push({
      d: Math.hypot(flock.x - cam.pos[0], flock.z - cam.pos[2]),
      draw: () => drawFlock(ctx, cam, flock, time),
    });
  }
  drawables.sort((a, b) => b.d - a.d);
  for (const item of drawables) item.draw();

  drawPouches(ctx, cam, sortie, time);

  if (cameraMode === 'cockpit') drawCockpit(ctx, W, H, sortie, time);
  else drawBiplane(ctx, W, H, sortie, time);

  // Warm vignette to seat the golden hour.
  const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(43,16,8,0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
  return cam;
}
