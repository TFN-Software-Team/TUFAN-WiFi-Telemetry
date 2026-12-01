import { ensureSchema, HISTORY_MINUTES, sql } from "@/lib/db";
import { getUser } from "@/lib/session";

// GET /api/history?minutes=15            → JSON  [{t: ms, line}]
// GET /api/history?minutes=60&format=csv → CSV indirme (noktalı virgül ayraçlı)
export async function GET(req: Request) {
  if (!(await getUser())) return new Response("giriş gerekli", { status: 401 });
  const url = new URL(req.url);
  const minutes = Math.min(HISTORY_MINUTES, Math.max(1, Number(url.searchParams.get("minutes")) || 15));

  await ensureSchema();
  const rows = await sql()<{ received_at: Date; line: string }[]>`
    SELECT received_at, line FROM tel_lines
    WHERE received_at > now() - make_interval(mins => ${minutes})
    ORDER BY received_at, id`;

  if (url.searchParams.get("format") === "csv") {
    // Saat Türkiye saatiyle (UTC+3) yazılır.
    const tr = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3,
    });
    const out = ["no;bulut_zaman_tr;tel_satiri"];
    rows.forEach((r, i) => out.push(`${i + 1};${tr.format(r.received_at).replace(",", ".")};${r.line}`));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "_");
    return new Response(out.join("\r\n") + "\r\n", {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="tufan_web_son${minutes}dk_${stamp}.csv"`,
        "cache-control": "no-store",
      },
    });
  }
  return Response.json(
    rows.map((r) => ({ t: r.received_at.getTime(), line: r.line })),
    { headers: { "cache-control": "no-store" } },
  );
}
