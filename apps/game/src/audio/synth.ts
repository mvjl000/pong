/**
 * The game's sounds, built from oscillators and noise rather than audio files. Each function
 * schedules one sound and leaves nothing behind.
 */

export interface Sound {
  context: BaseAudioContext;
  output: AudioNode;
  /** When to play, on the context's clock. */
  time: number;
  /** Loudness, 0..1. */
  volume: number;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(context: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    noiseBuffers.set(context, buffer);
  }
  return buffer;
}

/** A gain that jumps up without a click and then fades out. */
function envelope({ context, output, time }: Sound, peak: number, attack: number, length: number): GainNode {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  gain.connect(output);
  return gain;
}

interface Tone {
  type: OscillatorType;
  from: number;
  to: number;
  /** Time taken to glide between the two pitches. */
  glide: number;
  peak: number;
  attack?: number;
  length: number;
}

function tone(sound: Sound, { type, from, to, glide, peak, attack = 0.002, length }: Tone): void {
  const { context, time, volume } = sound;
  const oscillator = context.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, time);
  oscillator.frequency.exponentialRampToValueAtTime(to, time + glide);
  oscillator.connect(envelope(sound, peak * volume, attack, length));
  oscillator.start(time);
  oscillator.stop(time + length);
}

interface Noise {
  filter: BiquadFilterType;
  from: number;
  to: number;
  peak: number;
  attack?: number;
  length: number;
}

function noise(sound: Sound, { filter, from, to, peak, attack = 0.001, length }: Noise): void {
  const { context, time, volume } = sound;
  const source = context.createBufferSource();
  source.buffer = noiseBuffer(context);
  const shape = context.createBiquadFilter();
  shape.type = filter;
  shape.frequency.setValueAtTime(from, time);
  shape.frequency.exponentialRampToValueAtTime(to, time + length);
  source.connect(shape).connect(envelope(sound, peak * volume, attack, length));
  source.start(time);
  source.stop(time + length);
}

/** A well-timed hit: a bright wooden knock with a thump underneath, higher and crisper when harder. */
export function playTimedHit(sound: Sound, strength: number): void {
  const pitch = 360 + 260 * strength;
  tone(sound, { type: 'triangle', from: pitch * 1.5, to: pitch, glide: 0.03, peak: 0.75, length: 0.16 });
  tone(sound, { type: 'sine', from: pitch * 2.76, to: pitch * 2.7, glide: 0.03, peak: 0.16, length: 0.06 });
  noise(sound, { filter: 'bandpass', from: 2600, to: 1800, peak: 0.15 + 0.35 * strength, length: 0.025 });
  tone(sound, { type: 'sine', from: 170, to: 65, glide: 0.1, peak: 0.45, length: 0.18 });
}

/**
 * A hit without a tap: a muffled pat, as if the ball landed on a cushion.
 * @param worn how much of the paddle's patience is used up, 0..1; the pat sinks as it runs out
 */
export function playSoftHit(sound: Sound, worn: number): void {
  const pitch = 290 - 150 * worn;
  noise(sound, { filter: 'lowpass', from: 1700 - 700 * worn, to: 350, peak: 0.8, attack: 0.006, length: 0.1 });
  tone(sound, { type: 'sine', from: pitch * 1.4, to: pitch, glide: 0.05, peak: 0.6, attack: 0.006, length: 0.15 });
}

/** A brittle crack and a few falling splinters, as the paddle gives way. */
export function playPaddleBreak(sound: Sound): void {
  noise(sound, { filter: 'highpass', from: 1800, to: 900, peak: 0.7, length: 0.09 });
  tone(sound, { type: 'triangle', from: 620, to: 130, glide: 0.16, peak: 0.45, length: 0.2 });
  for (const [delay, pitch] of [
    [0.05, 2100],
    [0.1, 1650],
    [0.17, 1300],
  ] as const) {
    const splinter = { ...sound, time: sound.time + delay };
    tone(splinter, { type: 'triangle', from: pitch, to: pitch * 0.8, glide: 0.03, peak: 0.2, length: 0.05 });
  }
}

/** A short, dull tap that stays in the background. */
export function playWallHit(sound: Sound, strength: number): void {
  const pitch = 170 + 70 * strength;
  tone(sound, { type: 'sine', from: pitch * 1.6, to: pitch, glide: 0.025, peak: 0.8, length: 0.11 });
  noise(sound, { filter: 'lowpass', from: 1100, to: 400, peak: 0.25, length: 0.03 });
}

/** A bubble pop that opens into two rising chime notes. */
export function playEffectCollected(sound: Sound): void {
  tone(sound, { type: 'sine', from: 320, to: 900, glide: 0.05, peak: 0.45, length: 0.07 });
  for (const [delay, pitch, length] of [
    [0.04, 659, 0.22],
    [0.12, 988, 0.45],
  ] as const) {
    const note = { ...sound, time: sound.time + delay };
    tone(note, { type: 'triangle', from: pitch, to: pitch, glide: 0.01, peak: 0.5, attack: 0.004, length });
    tone(note, { type: 'sine', from: pitch * 2, to: pitch * 2, glide: 0.01, peak: 0.14, attack: 0.004, length: length * 0.6 });
  }
}

/** The same chime gone wrong: two notes stepping down, with a sour edge. */
export function playHarmfulEffect(sound: Sound): void {
  noise(sound, { filter: 'bandpass', from: 1400, to: 500, peak: 0.4, length: 0.08 });
  for (const [delay, pitch, length] of [
    [0.03, 466, 0.2],
    [0.14, 311, 0.4],
  ] as const) {
    const note = { ...sound, time: sound.time + delay };
    tone(note, { type: 'triangle', from: pitch, to: pitch * 0.97, glide: length, peak: 0.5, attack: 0.004, length });
    // Slightly out of tune with the first, so that the two beat against each other.
    tone(note, { type: 'square', from: pitch * 1.04, to: pitch, glide: length, peak: 0.09, attack: 0.004, length });
  }
}

/** A cheeky slide up and back down: somebody else's problem now. */
export function playAttack(sound: Sound): void {
  tone(sound, { type: 'sine', from: 320, to: 900, glide: 0.05, peak: 0.4, length: 0.07 });
  const up = { ...sound, time: sound.time + 0.05 };
  tone(up, { type: 'triangle', from: 440, to: 880, glide: 0.14, peak: 0.5, attack: 0.005, length: 0.18 });
  const down = { ...sound, time: sound.time + 0.2 };
  tone(down, { type: 'triangle', from: 880, to: 330, glide: 0.24, peak: 0.5, attack: 0.005, length: 0.34 });
  tone(down, { type: 'square', from: 888, to: 333, glide: 0.24, peak: 0.07, attack: 0.005, length: 0.3 });
}

/** A falling tone with a breath of air, as the ball drops out of sight. */
export function playBallLost(sound: Sound): void {
  tone(sound, { type: 'triangle', from: 440, to: 70, glide: 0.55, peak: 0.6, attack: 0.01, length: 0.7 });
  tone(sound, { type: 'sine', from: 220, to: 45, glide: 0.55, peak: 0.45, attack: 0.01, length: 0.75 });
  noise(sound, { filter: 'lowpass', from: 1800, to: 150, peak: 0.22, attack: 0.04, length: 0.5 });
}
