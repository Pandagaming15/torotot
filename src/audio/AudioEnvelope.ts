/**
 * Click-free Web Audio parameter ramping utilities for blowing attack, sustain
 * flutter, and smooth release transitions.
 */
export function rampTo(
  param: AudioParam,
  target: number,
  now: number,
  duration: number
): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(target, now + Math.max(0.004, duration));
}

export function expApproach(
  param: AudioParam,
  target: number,
  now: number,
  timeConstant: number
): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(Math.max(0.0001, param.value), now);
  param.setTargetAtTime(Math.max(0.0001, target), now, Math.max(0.005, timeConstant));
}

/**
 * Generates an asymmetric soft-clipping waveshaper curve mimicking a thin
 * Mylar plastic reed slapping against its circular housing aperture.
 */
export function createReedSaturationCurve(drive: number, samples = 1024): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    // Slight asymmetry introduces realistic even harmonics of a buzzing membrane
    const biased = x + 0.14 * x * x;
    curve[i] = Math.tanh(biased * drive) / Math.tanh(drive);
  }
  return curve;
}

/**
 * Generates a short loopable filtered white-noise buffer used for the breathy
 * puff at the start of each blow and continuous air turbulence.
 */
export function createBreathNoiseBuffer(ctx: BaseAudioContext, seconds = 1.5): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let lastOut = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    // Gentle pink-ish tilt for natural breath air hiss
    lastOut = (lastOut + 0.08 * white) / 1.08;
    data[i] = lastOut * 2.4 + white * 0.35;
  }
  return buffer;
}
