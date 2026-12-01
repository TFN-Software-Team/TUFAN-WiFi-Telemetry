import "server-only";
import postgres from "postgres";

// Tek veritabanı: kullanıcılar + son 1 saatin TEL satırları + alarm sesi.
// DATABASE_URL: Vercel → Storage → Neon bağlanınca otomatik eklenir.

declare global {
  var __tufanSql: postgres.Sql | undefined;
  var __tufanSchema: Promise<void> | undefined;
}

function connect(): postgres.Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL tanımlı değil (bkz. web/README.md)");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  return postgres(url, {
    max: 3,
    idle_timeout: 20,
    ssl: local ? false : "require",
    // Neon'un havuzlu (pooler) adresi prepared statement desteklemez.
    prepare: false,
    onnotice: () => {},
  });
}

export function sql(): postgres.Sql {
  globalThis.__tufanSql ??= connect();
  return globalThis.__tufanSql;
}

/** Tabloları ilk kullanımda oluşturur (her sunucu örneğinde bir kez). */
export function ensureSchema(): Promise<void> {
  globalThis.__tufanSchema ??= (async () => {
    const db = sql();
    await db`
      CREATE TABLE IF NOT EXISTS users (
        id            SERIAL PRIMARY KEY,
        username      TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role          TEXT NOT NULL CHECK (role IN ('admin', 'viewer')),
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_login_at TIMESTAMPTZ
      )`;
    await db`
      CREATE TABLE IF NOT EXISTS tel_lines (
        id          BIGSERIAL PRIMARY KEY,
        received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        seq         INTEGER,
        line        TEXT NOT NULL
      )`;
    await db`CREATE INDEX IF NOT EXISTS tel_lines_received_at ON tel_lines (received_at)`;
    await db`
      CREATE TABLE IF NOT EXISTS login_failures (
        ip     TEXT NOT NULL,
        at     TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
    await db`CREATE INDEX IF NOT EXISTS login_failures_ip_at ON login_failures (ip, at)`;
    // Admin'in yüklediği alarm sesi (tek kayıt; herkes aynı sesi duyar).
    await db`
      CREATE TABLE IF NOT EXISTS alarm_sound (
        id         INTEGER PRIMARY KEY CHECK (id = 1),
        name       TEXT NOT NULL,
        mime       TEXT NOT NULL,
        data       BYTEA NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
  })().catch((e) => {
    globalThis.__tufanSchema = undefined; // sonraki istekte tekrar dene
    throw e;
  });
  return globalThis.__tufanSchema;
}

/** Geçmiş en fazla bu kadar tutulur. */
export const HISTORY_MINUTES = 60;
