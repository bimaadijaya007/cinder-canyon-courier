// Cinder Canyon Courier — entry point.
//
// A golden-hour mail run: take off from a mesa-top dirt strip, thread nine
// glowing sun-gates down a winding river canyon, drop mail pouches onto
// three river camps, and land back on the strip before dark. Keyboard and
// mouse, chase or cockpit camera, generated WebAudio, no assets, no
// network. The canyon is seeded (?seed=N) and the whole sortie can be
// replayed headlessly with ?autopilot=1, which writes the result into the
// DOM, the document title and window.__result for verification.
// ?shot=title|flight|cockpit|drop|landing poses a composed scene for
// screenshots (silent, frozen, HUD live).

import { buildWorld, DIFFICULTIES } from './world.js';
import { newSortie, step, runAutopilot } from './sim.js';
import { drawScene } from './render.js';
import { drawHud, drawTitle, drawHelp, drawEnd, drawPaused } from './hud.js';
import { CanyonAudio } from './audio.js';
import { clamp } from './rng.js';

const params = new URLSearchParams(location.search);
const seed = Math.abs(parseInt(params.get('seed') || '2026', 10)) || 2026;
const shot = params.get('shot');
const autopilotMode = params.get('autopilot') === '1';
let difficultyIndex = clamp(parseInt(params.get('difficulty') || '1', 10) || 0, 0, 2);
if (params.get('difficulty') === '0') difficultyIndex = 0;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const world = buildWorld(seed);
const audio = new CanyonAudio();
let sortie = newSortie(world, difficultyIndex);
let state = 'title'; // title | flying | paused | help | end
let cameraMode = 'chase';
let visualTime = 12.5;

// --- composed screenshot poses -------------------------------------------------
function poseSortie(kind) {
  const s = newSortie(world, difficultyIndex);
  s.airborne = true;
  s.throttle = 0.8;
  s.speed = 62;
  s.time = 142;
  s.message = '';
  s.messageUntil = 0;
  const markProgress = (gates, camps, objectiveIndex, score) => {
    world.gates.forEach((g, i) => { g.passed = i < gates; });
    world.camps.forEach((c, i) => { c.delivered = i < camps; });
    s.gatesPassed = gates;
    s.campsDelivered = camps;
    s.objectiveIndex = objectiveIndex;
    s.score = score;
  };
  if (kind === 'flight' || kind === 'title') {
    const gate = world.gates[3];
    s.z = gate.z - 640;
    s.x = world.centre(s.z) - 60;
    s.y = gate.y + 14;
    s.heading = Math.atan2(gate.x - s.x, gate.z - s.z);
    s.roll = 0.38;
    s.pitch = 0.02;
    markProgress(3, 1, 4, 5210);
    s.message = 'Sun-gate 4 ahead — thread the ring!';
    s.messageUntil = 999;
  } else if (kind === 'cockpit') {
    const gate = world.gates[5];
    s.z = gate.z - 560;
    s.x = world.centre(s.z) + 40;
    s.y = gate.y + 8;
    s.heading = Math.atan2(gate.x - s.x, gate.z - s.z);
    s.roll = -0.24;
    s.pitch = 0.03;
    s.speed = 58;
    markProgress(5, 1, 6, 7330);
    s.message = 'Sun-gate 6 ahead — thread the ring!';
    s.messageUntil = 999;
    cameraMode = 'cockpit';
  } else if (kind === 'drop') {
    const camp = world.camps[1];
    s.z = camp.z - 720;
    s.x = camp.x - 26;
    s.y = 116;
    s.heading = Math.atan2(camp.x - s.x, camp.z + 500 - s.z);
    s.roll = 0.16;
    s.pitch = -0.02;
    s.speed = 52;
    s.throttle = 0.56;
    s.pouchesLeft = 4;
    s.pouchesDropped = 2;
    s.pouches.push({
      x: camp.x - 14, y: 66, z: camp.z - 300,
      vx: 4, vy: -16, vz: 44, spin: 1.2,
    });
    markProgress(6, 1, 7, 8640);
    s.message = 'Mail away! Watch the marker…';
    s.messageUntil = 999;
  } else if (kind === 'landing') {
    s.x = 26;
    s.y = 238;
    s.z = -1080;
    s.heading = -0.025;
    s.roll = -0.1;
    s.pitch = -0.07;
    s.speed = 44;
    s.throttle = 0.3;
    s.verticalSpeed = -3.1;
    markProgress(9, 3, 12, 10480);
    s.message = 'Final approach — ease her onto the strip.';
    s.messageUntil = 999;
  }
  return s;
}

// --- autopilot verification -------------------------------------------------------
if (autopilotMode) {
  const { sortie: flown, result } = runAutopilot(world, difficultyIndex);
  sortie = flown;
  state = 'end';
  window.__result = result;
  document.title = `AUTOPILOT ${result.won ? 'WON' : 'LOST'} gates=${result.gates}/9 camps=${result.camps}/3 score=${result.score} time=${result.time}`;
  statusEl.textContent = JSON.stringify(result);
  drawScene(ctx, W, H, world, sortie, 'chase', visualTime);
  drawHud(ctx, W, H, world, sortie, 'chase', true);
  drawEnd(ctx, W, H, sortie);
} else if (shot) {
  sortie = poseSortie(shot === 'title' ? 'title' : shot);
  state = shot === 'title' ? 'title' : 'flying';
  window.__result = { shot, seed, difficulty: difficultyIndex };
  statusEl.textContent = `shot ${shot} seed ${seed}`;
  const renderShot = () => {
    drawScene(ctx, W, H, world, sortie, cameraMode, visualTime);
    if (state === 'title') drawTitle(ctx, W, H, difficultyIndex, seed);
    else drawHud(ctx, W, H, world, sortie, cameraMode, true);
  };
  renderShot();
  requestAnimationFrame(renderShot);
} else {
  sortie = poseSortie('flight');
  startLoop();
}

// --- interactive play --------------------------------------------------------------
const keys = new Set();
let mouseSteer = null;
let dropQueued = false;

function startRun() {
  // Fresh progress flags for a new sortie on the same seeded canyon.
  world.gates.forEach((g) => { g.passed = false; });
  world.camps.forEach((c) => { c.delivered = false; c.bestDrop = null; });
  sortie = newSortie(world, difficultyIndex);
  cameraMode = 'chase';
  state = 'flying';
  audio.start();
  statusEl.textContent = `Flying the mail run on ${DIFFICULTIES[difficultyIndex].name}`;
}

window.addEventListener('keydown', (event) => {
  const key = event.key;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(key)) event.preventDefault();
  if (event.repeat) { keys.add(key.toLowerCase()); return; }
  keys.add(key.toLowerCase());

  if (state === 'title') {
    if (key === 'Enter') startRun();
    else if (key === 'ArrowLeft' || key === 'a') difficultyIndex = (difficultyIndex + 2) % 3;
    else if (key === 'ArrowRight' || key === 'd') difficultyIndex = (difficultyIndex + 1) % 3;
    else if (key >= '1' && key <= '3') difficultyIndex = Number(key) - 1;
    else if (key.toLowerCase() === 'h') state = 'help';
    return;
  }
  if (state === 'help') {
    if (key.toLowerCase() === 'h' || key === 'Escape' || key === 'Enter') {
      state = sortie.finished ? 'end' : (sortie.time > 0 && sortie.airborne || sortie.speed > 0 ? 'flying' : 'title');
      if (state === 'title') sortie = poseSortie('flight');
    }
    return;
  }
  if (state === 'end') {
    if (key === 'Enter' || key.toLowerCase() === 'r') startRun();
    return;
  }
  // flying / paused
  if (key.toLowerCase() === 'p' || key === 'Escape') {
    state = state === 'paused' ? 'flying' : 'paused';
  } else if (key.toLowerCase() === 'h') state = 'help';
  else if (key.toLowerCase() === 'c') cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
  else if (key.toLowerCase() === 'm') audio.toggleMute();
  else if (key.toLowerCase() === 'r') startRun();
  else if (key === ' ') dropQueued = true;
});
window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointerdown', (event) => {
  if (state === 'title') { startRun(); return; }
  if (state === 'end') { startRun(); return; }
  mouseSteer = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (mouseSteer) mouseSteer = { x: event.clientX, y: event.clientY };
});
canvas.addEventListener('pointerup', () => { mouseSteer = null; });
canvas.addEventListener('pointercancel', () => { mouseSteer = null; });

function readInput() {
  let throttleDelta = 0;
  if (keys.has('shift') || keys.has('w')) throttleDelta += 1;
  if (keys.has('control') || keys.has('s')) throttleDelta -= 1;
  let pitch = 0, roll = 0;
  if (keys.has('arrowup')) pitch += 1;
  if (keys.has('arrowdown')) pitch -= 1;
  if (keys.has('arrowleft') || keys.has('a')) roll -= 1;
  if (keys.has('arrowright') || keys.has('d')) roll += 1;
  if (mouseSteer) {
    roll = clamp((mouseSteer.x / W - 0.5) * 2.6, -1, 1);
    pitch = clamp((0.46 - mouseSteer.y / H) * 2.4, -1, 1);
  }
  const input = { throttleDelta, pitch, roll, drop: dropQueued };
  dropQueued = false;
  return input;
}

function startLoop() {
  let last = performance.now();
  let accumulator = 0;
  const DT = 1 / 60;
  const frame = (now) => {
    requestAnimationFrame(frame);
    const frameDt = Math.min(0.1, (now - last) / 1000);
    last = now;
    visualTime += frameDt;

    if (state === 'flying') {
      accumulator += frameDt;
      while (accumulator >= DT) {
        step(sortie, readInput(), DT);
        accumulator -= DT;
        for (const event of sortie.events) audio.event(event.type);
        sortie.events.length = 0;
        if (sortie.finished) { state = 'end'; break; }
      }
      audio.update(sortie);
      statusEl.textContent = sortie.message;
    }

    drawScene(ctx, W, H, world, sortie, cameraMode, visualTime);
    if (state === 'title') drawTitle(ctx, W, H, difficultyIndex, seed);
    else if (state === 'help') { drawHud(ctx, W, H, world, sortie, cameraMode, audio.muted); drawHelp(ctx, W, H); }
    else {
      drawHud(ctx, W, H, world, sortie, cameraMode, audio.muted);
      if (state === 'paused') drawPaused(ctx, W, H);
      if (state === 'end') drawEnd(ctx, W, H, sortie);
    }
  };
  requestAnimationFrame(frame);
}
