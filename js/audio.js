// Procedural Web Audio Slotcar Sound Engine for SlotTrack v0.1.0
// DC electric motor whine, rear tire drift hiss, curb clatter, guardrail knock, deslot & lap beep.

export class SlotcarAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.muted = true;
    this.motorOsc = null;
    this.motorHarm = null;
    this.motorGain = null;
    this.hissGain = null;
    this.lastCurbTime = 0;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Primary DC motor buzz
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 110;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 420;
      filter.Q.value = 2.0;

      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start();

      // Secondary high-pitched gear mesh whine
      const harm = ctx.createOscillator();
      harm.type = 'triangle';
      harm.frequency.value = 280;
      const harmGain = ctx.createGain();
      harmGain.gain.value = 0;
      harm.connect(harmGain);
      harmGain.connect(gain);
      harm.start();

      // Filtered white noise for tire drift hiss
      const bufSize = ctx.sampleRate * 1.5;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;

      const hFilter = ctx.createBiquadFilter();
      hFilter.type = 'highpass';
      hFilter.frequency.value = 1800;
      const hissGain = ctx.createGain();
      hissGain.gain.value = 0;
      noise.connect(hFilter);
      hFilter.connect(hissGain);
      hissGain.connect(ctx.destination);
      noise.start();

      this.motorOsc = osc;
      this.motorHarm = harm;
      this.motorFilter = filter;
      this.motorGain = gain;
      this.harmGain = harmGain;
      this.hissGain = hissGain;
      this.enabled = true;
    } catch (_) { /* ignore */ }
  }

  setMuted(muted) {
    this.muted = muted;
    if (!muted) this.unlock();
    if (this.motorGain && muted) {
      this.motorGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      this.hissGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  update(tel, throttle, slipMag, events) {
    if (!this.enabled || this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const rpmNorm = Math.min(1.3, Math.abs(tel.omegaRear) / 520);
    const freq = 95 + rpmNorm * 620;
    this.motorOsc.frequency.setTargetAtTime(freq, now, 0.02);
    this.motorHarm.frequency.setTargetAtTime(freq * 2.65, now, 0.02);
    this.motorFilter.frequency.setTargetAtTime(320 + rpmNorm * 1400, now, 0.03);

    const vol = tel.deslotted ? 0.02 : (0.015 + Math.min(0.11, rpmNorm * 0.055 + throttle * 0.05));
    this.motorGain.gain.setTargetAtTime(vol, now, 0.03);
    this.harmGain.gain.setTargetAtTime(0.35, now, 0.03);

    const hiss = !tel.deslotted && tel.speedMps > 0.7 ? Math.min(0.06, Math.max(0, (slipMag - 0.15) * 0.08)) : 0;
    this.hissGain.gain.setTargetAtTime(hiss, now, 0.04);

    if (events.onCurb && now - this.lastCurbTime > 0.085) {
      this.lastCurbTime = now;
      this._blip(95, 0.04, 0.03);
    }
    if (events.guardrailHit > 0.05) {
      this._blip(140, 0.08, 0.08 * events.guardrailHit);
    }
    if (events.deslotted) {
      this._blip(70, 0.22, 0.14);
    }
    if (events.lapCompleted) {
      this._blip(880, 0.12, 0.07);
    }
  }

  _blip(freq, dur, vol) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + dur + 0.01);
  }

  dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
