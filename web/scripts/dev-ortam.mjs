// Yerel geliştirme ortamı — gerçek EMQX / Neon / S3 OLMADAN siteyi denemek için.
//
//   npm run dev:ortam     (bir terminalde açık kalsın)
//   npm run dev           (ikinci terminalde)
//
// Başlatır:
//   1) Postgres uyumlu bellek içi veritabanı (PGlite)  → 127.0.0.1:54329
//   2) MQTT broker, WebSocket üzerinden                → ws://127.0.0.1:18084/mqtt
//   3) Sahte S3: saniyede 5 TEL satırı + durum mesajı yayınlar,
//      saniyede 1 satırı /api/ingest'e gönderir (EMQX kuralının yaptığını taklit eder)
// Ayarlar web/.env.local'den okunur (örnek: web/.env.example).

import http from "node:http";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { Aedes } from "aedes";
import { WebSocketServer, createWebSocketStream } from "ws";

const env = Object.fromEntries(
  (fs.existsSync(".env.local") ? fs.readFileSync(".env.local", "utf8") : "")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]),
);
const WEB = process.env.WEB_URL || "http://localhost:3000";
const TOPIC = env.MQTT_TOPIC_BASE || "tufan/aks";
// SICAKLIK_TESTI=1 → batarya sıcaklığı her 120 sn'de 35 °C'den 60 °C'ye çıkar
// (paneldeki 40 °C uyarı / 55 °C kritik uyarısını denemek için).
const SICAKLIK_TESTI = process.env.SICAKLIK_TESTI === "1";

// ---- 1) veritabanı ----
const db = await PGlite.create();
const pg = new PGLiteSocketServer({ db, port: 54329, host: "127.0.0.1" });
await pg.start();
console.log("Veritabanı:  postgres://postgres@127.0.0.1:54329/postgres (bellekte, kapatınca silinir)");

// ---- 2) MQTT broker (WebSocket) ----
const broker = await Aedes.createBroker();
broker.authenticate = (_client, user, pass, done) => {
  const ok = user === env.MQTT_WEB_USER && pass?.toString() === env.MQTT_WEB_PASSWORD;
  done(null, ok || user === "sahte-s3");
};
broker.authorizePublish = (client, packet, done) => {
  // tufan-web yalnız okur (gerçek EMQX'teki kuralın aynısı)
  done(client?.id?.startsWith("sahte-s3") ? null : new Error("yalnız okuma"));
};
const httpServer = http.createServer();
const wss = new WebSocketServer({ server: httpServer, path: "/mqtt" });
wss.on("connection", (socket, req) => broker.handle(createWebSocketStream(socket), req));
httpServer.listen(18084, "127.0.0.1", () => console.log("MQTT (WS):   ws://127.0.0.1:18084/mqtt"));

// ---- 3) sahte S3 ----
let seq = 0;
const t0 = Date.now();
function telLine() {
  const t = (Date.now() - t0) / 1000;
  const phase = t % 120; // 120 sn'lik sürüş döngüsü
  let spd = 0;
  if (phase >= 10 && phase < 40) spd = ((phase - 10) / 30) * 45;
  else if (phase >= 40 && phase < 90) spd = 45 + 3 * Math.sin(phase / 3);
  else if (phase >= 90 && phase < 110) spd = 45 * (1 - (phase - 90) / 20);
  const cur = spd > 0 ? -(8 + spd * 0.25 + Math.random() * 1.5) : -(0.2 + Math.random() * 0.2);
  const soc = Math.max(10, 90 - t / 60);
  const cell = 3.2 + soc / 1000;
  const f = [
    "TEL", 2, seq++, Math.round(spd * 10.3), Math.round(78 * 10 - spd), 0, 1, 0,
    Math.round((cell + 0.006) * 10000), Math.round((cell - 0.006) * 10000),
    SICAKLIK_TESTI ? 35 + Math.round((25 * phase) / 120) : 33 + Math.round(spd / 20), 30, spd > 0 ? 1 : 2, Math.round((76 + soc / 20) * 10),
    Math.round(cur * 100), Math.round(soc * 100), 1, Math.round(t * 1000), Math.round(spd * 10),
  ];
  return f.join(",");
}
function pub(topic, payload, retain = false) {
  broker.publish({ cmd: "publish", topic, payload: Buffer.from(payload), qos: 0, retain, dup: false }, () => {});
}
setInterval(() => {
  const line = telLine();
  pub(`${TOPIC}/tel`, line);
  if (seq % 5 === 0) {
    fetch(`${WEB}/api/ingest`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.INGEST_TOKEN}`, "content-type": "text/plain" },
      body: line,
    }).catch(() => {});
  }
}, 200);
setInterval(() => {
  pub(`${TOPIC}/status`, JSON.stringify({
    fw: "dev", ip: "127.0.0.1", rssi: -40, mqtt: true, lastSeq: seq - 1,
    uptimeMs: Date.now() - t0, mqttDrops: 0, mqttResent: 0, sim: true, mode: "sim",
  }), true);
}, 5000);
console.log(`Sahte S3:    ${TOPIC}/tel saniyede 5 satır; ingest → ${WEB}/api/ingest`);

process.on("SIGINT", async () => {
  await pg.stop();
  await db.close();
  process.exit(0);
});
