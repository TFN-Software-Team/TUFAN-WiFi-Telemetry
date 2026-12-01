import { timingSafeEqual } from "node:crypto";
import { ensureSchema, HISTORY_MINUTES, sql } from "@/lib/db";
import { parseTel } from "@/lib/tel";

// EMQX "HTTP Server" eylemi buraya POST eder (bkz. web/README.md, EMQX kuralı).
// Gövde: bir ya da birden çok TEL satırı (satır sonuyla ayrılmış), düz metin.
// Kimlik: Authorization: Bearer <INGEST_TOKEN>

function authorized(req: Request): boolean {
  const expected = process.env.INGEST_TOKEN;
  if (!expected) return false;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!authorized(req)) return new Response("yetkisiz", { status: 401 });
  const body = (await req.text()).slice(0, 64 * 1024);
  const rows = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 500)
    .map((line) => ({ line, tel: parseTel(line) }))
    .filter((r) => r.tel !== null)
    .map((r) => ({ line: r.line, seq: r.tel!.seq }));
  if (rows.length === 0) return Response.json({ stored: 0 });

  await ensureSchema();
  const db = sql();
  await db`INSERT INTO tel_lines ${db(rows, "line", "seq")}`;
  // Eski satırları ara ara temizle (her ~50 istekte bir).
  if (Math.random() < 0.02) {
    await db`DELETE FROM tel_lines
             WHERE received_at < now() - make_interval(mins => ${HISTORY_MINUTES})`;
  }
  return Response.json({ stored: rows.length });
}
