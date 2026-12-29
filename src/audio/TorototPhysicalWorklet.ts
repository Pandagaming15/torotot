/**
 * Real-time sample-accurate physical-modeling DSP processor for a traditional
 * Filipino plastic diaphragm-reed torotot ("tunog ng torotot"), loaded into
 * Web Audio as an AudioWorklet via Blob URL (100% offline, zero external files).
 *
 * Physics modeled per sample:
 *  1. Breath pressure envelope with cheek-pressure overshoot, organic low-freq
 *     turbulence, and dying pressure sag ("BWEEEEE-uuh-brrrt!") on release.
 *  2. Nonlinear slapping Mylar membrane oscillator:
 *     - Sharp asymmetric valve-opening pulse (~20-26% duty cycle)
 *     - Cycle-to-cycle period jitter (real thin plastic film never snaps
 *       at a mathematically sterile constant period)
 *     - Sub-harmonic membrane double-flap / buzz rasp (f/2 + 34-48 Hz flutter)
 *     - Crisp rim-slap click transient each time the diaphragm snaps shut
 *     - Pressure-gated turbulent jet hiss (air rushes noisily when valve opens!)
 *  3. Conical hollow plastic horn acoustic waveguide (delay line with
 *     frequency-dependent plastic wall damping + subtle in-loop saturation).
 *  4. Optional rhythmic New Year toot-toot-toot breath gating for Fiesta mode.
 */
export const TOROTOT_WORKLET_NAME = 'torotot-reed-processor';

export const TOROTOT_WORKLET_CODE = /* js */ `
class TorototReedProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'frequency', defaultValue: 505, minValue: 120, maxValue: 1400, automationRate: 'k-rate' },
      { name: 'pressure', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'a-rate' },
      { name: 'duty', defaultValue: 0.22, minValue: 0.1, maxValue: 0.45, automationRate: 'k-rate' },
      { name: 'raspAmount', defaultValue: 0.42, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'breathNoise', defaultValue: 0.34, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'tubeFeedback', defaultValue: 0.44, minValue: 0.05, maxValue: 0.72, automationRate: 'k-rate' },
      { name: 'rapidPulseHz', defaultValue: 0, minValue: 0, maxValue: 16, automationRate: 'k-rate' },
      { name: 'drive', defaultValue: 3.1, minValue: 1, maxValue: 7, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.phase = 0;
    this.prevOpen = 0;
    this.subSign = 1;
    this.cycleJitter = 0;
    this.rngState = 0x13579bdf;

    // Smooth noise generators for organic breath turbulence & cheek wander
    this.breathWalk = 0;
    this.breathLP = 0;
    this.hissHP = 0;
    this.prevHiss = 0;
    this.flutterPhase = 0;
    this.vibPhase = 0;
    this.pulsePhase = 0;
    this.envSmooth = 0;
    this.slapEnv = 0;

    // Short delay-line waveguide simulating the hollow conical plastic horn bore
    this.maxDelay = Math.ceil(sampleRate / 90) + 16;
    this.delayBuf = new Float32Array(this.maxDelay);
    this.delayWrite = 0;
    this.tubeLP = 0;
    this.dcPrevX = 0;
    this.dcPrevY = 0;

    // Subtle 1-pole tonal shaping before output
    this.outLP = 0;
  }

  rand() {
    // Fast deterministic xorshift32 -> [-1, 1]
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return (x / 2147483648);
  }

  readDelay(delaySamples) {
    const d = Math.max(4, Math.min(this.maxDelay - 4, delaySamples));
    const idx = this.delayWrite - d;
    const i0 = Math.floor(idx);
    const frac = idx - i0;
    const a = ((i0 % this.maxDelay) + this.maxDelay) % this.maxDelay;
    const b = (a + 1) % this.maxDelay;
    return this.delayBuf[a] + (this.delayBuf[b] - this.delayBuf[a]) * frac;
  }

  process(inputs, outputs, parameters) {
    const out = outputs[0][0];
    if (!out) return true;

    const baseFreq = parameters.frequency[0];
    const pressureArr = parameters.pressure;
    const pressureIsConst = pressureArr.length === 1;
    const duty = parameters.duty[0];
    const rasp = parameters.raspAmount[0];
    const noiseAmt = parameters.breathNoise[0];
    const fb = parameters.tubeFeedback[0];
    const rapidPulseHz = parameters.rapidPulseHz[0];
    const drive = parameters.drive[0];
    const invSr = 1 / sampleRate;

    for (let i = 0; i < out.length; i++) {
      let targetP = pressureIsConst ? pressureArr[0] : pressureArr[i];

      // Optional rhythmic street-celebration toot-toot-toot cadence
      if (rapidPulseHz > 0.1 && targetP > 0.01) {
        this.pulsePhase = (this.pulsePhase + rapidPulseHz * invSr) % 1;
        // Snappy 62% on / 38% off rounded gate
        const gate = this.pulsePhase < 0.62 ? 1.0 : 0.04;
        targetP *= gate;
      } else {
        this.pulsePhase = 0;
      }

      // Smooth pressure inertia (~7ms attack / ~14ms fall) for real diaphragm mass
      const coeff = targetP > this.envSmooth ? 0.0055 : 0.0022;
      this.envSmooth += (targetP - this.envSmooth) * coeff;
      const p = this.envSmooth;

      if (p < 0.0008 && Math.abs(this.tubeLP) < 0.0004) {
        out[i] = 0;
        continue;
      }

      // Organic white noise source
      const white = this.rand();

      // Slow breath wander (random walk smoothed strongly -> natural human cheeks)
      this.breathWalk = this.breathWalk * 0.9994 + white * 0.014;
      this.breathLP = this.breathLP * 0.992 + this.breathWalk * 0.008;

      // Fast Mylar membrane edge flutter (~38-46 Hz irregular buzz)
      this.flutterPhase = (this.flutterPhase + (38 + rasp * 12) * invSr) % 1;
      const flutter = Math.sin(this.flutterPhase * Math.PI * 2);

      // Gentle human vibrato (~6.6 Hz)
      this.vibPhase = (this.vibPhase + 6.6 * invSr) % 1;
      const vib = Math.sin(this.vibPhase * Math.PI * 2);

      // Real diaphragm frequency responds strongly to breath pressure:
      //  - Overshoot makes attack chirp upward ("PRRREET!")
      //  - Falling pressure makes release droop down ("-uuh!")
      const pBend = (p - 0.85) * 0.14;
      const instFreq = Math.max(
        90,
        baseFreq * (
          1
          + pBend
          + this.breathLP * 0.042
          + vib * 0.009
          + flutter * (0.014 * rasp)
          + this.cycleJitter * (0.022 * rasp)
        )
      );

      // Advance phase
      this.phase += instFreq * invSr;
      if (this.phase >= 1) {
        this.phase -= 1;
        // Cycle-to-cycle Mylar snap-period jitter + alternating sub-harmonic bias
        this.cycleJitter = this.rand();
        this.subSign = -this.subSign;
      }

      // Asymmetric slapping valve opening curve (narrow bright pulse!)
      const activeDuty = Math.max(0.11, Math.min(0.42, duty + (p - 0.85) * 0.06 + flutter * 0.02 * rasp));
      let valve = 0;
      if (this.phase < activeDuty) {
        const u = this.phase / activeDuty;
        // Steep pop-open front, sharp snap-shut trailing edge
        const rise = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 1.45);
        // Subtle cycle-to-cycle sub-harmonic asymmetry (REAL kazoo/torotot rasp!)
        const subMod = 1 + this.subSign * 0.16 * rasp + flutter * 0.12 * rasp;
        valve = rise * subMod;
      } else {
        // Tiny closed-membrane rebound dip mimicking elastic Mylar bounce
        const v = (this.phase - activeDuty) / (1 - activeDuty);
        valve = -0.18 * Math.exp(-v * 9.0) * Math.sin(v * Math.PI * 3.0);
      }

      // Detect exact snap-shut rim-slap event to fire a tiny crisp plastic click!
      if (this.prevOpen > 0.25 && this.phase >= activeDuty) {
        this.slapEnv = 0.7 + 0.3 * Math.abs(this.rand());
      }
      this.prevOpen = this.phase < activeDuty ? valve : 0;
      this.slapEnv *= 0.88;
      const slapClick = this.slapEnv * (0.45 + 0.55 * white) * (0.28 + 0.25 * rasp);

      // Breath-gated turbulent jet hiss: noisy air escapes mainly while valve is OPEN!
      const rawHiss = white - this.prevHiss;
      this.prevHiss = white;
      this.hissHP = this.hissHP * 0.48 + rawHiss * 0.52;
      const jetNoise = this.hissHP * (0.14 + valve * 0.95) * noiseAmt;

      // Combined excitation entering the conical plastic horn waveguide
      const reedExcite = (valve * 1.18 + slapClick + jetNoise) * Math.min(1.25, p * 1.05);

      // Read delayed acoustic reflection inside hollow flared conical horn
      const delayLen = sampleRate / (instFreq * 1.003);
      const refl = this.readDelay(delayLen);

      // Conical horn open-bell radiation lowpass damping
      this.tubeLP = this.tubeLP * 0.44 + refl * 0.56;

      // Mild in-loop plastic wall nonlinear coupling
      const loopVal = Math.tanh((reedExcite * 0.72 + this.tubeLP * fb) * 1.35);
      this.delayBuf[this.delayWrite] = loopVal;
      this.delayWrite = (this.delayWrite + 1) % this.maxDelay;

      // Radiate crisp horn output with controlled asymmetric Mylar saturation
      const mixed = reedExcite * 0.52 + this.tubeLP * 0.78 + loopVal * 0.35;
      const biased = mixed + 0.16 * mixed * mixed;
      const saturated = Math.tanh(biased * drive * (0.7 + 0.35 * p)) / Math.tanh(drive * 0.92);

      // DC blocker keeps signal centered cleanly
      const dcOut = saturated - this.dcPrevX + 0.995 * this.dcPrevY;
      this.dcPrevX = saturated;
      this.dcPrevY = dcOut;

      // Gentle ear-friendly smoothing so high partials bite without digital fizz
      this.outLP = this.outLP * 0.32 + dcOut * 0.68;

      // Low-pressure buzz sputter as user releases breath
      const buzzFade = p < 0.35 ? (0.8 + 0.2 * flutter) : 1.0;
      out[i] = this.outLP * Math.min(1, p * 1.25) * buzzFade * 0.58;
    }

    return true;
  }
}

registerProcessor('${TOROTOT_WORKLET_NAME}', TorototReedProcessor);
`;
