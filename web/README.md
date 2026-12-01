# Web paneli (Vercel)

Şifreli girişli canlı telemetri paneli. İzleyen kişi hiçbir şey kurmaz;
adresi açar, kullanıcı adı ve şifresiyle girer.

```
S3 ──► EMQX ──(canlı, saniyede 5 satır, WSS)──────────► Tarayıcı (giriş sonrası)
         └──(kural: saniyede 1 satır, HTTP POST)──► /api/ingest ──► Neon Postgres
                                                                  (son 1 saat + kullanıcılar)
```

| Sayfa | Kim | Ne |
|---|---|---|
| `/giris` | herkes | kullanıcı adı + şifre |
| `/` | giriş yapan | canlı göstergeler, 4 grafik (1 dk – 1 sa), ham satırlar, CSV indirme |
| `/yonetim` | admin | kullanıcı ekle / sil / şifre sıfırla / yetki değiştir |
| `/hesap` | giriş yapan | kendi şifresini değiştir |
| `/kurulum` | yalnız hiç kullanıcı yokken | ilk admin hesabı (`SETUP_TOKEN` ister) |

Güvenlik: şifreler bcrypt ile özetlenir; oturum 12 saatlik imzalı çerezdir
(HttpOnly); aynı IP'den 15 dakikada 10 hatalı girişten sonra bekletilir;
silinen kullanıcının oturumu bir sonraki istekte kapanır. Tarayıcı EMQX'e
**yalnız okuyabilen** `tufan-web` kullanıcısıyla bağlanır; bu bilgi sadece
giriş yapana verilir.

---

## Kurulum (bir kez, ~20 dk)

Gizli değerlerin hiçbiri koda yazılmaz; hepsi Vercel'de ortam değişkenidir.

### 1. EMQX: okuma kullanıcısı ve kayıt kuralı

EMQX Cloud konsolu → deployment:

1. **Access Control → Authentication → Add:** kullanıcı `tufan-web`, güçlü bir şifre.
2. **Access Control → Authorization → Add:** kullanıcı `tufan-web` için
   - `tufan/aks/#` → **Subscribe → Allow**
   - `#` → **Publish → Deny**

   (Böylece tarayıcıya verilen bilgiyle kimse veri gönderemez.)
3. **Overview:** "WebSocket over TLS/SSL" portunu not et (genelde **8084**).
   Adres: `wss://<deployment-adresi>:8084/mqtt`.
4. **Data Integration → HTTP Server** bağlayıcısı (Vercel adresi belli olunca, 4. adımdan sonra):
   - URL: `https://<site-adresi>/api/ingest`, method **POST**
   - Header: `Authorization: Bearer <INGEST_TOKEN>`, `Content-Type: text/plain`
   - Body: `${payload}`
   - Kural SQL'i (saniyede 1 satır; seq 5'in katı olanlar):
     ```sql
     SELECT payload FROM "tufan/aks/tel"
     WHERE int(nth(3, split(payload, ','))) mod 5 = 0
     ```
     Kaydetmeden önce konsoldaki **SQL test** ile örnek bir TEL satırında dene
     (ör. `TEL,2,10,...` geçmeli, `TEL,2,11,...` geçmemeli). Bu sözdizimi
     EMQX'te henüz denenmedi; hata verirse `WHERE` satırını silmek de çalışır,
     ama o zaman kural kotası 5 kat hızlı harcanır.

### 2. GitHub → Vercel

1. <https://vercel.com> → GitHub ile giriş → **Add New → Project** →
   `TFN-Software-Team/TUFAN-WiFi-Telemetry` → **Import**.
2. **Root Directory: `web`** (önemli). Framework: Next.js (kendisi seçer).

### 3. Veritabanı

Vercel projesi → **Storage → Create → Neon (Postgres)** → projeye bağla.
`DATABASE_URL` kendiliğinden eklenir. Tablolar ilk istekte kendiliğinden oluşur.

### 4. Ortam değişkenleri

Vercel → Settings → **Environment Variables** (Production):

| Ad | Değer |
|---|---|
| `SESSION_SECRET` | rastgele ≥32 karakter (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`) |
| `SETUP_TOKEN` | ilk admin için tek seferlik anahtar (rastgele) |
| `INGEST_TOKEN` | EMQX'in kullanacağı anahtar (rastgele) |
| `MQTT_WSS_URL` | `wss://<deployment-adresi>:8084/mqtt` |
| `MQTT_WEB_USER` | `tufan-web` |
| `MQTT_WEB_PASSWORD` | 1. adımdaki şifre |
| `MQTT_TOPIC_BASE` | `tufan/aks` |

Sonra **Deployments → Redeploy**.

### 5. İlk admin

`https://<site-adresi>/kurulum` → `SETUP_TOKEN` + kullanıcı adı + şifre.
Bu sayfa ilk hesaptan sonra kapanır. Diğer kişileri **Kullanıcılar**
sayfasından ekle.

---

## Kota (ücretsiz planlar)

| Kota | Harcayan | Yaklaşık |
|---|---|---|
| EMQX trafik 1 GB/ay | izleyen her kişi ~3–4 MB/saat | ~200 kişi-saat/ay — **ilk dolacak olan** |
| EMQX kural işlemi 1 M/ay | saniyede 1 kayıt | S3 ~275 saat/ay açık kalabilir |
| Vercel fonksiyon 1 M/ay | aynı kayıtlar + sayfa istekleri | aynı |

EMQX'te harcama limiti $0 ise kota dolunca yayın o ay durabilir; kullanımı
konsoldan izleyin.

---

## Yerel geliştirme (EMQX / Neon / S3 olmadan)

```bash
cd web
npm install
cp .env.example .env.local
npm run dev:ortam     # 1. terminal: bellek içi veritabanı + MQTT + sahte S3
npm run dev           # 2. terminal → http://localhost:3000/kurulum
```
`.env.example`'daki yerel değerlerle çalışır (kurulum anahtarı `yerel-kurulum`).
Kontrol: `npx tsc --noEmit && npx eslint src && npx next build`.

## S3 kapalıyken canlı siteyi denemek (gerçek EMQX'e sahte veri)

```bash
cd web
npm run sahte-s3 -- <broker-adresi> tufan-aks   # şifreyi sorar (her harf * görünür)
```
`tufan/aks/tel`'e saniyede 5 sahte satır basar; panel "SAHTE VERİ" gösterir,
EMQX kuralı kayda da yazar. Ctrl+C ile durur. **Gerçek S3 açıkken çalıştırma.**
Şifre `WifiSecrets.h`'teki `MQTT_TEL_PASSWORD`'tür; oradaki `\\` gerçekte tek `\`'dir.
`SICAKLIK_TESTI=1` ile sıcaklık uyarısı da denenir.
