# Yerel kurulum: telemetriyi kendi bilgisayarında çalıştır

Bu klasör, Wi-Fi telemetrisini **kendi bilgisayarında** kaydetmek ve izlemek
için gereken her şeyi içerir. Kurulum dosyası yok; başlatıcı ilk açılışta
gerekenleri kendisi kurar.

> Sadece izlemek istiyorsan bunlara gerek yok: web paneline giriş yapman
> yeterli (adresi takımdan iste). Bu klasör, verinin **tam kaydını**
> (saniyede 5 satır, CSV) kendi bilgisayarında tutmak ya da UKS arayüzünde
> (TUFAN-monitor) görmek isteyenler içindir.

## Ne açılır

| Pencere | Ne işe yarar |
|---|---|
| **Logger** (siyah pencere) | Buluttan gelen her satırı anında `logger/logs/wifi_*.csv` dosyasına yazar |
| **Web sayfası** `http://localhost:8080` | Canlı değerler, grafik, ham satırlar, CSV indirme |
| **TUFAN-monitor** | UKS arayüzü; **F2** ham satırları gösterir; kendi kaydı `monitor/logs/telem_*_WIFI.csv` |

## Gerekenler

1. **Python 3.10 veya üstü.** Windows: <https://www.python.org/downloads/>.
   Kurulumun ilk ekranında **"Add python.exe to PATH"** kutusunu işaretle.
2. **EMQX bilgileri:** broker adresi ve `tufan-pc` şifresi. Repoda yok
   (bilerek); takım yöneticisinden iste.
3. İnternet (herhangi biri; telefonun hotspot'una bağlı olman gerekmez).

## Kurulum (bir kez)

1. Repoyu indir: GitHub'da **Code → Download ZIP**, ya da `git clone`.
2. ZIP'i **Masaüstü/OneDrive dışında** bir yere aç (ör. `C:\tufan`).
   OneDrive klasörlerinde Python ortamı kurulamayabilir.
3. `yerel\logger\` klasöründe `logger_ayarlar.example.json` dosyasının adını
   **`logger_ayarlar.json`** yap (yalnız `.example` kısmını sil).
4. Bu dosyayı Not Defteri ile aç, `"broker"` satırına EMQX adresini yaz
   (`mqtts://` öneki **olmadan**, ör. `abcd1234.ala.eu-central-1.emqxsl.com`).
   Başka bir şeyi değiştirme. Kaydet.

## Çalıştırma

**Windows:** `yerel` klasöründe **`wifi_baslat.bat`** dosyasına çift tıkla.

**Linux / macOS:** terminalde
```bash
cd yerel
./wifi_baslat.sh
```

- İlk açılışta 1–2 dakika "Python ortamı hazırlanıyor" yazar (bir kez).
- `tufan-pc` şifresini sorar. **Yazarken ekranda bir şey görünmez**, bu
  normal; yazıp Enter'a bas.
- Logger penceresinde `MQTT BAGLANDI` görünce bağlantı tamamdır. Web sayfası
  ve TUFAN-monitor kendiliğinden açılır.
- **Kapatmak:** TUFAN-monitor penceresini kapat; logger da kapanır.

Bilgisayar S3 kartıyla **aynı hotspot'a** bağlıysa bulut olmadan da olur:
`wifi_baslat.bat esp` (S3'ün IP'si farklıysa: `wifi_baslat.bat esp 172.20.10.5`).

## Sorun çözme

| Ekranda | Sebep / çözüm |
|---|---|
| `Python 3.10+ bulunamadı` | Python'u kur ("Add to PATH" işaretli), pencereyi kapatıp yeniden aç |
| `Python ortamı oluşturulamadı` / *permission denied* | Klasörü `C:\tufan` gibi bir yere taşı (Masaüstü/OneDrive dışı) |
| `logger_ayarlar.json oluşturuldu ama boş` | Kurulum 3–4. adımları yap |
| `MQTT BAGLANTI REDDI: Bad user name or password` | Şifre yanlış yazıldı; pencereyi kapatıp yeniden çalıştır |
| `MQTT BAGLANDI` hiç gelmiyor | `broker` satırı yanlış ya da başında `mqtts://` kalmış |
| `8080 portunda zaten bir logger çalışıyor` | Önceki pencere açık kalmış; onu kapat |
| Bağlandı ama veri yok | S3 kapalı ya da hotspot'a bağlı değil (iPhone: Ayarlar → Kişisel Erişim Noktası sayfasını açık tut) |
| İnternet değişti / kısa kesinti | Bir şey yapma; logger birkaç dakika içinde kendisi yeniden bağlanır |
| Bilgisayar uykuya geçti | Uyku sırasında gelen satırlar kaydedilmez; uzun testte uyku/kapak kapatmayı kapat |

## Klasörler

| Klasör | İçerik | Kaynağı |
|---|---|---|
| `logger/` | `logger.py`, web sayfası (`index.html`), testler | TUFAN-UKS-TELEMETRY `esptest-webserver` dalı `pc/wifi-telemetri` (c8105e6) |
| `monitor/` | TUFAN-monitor (UKS arayüzü), `--port WIFI` kaynağı dahil | TUFAN-monitor `esptest-webserver` dalı (2f2702d) |
| `wifi_baslat.*` | Başlatıcılar | bu repo |

Testler: `.venv` kurulduktan sonra `cd logger && ../.venv/bin/pytest -q` (16 test)
ve `cd monitor && ../.venv/bin/pytest -q` (188 test). Windows'ta
`..\.venv\Scripts\pytest -q`.
