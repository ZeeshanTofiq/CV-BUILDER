import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
const options = { N: 1 << 17, r: 8, p: 1, maxmem: 160 * 1024 ** 2 };
const dummyHash = `${randomBytes(16).toString("hex")}:${randomBytes(32).toString("hex")}`;

export const normalizeEmail = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";

export function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email);
}

export const validPassword = (value) => typeof value === "string" && value.length >= 12 && value.length <= 256;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 32, options);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password, storedHash) {
  const validHash = typeof storedHash === "string" && /^[0-9a-f]{32}:[0-9a-f]{64}$/.test(storedHash);
  const [salt, expected] = (validHash ? storedHash : dummyHash).split(":");
  const actual = await derive(password, Buffer.from(salt, "hex"), 32, options);
  return timingSafeEqual(actual, Buffer.from(expected, "hex")) && validHash;
}
