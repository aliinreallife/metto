// Standalone so the browser and bundled Android sounds use the same waveform.
// Rebuild the two APK resources with node scripts/render-ride-chimes.mjs.
export const CHIME_RATE = 24000;
export type RideCue = "transfer" | "destination";

export function renderChime(cue: RideCue) {
  const transfer = cue === "transfer";
  const tones = transfer ? [660, 990] : [880, 660, 523.25];
  const spacing = transfer ? 0.21 : 0.28;
  const tail = transfer ? 0.55 : 0.72;
  const samples = new Float32Array(Math.round(((tones.length - 1) * spacing + tail) * CHIME_RATE));
  for (const [note, hz] of tones.entries()) {
    const offset = Math.round(note * spacing * CHIME_RATE);
    const last = note === tones.length - 1;
    const decay = transfer ? (last ? 7 : 10) : (last ? 5.6 : 8);
    const peak = transfer ? 0.4 : 0.34;
    for (let i = 0; i < tail * CHIME_RATE; i++) {
      const t = i / CHIME_RATE;
      const phase = 2 * Math.PI * hz * t;
      // Rounded strike, brief glass overtones and a tapered release.
      const attack = Math.min(1, t / (transfer ? 0.007 : 0.013));
      const release = Math.min(1, (tail - t) / 0.08);
      const envelope = peak * attack * release * Math.exp(-decay * t);
      const above = (transfer ? 0.23 : 0.14) * Math.sin(phase * 2.006) + 0.055 * Math.sin(phase * 3.02);
      samples[offset + i] += envelope * (Math.sin(phase) + Math.exp(-12 * t) * above);
    }
  }
  return samples;
}
