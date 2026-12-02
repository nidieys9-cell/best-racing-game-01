// WebAudio synth sound: engine hum, skid noise, countdown beeps, crash.
// No audio files. Everything is guarded so headless runs stay silent.
export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.skidSrc = null;
    this.skidGain = null;
    this.muted = false;
    this.ready = false;
  }

  ensure() {
    if (this.ready) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      // Engine: two detuned sawtooths through a lowpass.
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 60;
      const o2 = this.ctx.createOscillator();
      o2.type = 'square';
      o2.frequency.value = 30;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 700;
      this.engineOsc.connect(lp); o2.connect(lp);
      lp.connect(this.engineGain); this.engineGain.connect(this.master);
      this.engineOsc.start(); o2.start();
      this.engineOsc2 = o2;
      // Skid: looped noise buffer.
      const len = this.ctx.sampleRate * 0.5;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.skidSrc = this.ctx.createBufferSource();
      this.skidSrc.buffer = buf; this.skidSrc.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0;
      this.skidSrc.connect(bp); bp.connect(this.skidGain); this.skidGain.connect(this.master);
      this.skidSrc.start();
      this.ready = true;
    } catch { /* no audio in this environment */ }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  engine(speedKmh, throttle) {
    if (!this.ready || this.muted) return;
    const t = this.ctx.currentTime;
    const f = 55 + (speedKmh / 240) * 165;
    this.engineOsc.frequency.setTargetAtTime(f, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(f / 2, t, 0.05);
    const g = 0.02 + (speedKmh / 240) * 0.05 + throttle * 0.02;
    this.engineGain.gain.setTargetAtTime(g, t, 0.08);
  }

  skid(amount) {
    if (!this.ready || this.muted) return;
    this.skidGain.gain.setTargetAtTime(amount * 0.12, this.ctx.currentTime, 0.05);
  }

  beep(freq = 880, dur = 0.12, vol = 0.25) {
    if (!this.ready || this.muted) return;
    try {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
      o.connect(g); g.connect(this.master);
      o.start(); o.stop(this.ctx.currentTime + dur);
    } catch { /* ignore */ }
  }

  crash() { this.beep(90, 0.25, 0.4); }
  go() { this.beep(1320, 0.35, 0.3); }
  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => {
      setTimeout(() => this.beep(f, 0.22, 0.25), i * 130);
    });
  }
}
