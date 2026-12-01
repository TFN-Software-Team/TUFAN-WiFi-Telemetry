import { getUser } from "@/lib/session";

// Giriş yapmış kullanıcının tarayıcısına canlı yayın bağlantı bilgisini verir.
// MQTT_WEB_USER yalnız OKUYABİLEN bir EMQX kullanıcısı olmalı (bkz. README:
// EMQX → Access Control → Authorization: tufan-web yalnız tufan/aks/# subscribe).
export async function GET() {
  if (!(await getUser())) return new Response("giriş gerekli", { status: 401 });
  const url = process.env.MQTT_WSS_URL;
  const username = process.env.MQTT_WEB_USER;
  const password = process.env.MQTT_WEB_PASSWORD;
  if (!url || !username || !password) {
    return Response.json({ error: "Sunucuda MQTT ayarları eksik (MQTT_WSS_URL, MQTT_WEB_USER, MQTT_WEB_PASSWORD)." },
      { status: 500 });
  }
  return Response.json(
    { url, username, password, topicBase: process.env.MQTT_TOPIC_BASE || "tufan/aks" },
    { headers: { "cache-control": "no-store" } },
  );
}
