import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { ensureSchema, sql } from "./db";

export const SESSION_COOKIE = "tufan_session";
const SESSION_HOURS = 12;

export type Role = "admin" | "viewer";
export type SessionUser = { id: number; username: string; role: Role };

function key(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    throw new Error("SESSION_SECRET en az 32 karakter olmalı (bkz. web/README.md)");
  }
  return new TextEncoder().encode(s);
}

export async function createSession(user: SessionUser): Promise<void> {
  const expires = new Date(Date.now() + SESSION_HOURS * 3600 * 1000);
  const token = await new SignJWT({ uid: user.id })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Çerezi doğrular VE kullanıcıyı veritabanından okur: silinen ya da rolü
 *  değişen kullanıcı bir sonraki istekte hemen etkilenir. */
export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  let uid: number;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    uid = Number(payload.uid);
    if (!Number.isInteger(uid)) return null;
  } catch {
    return null;
  }
  await ensureSchema();
  const rows = await sql()<SessionUser[]>`
    SELECT id, username, role FROM users WHERE id = ${uid}`;
  return rows[0] ?? null;
}

export async function requireUser(): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect("/giris");
  return u;
}

export async function requireAdmin(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role !== "admin") redirect("/");
  return u;
}
