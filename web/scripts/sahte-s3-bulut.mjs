// Gerçek EMQX'e SAHTE S3 verisi basar (S3 kartı kapalıyken web panelini ve
// "son 1 saat" kaydını denemek için).
//
//   node scripts/sahte-s3-bulut.mjs <broker-adresi> [kullanici]
//   ör. node scripts/sahte-s3-bulut.mjs abcd1234.ala.eu-central-1.emqxsl.com tufan-aks
//
// Şifre ekranda görünmeden sorulur (ya da MQTT_PUB_PASSWORD ortam değişkeni).
// tufan/aks/tel'e saniyede 5 satır, tufan/aks/status'a 5 sn'de bir
// {"sim":true,...} basar; panel "SAHTE VERİ" rozeti gösterir. Kayıt EMQX
// kuralıyla Vercel'e gider (kural her satırı alır: 5 Hz'te kota 5 kat hızlı
// harcanır, uzun süre açık bırakma), bu betik ayrıca bir şey yapmaz.
// Ctrl+C ile durur; çıkarken durum konusuna "online:false" bırakır.
//
// SICAKLIK_TESTI=1 → batarya sıcaklığı her 120 sn'de 35 → 60 °C (uyarı denemesi).
// DİKKAT: gerçek S3 açıkken çalıştırma; iki kaynak aynı konuya basar.

import mqtt from "mqtt";
import readline from "node:readline";
import { randomBytes } from "node:crypto";

const [host, user = "tufan-aks"] = process.argv.slice(2);
if (!host) {
  console.error("Kullanım: node scripts/sahte-s3-bulut.mjs <broker-adresi> [kullanici]");
  process.exit(2);
}
const TOPIC = process.env.MQTT_TOPIC_BASE || "tufan/aks";
const SICAKLIK_TESTI = process.env.SICAKLIK_TESTI === "1";

// Şifreyi karakter karakter okur, her karakter için "*" basar. Yapıştırma
// (Ctrl+Shift+V) terminalin "bracketed paste" işaretlerini de gönderir;
// onlar ayıklanır, yoksa şifre yanlış gider.
function askHidden(q) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(q);
    let buf = "";
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk) => {
      chunk = chunk.replace(/\x1b\[20[01]~/g, "");
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          return resolve(buf);
        }
        if (ch === "\u0003") process.exit(130); // Ctrl+C
        if (ch === "\u007f" || ch === "\b") {
          if (buf.length) { buf = buf.slice(0, -1); process.stdout.write("\b \b"); }
          continue;
        }
        if (ch < " ") continue;
        buf += ch;
        process.stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
}
const password = process.env.MQTT_PUB_PASSWORD || await askHidden(`${user} şifresi (her harf * görünür): `);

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
  return [
    "TEL", 2, seq++, Math.round(spd * 10.3), Math.round(78 * 10 - spd), 0, 1, 0,
    Math.round((cell + 0.006) * 10000), Math.round((cell - 0.006) * 10000),
    SICAKLIK_TESTI ? 35 + Math.round((25 * phase) / 120) : 33 + Math.round(spd / 20), 30,
    spd > 0 ? 1 : 2, Math.round((76 + soc / 20) * 10),
    Math.round(cur * 100), Math.round(soc * 100), 1, Math.round(t * 1000), Math.round(spd * 10),
  ].join(",");
}

const offline = JSON.stringify({ online: false, sim: true, fw: "sahte-s3-bulut" });
const client = mqtt.connect(`mqtts://${host}:8883`, {
  username: user,
  password,
  clientId: `sahte-s3-bulut-${randomBytes(3).toString("hex")}`, // gerçek S3'ü düşürmesin
  reconnectPeriod: 3000,
  will: { topic: `${TOPIC}/status`, payload: offline, qos: 1, retain: true },
});

let timers = [];
client.on("connect", () => {
  console.log(`BAĞLANDI → ${host} (${user}). ${TOPIC}/tel saniyede 5 satır. Durdurmak: Ctrl+C`);
  timers.forEach(clearInterval);
  timers = [
    setInterval(() => client.publish(`${TOPIC}/tel`, telLine(), { qos: 0 }), 200),
    setInterval(() => client.publish(`${TOPIC}/status`, JSON.stringify({
      fw: "sahte-s3-bulut", mqtt: true, online: true, lastSeq: seq - 1,
      uptimeMs: Date.now() - t0, mqttDrops: 0, mqttResent: 0, sim: true, mode: "sim",
    }), { qos: 1, retain: true }), 5000),
    setInterval(() => process.stdout.write(`\rseq ${seq}   `), 1000),
  ];
});
client.on("error", (e) => {
  console.error(`\nMQTT HATASI: ${e.message}`);
  if (/not authorized|bad user|password/i.test(e.message)) process.exit(1);
});
client.on("close", () => timers.forEach(clearInterval));

process.on("SIGINT", () => {
  timers.forEach(clearInterval);
  client.publish(`${TOPIC}/status`, offline, { qos: 1, retain: true }, () => {
    client.end(false, () => { console.log("\nDurdu."); process.exit(0); });
  });
  setTimeout(() => process.exit(0), 3000);
});
