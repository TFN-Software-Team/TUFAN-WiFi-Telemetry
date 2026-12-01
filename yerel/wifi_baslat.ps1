# TUFAN Wi-Fi telemetri — yerel başlatıcı (Windows). Çift tıklama için wifi_baslat.bat kullanın.
#
#   wifi_baslat.bat            EMQX (bulut) üzerinden; tufan-pc şifresini sorar
#   wifi_baslat.bat esp [IP]   bilgisayar S3 ile aynı hotspot'tayken
#
# İlk çalıştırmada Python ortamını (.venv) kendisi kurar. Sırayla: logger'ı
# başlatır, web sayfasını açar (http://localhost:8080), TUFAN-monitor'ü açar.
# Monitor penceresi kapanınca logger da kapanır.
param([string]$Mode = "mqtt", [string]$EspIp = "172.20.10.3")
$ErrorActionPreference = "Stop"

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Venv = Join-Path $Here ".venv"
$Py = Join-Path $Venv "Scripts\python.exe"
$LoggerDir = Join-Path $Here "logger"
$MonitorDir = Join-Path $Here "monitor"
$Port = 8080

function Fail($msg) { Write-Host "HATA: $msg" -ForegroundColor Red; Read-Host "Kapatmak için Enter"; exit 1 }

# ---- 1) Python ortamı ----
if (-not (Test-Path $Py)) {
  $base = $null
  foreach ($c in @("py", "python")) {
    try { & $c -c "import sys; assert sys.version_info >= (3, 10)" 2>$null; if ($LASTEXITCODE -eq 0) { $base = $c; break } } catch {}
  }
  if (-not $base) {
    Fail "Python 3.10+ bulunamadı. https://www.python.org/downloads/ adresinden kurun; kurulumda 'Add python.exe to PATH' kutusunu işaretleyin, sonra bu pencereyi kapatıp yeniden açın."
  }
  Write-Host ">> İlk kurulum: Python ortamı hazırlanıyor (1-2 dk)..."
  & $base -m venv $Venv
  if ($LASTEXITCODE -ne 0) { Fail "Python ortamı oluşturulamadı. Klasörü Masaüstü/OneDrive dışına (ör. C:\tufan) taşıyıp tekrar deneyin." }
  & $Py -m pip install -q --upgrade pip
  & $Py -m pip install -q -r (Join-Path $Here "requirements.txt")
  if ($LASTEXITCODE -ne 0) { Fail "Kütüphaneler kurulamadı (internet bağlantısını kontrol edin)." }
}

# ---- 2) kaynak seçimi ----
$loggerArgs = @()
if ($Mode -eq "esp") {
  $loggerArgs = @("--source", "esp", "--esp", "http://$EspIp")
} else {
  $cfg = Join-Path $LoggerDir "logger_ayarlar.json"
  if (-not (Test-Path $cfg)) {
    Copy-Item (Join-Path $LoggerDir "logger_ayarlar.example.json") $cfg
    Fail "$cfg oluşturuldu ama boş. Not Defteri ile açıp 'broker' satırına EMQX adresini yazın, sonra tekrar çalıştırın."
  }
  $hasPass = (Get-Content $cfg -Raw) -match '"password"\s*:\s*"[^"]'
  if (-not $env:TUFAN_MQTT_PASSWORD -and -not $hasPass) {
    $sec = Read-Host "EMQX tufan-pc şifresi" -AsSecureString
    $env:TUFAN_MQTT_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
      [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  }
  $loggerArgs = @("--source", "mqtt")
}

try { Invoke-WebRequest "http://127.0.0.1:$Port/api/status" -UseBasicParsing -TimeoutSec 1 | Out-Null; Fail "$Port portunda zaten bir logger çalışıyor. Önce onu kapatın." } catch {}

# ---- 3) logger ----
Write-Host ">> Logger başlıyor ($($loggerArgs -join ' '))"
$logger = Start-Process -FilePath $Py -ArgumentList (@("logger.py") + $loggerArgs) -WorkingDirectory $LoggerDir -NoNewWindow -PassThru
try {
  $ready = $false
  for ($i = 0; $i -lt 20; $i++) {
    if ($logger.HasExited) { Fail "logger açılamadı (yukarıdaki mesaja bakın)." }
    try { Invoke-WebRequest "http://127.0.0.1:$Port/api/status" -UseBasicParsing -TimeoutSec 1 | Out-Null; $ready = $true; break } catch { Start-Sleep -Milliseconds 500 }
  }
  if (-not $ready) { Write-Host "UYARI: logger yanıt vermedi, yine de devam ediliyor." -ForegroundColor Yellow }

  # ---- 4) web sayfası + monitor ----
  Write-Host ">> Web sayfası: http://localhost:$Port"
  Start-Process "http://localhost:$Port"
  Write-Host ">> TUFAN-monitor açılıyor. Kapatınca logger da kapanır."
  Push-Location $MonitorDir
  & $Py monitor.py --port WIFI
  Pop-Location
} finally {
  Write-Host ">> Logger kapatılıyor"
  if (-not $logger.HasExited) { Stop-Process -Id $logger.Id -Force -ErrorAction SilentlyContinue }
}
