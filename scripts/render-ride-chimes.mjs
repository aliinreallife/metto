import { mkdirSync, writeFileSync } from "node:fs";
import { CHIME_RATE, renderChime } from "../lib/ride-chime.ts";

const dir = new URL("../android/app/src/main/res/raw/", import.meta.url);
mkdirSync(dir, { recursive: true });
for (const cue of ["transfer", "destination"]) {
  const samples = renderChime(cue);
  // Mono PCM, 16-bit little-endian. No codec or network is required.
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(CHIME_RATE, 24);
  wav.writeUInt32LE(CHIME_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((value, i) => wav.writeInt16LE(Math.round(value * 32767), 44 + i * 2));
  writeFileSync(new URL("ride_" + cue + ".wav", dir), wav);
}
