// Generated WebAudio: a puttering radial engine, canyon wind, and the
// little chimes and thuds of the mail run. No audio assets, everything is
// synthesised. The context is only created on a user gesture (Enter /
// click), and shot mode never starts it, so screenshots stay silent.

export class CanyonAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    filter.connect(this.engineGain).connect(this.master);
    this.engineOsc = [];
    for (const detune of [0, 9]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 55;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start();
      this.engineOsc.push(osc);
    }
    this.engineFilter = filter;

    // Wind: looping filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.92 + white * 0.08; // brownish
      data[i] = last * 3.2;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 640;
    windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(windFilter).connect(this.windGain).connect(this.master);
    noise.start();
  }

  update(sortie) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 48 + sortie.throttle * 95 + sortie.speed * 0.35;
    for (const osc of this.engineOsc) osc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(320 + sortie.throttle * 760, t, 0.1);
    this.engineGain.gain.setTargetAtTime(sortie.finished ? 0.015 : 0.028 + sortie.throttle * 0.075, t, 0.1);
    this.windGain.gain.setTargetAtTime(Math.min(0.16, sortie.speed * 0.0022), t, 0.15);
  }

  tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  event(type) {
    if (!this.ctx || this.muted) return;
    if (type === 'gate') { this.tone(880, 0.35, 'sine', 0.14); this.tone(1318, 0.45, 'sine', 0.11, null, 0.09); }
    else if (type === 'deliver') { this.tone(659, 0.3, 'triangle', 0.16); this.tone(988, 0.5, 'triangle', 0.14, null, 0.12); }
    else if (type === 'drop') this.tone(520, 0.5, 'sine', 0.07, 190);
    else if (type === 'splash') this.tone(240, 0.3, 'sine', 0.08, 90);
    else if (type === 'thud') this.tone(72, 0.35, 'sine', 0.3, 40);
    else if (type === 'takeoff') this.tone(392, 0.4, 'triangle', 0.1, 587);
    else if (type === 'land' || type === 'win') {
      [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.55, 'triangle', 0.13, null, i * 0.14));
    } else if (type === 'lose') this.tone(330, 0.9, 'triangle', 0.14, 147);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }
}
