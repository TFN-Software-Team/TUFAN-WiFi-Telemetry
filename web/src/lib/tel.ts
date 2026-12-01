// TEL v2 satırı (19 alan) — AKS Telemetry::formatFrame ile aynı sıra.
// Kaynak: TUFAN-AKS lib/Telemetry/Telemetry.cpp. Sunucu ve tarayıcı ortak kullanır.
//
// DİKKAT: 4. alan sözleşmede "torque" adlı ama motor gerilimini (deciV) taşır;
// akım centi-Amper'dir (/100 = A, eksi = deşarj).

export const TEL_FIELDS = [
  "tag", "ver", "seq", "rpm", "motorV_x10", "motorErr", "motorValid", "motorTimeout",
  "cellVMax_x10000", "cellVMin_x10000", "tempH", "tempL", "sysState", "packV_x10",
  "current_x100", "soc_x100", "bmsValid", "ts_ms", "spd_x10",
] as const;

export type Tel = {
  seq: number;
  rpm: number;
  motorV: number; // V
  motorErr: number;
  motorValid: boolean;
  motorTimeout: boolean;
  cellVMax: number; // V
  cellVMin: number; // V
  tempH: number; // °C
  tempL: number; // °C
  sysState: number;
  packV: number; // V
  current: number; // A (eksi = deşarj)
  soc: number; // %
  bmsValid: boolean;
  tsMs: number; // kart açılalı geçen ms
  speed: number; // km/h
};

export const SYS_LABEL: Record<number, string> = { 1: "Deşarj", 2: "Boşta", 3: "Şarj" };

/** Bir TEL satırını çözer; biçim bozuksa null döner. */
export function parseTel(line: string): Tel | null {
  const p = line.trim().split(",");
  if (p.length !== TEL_FIELDS.length || p[0] !== "TEL" || p[1] !== "2") return null;
  const n = p.slice(2).map((x) => Number(x));
  if (n.some((x) => !Number.isFinite(x))) return null;
  const [seq, rpm, motorV, motorErr, motorValid, motorTimeout, cMax, cMin, tH, tL,
    sys, packV, cur, soc, bmsValid, ts, spd] = n;
  return {
    seq, rpm,
    motorV: motorV / 10,
    motorErr,
    motorValid: motorValid === 1,
    motorTimeout: motorTimeout === 1,
    cellVMax: cMax / 10000,
    cellVMin: cMin / 10000,
    tempH: tH, tempL: tL,
    sysState: sys,
    packV: packV / 10,
    current: cur / 100,
    soc: soc / 100,
    bmsValid: bmsValid === 1,
    tsMs: ts,
    speed: spd / 10,
  };
}

/** S3'ün tufan/aks/status konusuna yayınladığı durum JSON'u (alanlar isteğe bağlı). */
export type EspStatus = {
  fw?: string;
  ip?: string;
  rssi?: number;
  mqtt?: boolean;
  lastSeq?: number;
  uptimeMs?: number;
  mqttDrops?: number;
  mqttResent?: number;
  sim?: boolean;
  mode?: string;
};

// Batarya sıcaklık eşikleri — AKS ile AYNI değerler (TUFAN-AKS
// include/SystemConfig.h: BMS_WARN_MAX_TEMP_C / BMS_CRITICAL_MAX_TEMP_C,
// ">=" semantiği). 40 °C ve üzeri UYARI; 55 °C ve üzeri AKS FAULT'a geçer ve
// sistemi kapatır. AKS'te değişirse burası da değişmeli.
export const TEMP_WARN_C = 40;
export const TEMP_CRIT_C = 55;

export type TempLevel = "normal" | "uyari" | "kritik";

/** En yüksek batarya sıcaklığına göre seviye. */
export function tempLevel(tempH: number): TempLevel {
  if (tempH >= TEMP_CRIT_C) return "kritik";
  if (tempH >= TEMP_WARN_C) return "uyari";
  return "normal";
}
