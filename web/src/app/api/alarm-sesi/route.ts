import { ensureSchema, sql } from "@/lib/db";
import { getUser } from "@/lib/session";

// Paneldeki sıcaklık alarmının sesi. Admin yükler (gizli köşe menüsü),
// giriş yapan herkes aynı sesi çalar. Kayıt yoksa tarayıcı varsayılan bip'i çalar.
//
//   GET  ?bilgi=1 → { name, updatedAt } | null      (giriş gerekli)
//   GET           → ses dosyasının kendisi           (giriş gerekli)
//   POST          → multipart "dosya" alanı          (admin)
//   DELETE        → sesi sil, varsayılan bip'e dön   (admin)

// Vercel fonksiyon gövdesi en fazla ~4.5 MB; payı bırak.
const MAX_BYTES = 4 * 1024 * 1024;

type Row = { name: string; mime: string; data: Buffer; updated_at: Date };

export async function GET(req: Request) {
  if (!(await getUser())) return new Response("giriş gerekli", { status: 401 });
  await ensureSchema();
  const info = new URL(req.url).searchParams.has("bilgi");
  if (info) {
    const rows = await sql()<{ name: string; updated_at: Date }[]>`
      SELECT name, updated_at FROM alarm_sound WHERE id = 1`;
    const r = rows[0];
    return Response.json(r ? { name: r.name, updatedAt: r.updated_at.getTime() } : null,
      { headers: { "cache-control": "no-store" } });
  }
  const rows = await sql()<Row[]>`SELECT name, mime, data, updated_at FROM alarm_sound WHERE id = 1`;
  const r = rows[0];
  if (!r) return new Response("ses yok", { status: 404 });
  return new Response(new Uint8Array(r.data), {
    headers: {
      "content-type": r.mime,
      "content-length": String(r.data.length),
      // URL'de ?v=<updatedAt> olduğu için tarayıcı önbelleğinde tutulabilir.
      "cache-control": "private, max-age=86400",
    },
  });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return new Response("giriş gerekli", { status: 401 });
  if (user.role !== "admin") return new Response("yalnız admin", { status: 403 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "Dosya okunamadı." }, { status: 400 });
  }
  const f = form.get("dosya");
  if (!(f instanceof File)) return Response.json({ error: "Dosya seçilmedi." }, { status: 400 });
  if (!f.type.startsWith("audio/")) return Response.json({ error: "Bu bir ses dosyası değil." }, { status: 400 });
  if (f.size > MAX_BYTES) return Response.json({ error: "Dosya en fazla 4 MB olmalı." }, { status: 413 });
  const data = Buffer.from(await f.arrayBuffer());
  const name = f.name.slice(0, 120) || "alarm";
  await ensureSchema();
  await sql()`
    INSERT INTO alarm_sound (id, name, mime, data, updated_at)
    VALUES (1, ${name}, ${f.type}, ${data}, now())
    ON CONFLICT (id) DO UPDATE
      SET name = EXCLUDED.name, mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()`;
  return Response.json({ ok: true });
}

export async function DELETE() {
  const user = await getUser();
  if (!user) return new Response("giriş gerekli", { status: 401 });
  if (user.role !== "admin") return new Response("yalnız admin", { status: 403 });
  await ensureSchema();
  await sql()`DELETE FROM alarm_sound WHERE id = 1`;
  return Response.json({ ok: true });
}
