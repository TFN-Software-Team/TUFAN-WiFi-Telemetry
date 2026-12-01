"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, type Role } from "@/lib/session";
import { adminCount, checkPassword, checkUsername, createUser, hashPassword } from "@/lib/users";
import { sql } from "@/lib/db";
import type { FormState } from "./auth";

function role(v: FormDataEntryValue | null): Role {
  return v === "admin" ? "admin" : "viewer";
}

export async function addUser(_: FormState, form: FormData): Promise<FormState> {
  await requireAdmin();
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const err = checkUsername(username) ?? checkPassword(password);
  if (err) return { error: err };
  const exists = await sql()`SELECT 1 FROM users WHERE username = ${username}`;
  if (exists.length) return { error: `"${username}" zaten var.` };
  await createUser(username, password, role(form.get("role")));
  revalidatePath("/yonetim");
  return { ok: `"${username}" eklendi.` };
}

export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  await requireAdmin();
  const id = Number(form.get("id"));
  const password = String(form.get("password") ?? "");
  const err = checkPassword(password);
  if (err) return { error: err };
  const hash = await hashPassword(password);
  const r = await sql()`UPDATE users SET password_hash = ${hash} WHERE id = ${id} RETURNING username`;
  if (!r.length) return { error: "Kullanıcı bulunamadı." };
  return { ok: `"${r[0].username}" kullanıcısının şifresi değiştirildi.` };
}

export async function setRole(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const id = Number(form.get("id"));
  const newRole = role(form.get("role"));
  if (id === me.id && newRole !== "admin") {
    return { error: "Kendi admin yetkini kaldıramazsın (başka bir admin yapmalı)." };
  }
  await sql()`UPDATE users SET role = ${newRole} WHERE id = ${id}`;
  revalidatePath("/yonetim");
  return { ok: "Yetki güncellendi." };
}

export async function deleteUser(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAdmin();
  const id = Number(form.get("id"));
  if (id === me.id) return { error: "Kendini silemezsin." };
  const target = await sql()<{ role: Role; username: string }[]>`
    SELECT role, username FROM users WHERE id = ${id}`;
  if (!target.length) return { error: "Kullanıcı bulunamadı." };
  if (target[0].role === "admin" && (await adminCount()) <= 1) {
    return { error: "Son admin silinemez." };
  }
  await sql()`DELETE FROM users WHERE id = ${id}`;
  revalidatePath("/yonetim");
  return { ok: `"${target[0].username}" silindi.` };
}
