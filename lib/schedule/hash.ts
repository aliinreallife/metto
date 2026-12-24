// SHA-256 integrity verification for downloaded metro data.
//
// The supported Node runtime and HTTPS browsers both provide Web Crypto.
// Avoid including a Node compatibility bundle in every client and worker.
// Without Web Crypto retain the last known good dataset, never skip a check.

function toBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function toHex(digest: ArrayBuffer): string {
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Hex SHA-256 of UTF-8 text, or null when hashing is unavailable. */
export async function sha256Hex(text: string): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest("SHA-256", toBytes(text));
    return toHex(digest);
  } catch {
    return null;
  }
}

/**
 * True only when `text` hashes to `expectedHex` (case-insensitive).
 * False when hashing is unavailable — fail closed, never accept blindly.
 */
export async function verifySha256(text: string, expectedHex: string): Promise<boolean> {
  if (!expectedHex || !/^[0-9a-fA-F]+$/.test(expectedHex)) return false;
  const actual = await sha256Hex(text);
  if (!actual) return false;
  if (actual.length !== expectedHex.length) return false;
  // Constant-time-ish comparison to avoid shortcutting on prefix matches.
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expectedHex.toLowerCase().charCodeAt(i);
  }
  return diff === 0;
}

/** UTF-8 byte size of text (manifest `size` comparison). */
export function utf8Size(text: string): number {
  return toBytes(text).length;
}
