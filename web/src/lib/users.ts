import "server-only";
import bcrypt from "bcryptjs";
import { ensureSchema, sql } from "./db";
import type { Role, SessionUser } from "./session";

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
export const MIN_PASSWORD = 8;

export function checkUsername(u: string): string | null {
  return USERNAME_RE.test(u)
    ? null
    : "Kullanıcı adı 3–32 karakter olmalı; yalnız küçük harf, rakam, nokta, tire, alt çizgi.";
}

export function checkPassword(p: string): string | null {
  if (p.length < MIN_PASSWORD) return `Şifre en az ${MIN_PASSWORD} karakter olmalı.`;
  if (p.length > 128) return "Şifre en fazla 128 karakter olabilir.";
  return null;
}

export function hashPassword(p: string): Promise<string> {
  return bcrypt.hash(p, 12);
}

export async function userCount(): Promise<number> {
  await ensureSchema();
  const [{ n }] = await sql()<{ n: number }[]>`SELECT count(*)::int AS n FROM users`;
  return n;
}

// Zamanlama farkından "bu kullanıcı var mı" anlaşılmasın diye kullanıcı
// yoksa da bir bcrypt karşılaştırması yapılır.
const DUMMY_HASH = bcrypt.hashSync("tufan-yok-boyle-biri", 12);

export async function verifyLogin(username: string, password: string): Promise<SessionUser | null> {
  await ensureSchema();
  const rows = await sql()<(SessionUser & { password_hash: string })[]>`
    SELECT id, username, role, password_hash FROM users WHERE username = ${username}`;
  const row = rows[0];
  const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) return null;
  await sql()`UPDATE users SET last_login_at = now() WHERE id = ${row.id}`;
  return { id: row.id, username: row.username, role: row.role };
}

export async function createUser(username: string, password: string, role: Role): Promise<number> {
  await ensureSchema();
  const hash = await hashPassword(password);
  const [{ id }] = await sql()<{ id: number }[]>`
    INSERT INTO users (username, password_hash, role)
    VALUES (${username}, ${hash}, ${role}) RETURNING id`;
  return id;
}

export type UserRow = {
  id: number;
  username: string;
  role: Role;
  created_at: Date;
  last_login_at: Date | null;
};

export async function listUsers(): Promise<UserRow[]> {
  await ensureSchema();
  return sql()<UserRow[]>`
    SELECT id, username, role, created_at, last_login_at FROM users ORDER BY username`;
}

export async function adminCount(): Promise<number> {
  const [{ n }] = await sql()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM users WHERE role = 'admin'`;
  return n;
}

// Kaba kuvvet koruması: aynı IP'den 15 dakikada 10 hatalı girişten sonra bekletilir.
const FAIL_WINDOW_MIN = 15;
const FAIL_LIMIT = 10;

export async function tooManyFailures(ip: string): Promise<boolean> {
  await ensureSchema();
  const [{ n }] = await sql()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM login_failures
    WHERE ip = ${ip} AND at > now() - make_interval(mins => ${FAIL_WINDOW_MIN})`;
  return n >= FAIL_LIMIT;
}

export async function recordFailure(ip: string): Promise<void> {
  await sql()`INSERT INTO login_failures (ip) VALUES (${ip})`;
  await sql()`DELETE FROM login_failures WHERE at < now() - interval '1 day'`;
}
