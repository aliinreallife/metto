import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CHIME_RATE, renderChime } from "./ride-chime";

it.each([
  { cue: "transfer", seconds: 0.76, spacing: 0.21, pitches: [660, 990] },
  { cue: "destination", seconds: 1.28, spacing: 0.28, pitches: [880, 660, 523] },
] as const)("plays the $cue pattern identically on web and Android", ({ cue, seconds, spacing, pitches }) => {
  const samples = renderChime(cue);
  expect(samples.length / CHIME_RATE).toBeCloseTo(seconds);
  expect(samples[0]).toBe(0);
  expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.001);
  const wav = readFileSync("android/app/src/main/res/raw/ride_" + cue + ".wav");
  expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
  expect(wav.readUInt32LE(24)).toBe(CHIME_RATE);
  expect(wav.length).toBe(44 + 2 * samples.length);
  expect(samples.every((v, i) => Math.abs(v) < 1 && Math.abs(wav.readInt16LE(44 + 2*i) - v * 32767) < 1)).toBe(true);

  // Estimate each pitch from upward zero crossings after its attack.
  for (const [note, hz] of pitches.entries()) {
    const begin = Math.round((note * spacing + 0.025) * CHIME_RATE);
    const slice = samples.slice(begin, begin + CHIME_RATE / 10);
    const cycles = slice.reduce((n, v, i) => n + Number(v > 0 && slice[i - 1] <= 0), 0);
    expect(Math.abs(cycles * 10 - hz)).toBeLessThanOrEqual(12);
  }
});
