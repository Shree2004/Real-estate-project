import { STRICT_PASSWORDS } from '@re/shared';
import { argon2, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// ---------------------------------------------------------------- passwords (Argon2id, at OWASP's settings)

const COST = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

const argon = (password: string, nonce: Buffer, cost = COST) =>
  new Promise<Buffer>((ok, no) => argon2('argon2id', { message: Buffer.from(password.normalize('NFKC')), nonce, ...cost }, (e, key) => (e ? no(e) : ok(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await argon(password, salt);
  return `$argon2id$v=19$m=${COST.memory},t=${COST.passes},p=${COST.parallelism}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

// Someone unknown takes as long to turn away as someone with a wrong password.
let nobody: Promise<string> | undefined;

export async function checkPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const hash = stored ?? (await (nobody ??= hashPassword(randomBytes(18).toString('base64'))));
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w-]+)\$([\w-]+)$/.exec(hash);
  if (!m) return false;
  const want = Buffer.from(m[5], 'base64url');
  const got = await argon(password, Buffer.from(m[4], 'base64url'), { memory: +m[1], passes: +m[2], parallelism: +m[3], tagLength: want.length });
  return timingSafeEqual(got, want) && !!stored;
}

/** Why a password won't do, or null. */
export function weakPassword(password: string, about: string[], strict = STRICT_PASSWORDS): string | null {
  if (!strict) return null;
  if (password.length < 10) return 'Use at least 10 characters';
  if (password.length > 200) return 'Use at most 200 characters';
  const low = password.toLowerCase();
  if (new Set(low).size < 5) return 'Use more different characters';
  if (about.some((a) => a.length > 3 && low.includes(a.toLowerCase()))) return 'Leave your name and email out of the password';
  if (/^(password|qwerty|welcome|admin|letmein|iloveyou|12345|abcde)/.test(low) && low.length < 16) return 'That one is too easy to guess';
  return null;
}

// ---------------------------------------------------------------- logins and links

export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

// ---------------------------------------------------------------- 6-digit codes (RFC 6238, as every authenticator app makes them)

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 160 random bits, in the letters the apps take. */
export const newSecret = () => [...randomBytes(32)].map((b) => B32[b & 31]).join('');

function fromBase32(s: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of s) {
    value = ((value << 5) | B32.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8) out.push((value >> (bits -= 8)) & 255);
  }
  return Buffer.from(out);
}

export const stepAt = (ms: number) => Math.floor(ms / 30_000);

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The time step a code belongs to, one either side of now; null if wrong, or no newer than the last one used. */
export function matchCode(secret: string, code: string, now: number, last: number): number | null {
  for (const step of [stepAt(now), stepAt(now) - 1, stepAt(now) + 1]) if (step > last && same(codeAt(secret, step), code)) return step;
  return null;
}

/** For the day the phone is lost: ten codes that each work once. */
export const newSpares = () => Array.from({ length: 10 }, () => [...randomBytes(10)].map((b) => B32[b & 31].toLowerCase()).join('').replace(/^(.{5})/, '$1-'));
