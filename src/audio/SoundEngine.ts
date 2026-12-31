/**
 * Pure Web Audio API procedural sound synthesizer (zero external audio files).
 * Unlocks automatically on the first touch/click/key gesture for mobile Safari/Chrome.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Ambient drone & bio-feedback timers
  private droneStarted = false;
  private droneGain: GainNode | null = null;
  private heartbeatTimer = 0;
  private breathTimer = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;
      this.masterGain.connect(this.ctx.destination);
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.droneStarted) {
      this.startTensionDrone();
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  private startTensionDrone(): void {
    if (!this.ctx || !this.masterGain) return;
    this.droneStarted = true;

    const oscA = this.ctx.createOscillator();
    const oscB = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    this.droneGain = this.ctx.createGain();

    oscA.type = 'sawtooth';
    oscB.type = 'triangle';
    oscA.frequency.value = 46;
    oscB.frequency.value = 48.2;

    filter.type = 'lowpass';
    filter.frequency.value = 115;

    this.droneGain.gain.value = 0.04;

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(this.droneGain);
    this.droneGain.connect(this.masterGain);

    oscA.start();
    oscB.start();
  }

  public updateAmbient(
    dt: number,
    bloodPct: number,
    bleeding: boolean,
    beastDistance: number,
    trueForm: boolean,
    isPlaying: boolean
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;

    // Tension drone volume
    if (this.droneGain) {
      const prox = Math.max(0, 1 - beastDistance / 22);
      const targetGain = isPlaying ? 0.035 + prox * 0.08 + (trueForm ? 0.065 : 0) : 0.02;
      this.droneGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.25);
    }

    if (!isPlaying) return;

    // Dynamic heartbeat based on blood volume, bleeding, and beast proximity
    const danger = Math.max(
      1 - bloodPct / 100,
      bleeding ? 0.45 : 0,
      Math.max(0, 1 - beastDistance / 16),
      trueForm ? 0.72 : 0
    );

    if (danger > 0.18) {
      const bpm = 64 + danger * 96;
      const interval = 60 / bpm;
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.heartbeatTimer = interval;
        this.playHeartbeat(0.12 + danger * 0.34);
      }
    }

    // Ragged breathing when injured or hunted closely
    if (bleeding || bloodPct < 55 || beastDistance < 10) {
      this.breathTimer -= dt;
      if (this.breathTimer <= 0) {
        this.breathTimer = 1.15 - Math.min(0.45, danger * 0.4);
        this.playBreath(0.06 + danger * 0.1);
      }
    }
  }

  private playHeartbeat(volume: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const beat = (offset: number, freq: number, vol: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.14);
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(vol, now + offset + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.18);
    };
    beat(0, 68, volume);
    beat(0.16, 54, volume * 0.72);
  }

  private playBreath(volume: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680, now);
    bp.frequency.linearRampToValueAtTime(420, now + 0.45);
    bp.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(volume, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.5);
  }

  public playPistolShot(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Sharp gunpowder crack
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1650, now);
    hp.Q.value = 0.7;

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.75, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    noise.connect(hp);
    hp.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.19);

    // Punchy low body
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.1);
    og.gain.setValueAtTime(0.65, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);

    // Brass shell casing clink after 340ms
    this.playShellClink(now + 0.34);
  }

  public playShotgunBlast(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Heavy bass blast
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.28);
    sg.gain.setValueAtTime(0.95, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.36);

    // Wide booming noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, now);
    lp.frequency.exponentialRampToValueAtTime(380, now + 0.32);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.95, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    noise.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.4);

    // Mechanical pump-action clack ("chk-chk")
    this.playPumpRack(now + 0.34);
  }

  private playPumpRack(startTime: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const clack = (t: number, freq: number) => {
      if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = 6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.07);
    };
    clack(startTime, 1900);
    clack(startTime + 0.12, 2600);
  }

  private playShellClink(startTime: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(4400 + Math.random() * 600, startTime);
    g.gain.setValueAtTime(0.06, startTime);
    g.gain.exponentialRampToValueAtTime(0.0005, startTime + 0.07);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + 0.08);
  }

  public playDryClick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.025);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playReloadPistol(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.playPumpRack(now + 0.05);
    this.playPumpRack(now + 0.65);
  }

  public playShotgunShellInsert(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(820, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.05);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playFleshImpact(heavy: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(heavy ? 480 : 720, now);
    bp.frequency.exponentialRampToValueAtTime(160, now + 0.14);
    bp.Q.value = 2.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.62 : 0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.18);
  }

  public playBoneSnap(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.035;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2100 + i * 750;
      bp.Q.value = 5.5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.55, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.08);
    }
  }

  public playBearTrapSnap(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Heavy metallic jaw clamp
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.11);
    og.gain.setValueAtTime(0.6, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.55, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.14);
  }

  public playDecoyClatter(distance: number): void {
    if (!this.ctx || !this.masterGain) return;
    const atten = Math.max(0.08, 1 / (1 + distance * 0.12));
    const now = this.ctx.currentTime;
    const freqs = [1850, 2740, 3920];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f + Math.random() * 240, now);
      g.gain.setValueAtTime(0.14 * atten, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.13);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.15);
    }
  }

  public playWoodSmash(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, now);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.35);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.75, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.4);
  }

  public playDoorLock(locked: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(locked ? 190 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(locked ? 95 : 510, now + 0.16);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playDoorBang(heavy: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(heavy ? 110 : 150, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.34);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = heavy ? 420 : 320;
    g.gain.setValueAtTime(heavy ? 0.9 : 0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playBeastFootstep(distance: number, trueForm: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const atten = Math.max(0.04, 1 / (1 + distance * 0.14));
    if (atten < 0.05) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(trueForm ? 76 : 96, now);
    osc.frequency.exponentialRampToValueAtTime(trueForm ? 22 : 34, now + 0.16);
    g.gain.setValueAtTime((trueForm ? 0.72 : 0.38) * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playPlayerFootstep(crouched: boolean, limping: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = crouched ? 260 : limping ? 380 : 480;
    const g = this.ctx.createGain();
    const vol = crouched ? 0.05 : limping ? 0.2 : 0.13;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.1);
  }

  public playBeastSnarl(distance: number, enraged: boolean, trueForm: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const atten = Math.max(0.1, 1 / (1 + distance * 0.1));
    const now = this.ctx.currentTime;
    const dur = trueForm ? 0.95 : enraged ? 0.7 : 0.55;

    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    const baseFreq = trueForm ? 68 : enraged ? 132 : 108;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.linearRampToValueAtTime(baseFreq * 1.45, now + dur * 0.35);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, now + dur);

    lfo.frequency.value = trueForm ? 22 : 34;
    lfoGain.gain.value = trueForm ? 28 : 42;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(trueForm ? 420 : 680, now);
    bp.Q.value = 3.2;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime((trueForm ? 0.65 : 0.42) * atten, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.03);
    lfo.stop(now + dur + 0.03);
  }

  public playTrueFormAwaken(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Massive sub-bass impact
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(20, now + 1.6);
    sg.gain.setValueAtTime(0.95, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 1.85);

    // Dissonant horror brass roar
    for (const freq of [73.4, 77.8, 110]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + 0.08);
      osc.frequency.linearRampToValueAtTime(freq * 0.78, now + 1.7);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(950, now + 0.1);
      lp.frequency.exponentialRampToValueAtTime(180, now + 1.7);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 1.8);
    }
  }

  public playPickup(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.setValueAtTime(780, now + 0.07);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playHealComplete(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 440 : 660, now + i * 0.1);
      g.gain.setValueAtTime(0.18, now + i * 0.1);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.1 + 0.22);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.1);
      osc.stop(now + i * 0.1 + 0.24);
    }
  }

  public playPlayerDamage(instantKill: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.playFleshImpact(true);
    this.playBoneSnap();
    if (instantKill) {
      this.playDoorBang(true);
    }
  }

  public playExtractionAlarm(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.28;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(620, t);
      osc.frequency.linearRampToValueAtTime(880, t + 0.2);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.26);
    }
  }
}
