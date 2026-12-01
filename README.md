# TUFAN Wi-Fi Telemetri

TUFAN aracının **Wi-Fi yedek telemetri yolu**. Ana kanal **LoRa 433 MHz**'tir;
bu yol yalnız LoRa yeterli menzile ulaşamazsa kullanılır, ikisi aynı anda
kullanılmaz. Jüri kaydı (TUFAN-monitor, LoRa → UKS) bu yolla **değiştirilmez**.

```
 Araç: AKS ──UART──► ESP32-S3 ──Wi-Fi──► Telefon hotspot ──► EMQX bulut (MQTT, TLS)
                                                               │
                ┌──────────────────────────────────────────────┤
                ▼                                              ▼
   web/  Vercel paneli (tarayıcıdan, şifreli giriş)   yerel/  bilgisayarda logger + TUFAN-monitor
         canlı + son 1 saat                                   tam kayıt (CSV) + UKS arayüzü
```

## Hangisi bana lazım?

| Ne istiyorsun | Ne yap |
|---|---|
| **Canlı veriyi izlemek** | Web paneline gir (adresi ve hesabı takım yöneticisinden iste). Kurulum yok. |
| **Tam kaydı kendi bilgisayarına almak / UKS arayüzünde görmek** | [`yerel/README.md`](yerel/README.md): Windows'ta `wifi_baslat.bat`'a çift tıkla. |
| **Web panelini kurmak / yönetmek** | [`web/README.md`](web/README.md): Vercel + Neon + EMQX ayarları. |

## Klasörler

| Klasör | İçerik |
|---|---|
| [`web/`](web/) | Next.js web paneli: giriş, canlı panel, admin paneli, `/api/ingest` |
| [`yerel/`](yerel/) | Logger (`logger.py` + web sayfası), TUFAN-monitor, tek tıkla başlatıcılar |

## Veri biçimi

Her satır 19 alanlı `TEL,2,...` satırıdır (AKS `Telemetry::formatFrame`):

```
TEL,2,973,378,786,0,1,0,33012,32861,33,30,1,790,-1226,8916,1,194666,399
     seq rpm motorV err ok to cellMax cellMin tH tL mod packV akım  SoC bms ts_ms hız
```
`motorV`, `packV` /10 = V · hücre /10000 = V · akım /100 = A (eksi = deşarj) ·
SoC /100 = % · hız /10 = km/h · mod: 1 deşarj, 2 boşta, 3 şarj.

## İlgili repolar (hepsi `esptest-webserver` dalı)

- **TUFAN-AKS:** ESP32 tarafı (S3 köprüsü / simülatör): `demirhanhvo/TUFAN-AKS`
- **TUFAN-UKS-TELEMETRY:** logger'ın kaynağı (`pc/wifi-telemetri`)
- **TUFAN-monitor:** UKS arayüzü (`--port WIFI` kaynağı): `demirhanhvo/TUFAN-monitor`

## Güvenlik

Şifreler repoda **yok**: `.env*`, `logger_ayarlar.json`, `WifiSecrets.h`
`.gitignore`'da. Web paneli gizli değerleri Vercel ortam değişkenlerinden
okur. Yeni bir gizli dosya eklerken önce `.gitignore`'a yaz.
