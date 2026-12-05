import { randomBytes } from "node:crypto";

const ENCODING = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const TIME_LEN = 10;
const RANDOM_LEN = 16;

let lastTime = 0;
let lastRandom: Uint8Array = new Uint8Array(10);

function encodeTime(now: number): string {
  let mod: number;
  let value = now;
  let out = "";
  for (let i = TIME_LEN - 1; i >= 0; i--) {
    mod = value % 32;
    out = ENCODING[mod] + out;
    value = Math.floor(value / 32);
  }
  return out;
}

function encodeRandom(bytes: Uint8Array): string {
  // Encode 80 bits (10 bytes) as 16 Crockford Base32 chars (5 bits each).
  let out = "";
  let buffer = 0;
  let bitsLeft = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b;
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      bitsLeft -= 5;
      out += ENCODING[(buffer >>> bitsLeft) & 0x1f];
    }
  }
  return out.slice(0, RANDOM_LEN);
}

function incrementRandom(bytes: Uint8Array): Uint8Array {
  const next = new Uint8Array(bytes);
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i] < 0xff) {
      next[i] += 1;
      return next;
    }
    next[i] = 0;
  }
  return new Uint8Array(randomBytes(10));
}

/**
 * Generates a 26-character monotonic ULID-compatible identifier.
 */
export function generateId(nowMs: number = Date.now()): string {
  if (nowMs <= lastTime) {
    lastRandom = incrementRandom(lastRandom);
    return encodeTime(lastTime) + encodeRandom(lastRandom);
  }
  lastTime = nowMs;
  lastRandom = new Uint8Array(randomBytes(10));
  return encodeTime(nowMs) + encodeRandom(lastRandom);
}
