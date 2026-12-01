"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { timingSafeEqual } from "node:crypto";
import { createSession, destroySession, requireUser } from "@/lib/session";
import {
  checkPassword, checkUsername, createUser, hashPassword, recordFailure,
  tooManyFailures, userCount, verifyLogin,
} from "@/lib/users";
import { sql } from "@/lib/db";

export type FormState = { error?: string; ok?: string } | undefined;

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "yerel").trim();
}

function safeNext(v: FormDataEntryValue | null): string {
  const s = typeof v === "string" ? v : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/";
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!username || !password) return { error: "Kullanıcı adı ve şifre gerekli." };

  const ip = await clientIp();
  if (await tooManyFailures(ip)) {
    return { error: "Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin." };
  }
  const user = await verifyLogin(username, password);
  if (!user) {
    await recordFailure(ip);
    return { error: "Kullanıcı adı veya şifre hatalı." };
  }
  await createSession(user);
  redirect(safeNext(form.get("next")));
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/giris");
}

function tokenMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** İlk admin: yalnız hiç kullanıcı yokken ve SETUP_TOKEN doğruysa. */
export async function setupFirstAdmin(_: FormState, form: FormData): Promise<FormState> {
  const expected = process.env.SETUP_TOKEN;
  if (!expected) return { error: "Sunucuda SETUP_TOKEN tanımlı değil." };
  if ((await userCount()) > 0) return { error: "Kurulum zaten yapılmış. Giriş sayfasını kullanın." };

  const token = String(form.get("token") ?? "");
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const password2 = String(form.get("password2") ?? "");

  if (!tokenMatches(token, expected)) {
    await recordFailure(await clientIp());
    return { error: "Kurulum anahtarı hatalı." };
  }
  const err = checkUsername(username) ?? checkPassword(password);
  if (err) return { error: err };
  if (password !== password2) return { error: "Şifreler aynı değil." };

  const id = await createUser(username, password, "admin");
  await createSession({ id, username, role: "admin" });
  redirect("/");
}

/** Herkes kendi şifresini değiştirebilir. */
export async function changeOwnPassword(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser();
  const current = String(form.get("current") ?? "");
  const next = String(form.get("password") ?? "");
  const next2 = String(form.get("password2") ?? "");
  if (!(await verifyLogin(me.username, current))) return { error: "Mevcut şifre hatalı." };
  const err = checkPassword(next);
  if (err) return { error: err };
  if (next !== next2) return { error: "Yeni şifreler aynı değil." };
  const hash = await hashPassword(next);
  await sql()`UPDATE users SET password_hash = ${hash} WHERE id = ${me.id}`;
  return { ok: "Şifren değiştirildi." };
}
