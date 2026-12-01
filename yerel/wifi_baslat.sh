#!/usr/bin/env bash
# TUFAN Wi-Fi telemetri — yerel başlatıcı (Linux / macOS).
#
#   ./wifi_baslat.sh            EMQX (bulut) üzerinden; tufan-pc şifresini sorar
#   ./wifi_baslat.sh esp [IP]   bilgisayar S3 ile aynı hotspot'tayken, buluta gerek yok
#
# İlk çalıştırmada Python ortamını (.venv) kendisi kurar. Sırayla: logger'ı
# başlatır, web sayfasını açar (http://localhost:8080), TUFAN-monitor'ü açar.
# Monitor penceresi kapanınca (ya da Ctrl+C) logger da kapanır.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV="$HERE/.venv"
PY="$VENV/bin/python"
LOGGER_DIR="$HERE/logger"
MONITOR_DIR="$HERE/monitor"
PORT=8080

# ---- 1) Python ortamı ----
if [[ ! -x "$PY" ]]; then
  command -v python3 >/dev/null || { echo "HATA: python3 bulunamadı. Python 3.10+ kurun."; exit 1; }
  echo ">> İlk kurulum: Python ortamı hazırlanıyor (1-2 dk)…"
  python3 -m venv "$VENV"
  "$PY" -m pip install -q --upgrade pip
  "$PY" -m pip install -q -r "$HERE/requirements.txt"
fi

# ---- 2) kaynak seçimi ----
mode="${1:-mqtt}"
case "$mode" in
  esp)
    logger_args=(--source esp --esp "http://${2:-172.20.10.3}")
    ;;
  mqtt)
    if [[ ! -f "$LOGGER_DIR/logger_ayarlar.json" ]]; then
      cp "$LOGGER_DIR/logger_ayarlar.example.json" "$LOGGER_DIR/logger_ayarlar.json"
      echo "HATA: $LOGGER_DIR/logger_ayarlar.json oluşturuldu ama boş."
      echo "      İçindeki \"broker\" satırına EMQX adresini yazıp tekrar çalıştırın (README'ye bakın)."
      exit 1
    fi
    if [[ -z "${TUFAN_MQTT_PASSWORD:-}" ]] && ! grep -q '"password": *"[^"]' "$LOGGER_DIR/logger_ayarlar.json"; then
      read -r -s -p "EMQX tufan-pc şifresi (yazarken görünmez): " TUFAN_MQTT_PASSWORD
      echo
      export TUFAN_MQTT_PASSWORD
    fi
    logger_args=(--source mqtt)
    ;;
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac

if curl -s -m 1 "http://127.0.0.1:$PORT/api/status" >/dev/null 2>&1; then
  echo "HATA: $PORT portunda zaten bir logger çalışıyor. Önce onu kapatın."
  exit 1
fi

# ---- 3) logger ----
echo ">> Logger başlıyor (${logger_args[*]})"
(cd "$LOGGER_DIR" && exec "$PY" logger.py "${logger_args[@]}") &
LOGGER_PID=$!
trap 'echo ">> Logger kapatılıyor"; kill "$LOGGER_PID" 2>/dev/null || true; wait "$LOGGER_PID" 2>/dev/null || true' EXIT

for _ in $(seq 1 20); do
  curl -s -m 1 "http://127.0.0.1:$PORT/api/status" >/dev/null 2>&1 && break
  kill -0 "$LOGGER_PID" 2>/dev/null || { echo "HATA: logger açılamadı (yukarıdaki mesaja bakın)."; exit 1; }
  sleep 0.5
done

# ---- 4) web sayfası + monitor ----
echo ">> Web sayfası: http://localhost:$PORT"
(xdg-open "http://localhost:$PORT" || open "http://localhost:$PORT") >/dev/null 2>&1 || true

echo ">> TUFAN-monitor açılıyor. Kapatınca logger da kapanır."
cd "$MONITOR_DIR"
"$PY" monitor.py --port WIFI
