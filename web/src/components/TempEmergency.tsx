"use client";

// Ekranın ortasında çıkan batarya sıcaklık uyarısı + gizli sesli alarm menüsü.
//
// - 40 °C (uyarı) ve 55 °C (kritik) eşiklerinde pencere açılır.
// - "Gördüm" ile kapanır. Seviye yükselirse (uyarı → kritik) ya da sıcaklık
//   düşüp yeniden yükselirse pencere tekrar açılır.
// - Sesli alarm herkese açık bir ayar değildir: sol alt köşedeki görünmez
//   kareye (yerini bilen) tıklayınca küçük bir menü açılır: sesi aç/kapa,
//   kendi ses dosyanı yükle, dinle, varsayılan bip'e dön. Ayarlar ve dosya
//   yalnız BU tarayıcıda saklanır (localStorage + IndexedDB); sunucuya gitmez.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { TEMP_CRIT_C, TEMP_WARN_C, type TempLevel } from "@/lib/tel";

const RANK: Record<TempLevel, number> = { normal: 0, uyari: 1, kritik: 2 };
const MAX_FILE_MB = 5;

// ---- sesli alarm aç/kapa tercihi (localStorage, sekmeler arası eşitlenir) ----
const SOUND_KEY = "tufan_sesli_alarm";
const SOUND_EVENT = "tufan-sesli-alarm";
function subscribeSound(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(SOUND_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(SOUND_EVENT, cb);
  };
}
const soundSnapshot = () => window.localStorage.getItem(SOUND_KEY) === "1";
const soundServerSnapshot = () => false;
function setSoundPref(on: boolean) {
  window.localStorage.setItem(SOUND_KEY, on ? "1" : "0");
  window.dispatchEvent(new Event(SOUND_EVENT));
}

// ---- yüklenen ses dosyası (IndexedDB; localStorage dosya için küçük) ----
type StoredSound = { name: string; blob: Blob };
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("tufan-telemetri", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("ayar");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbDo<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await idb();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction("ayar", mode).objectStore("ayar"));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}
const loadSound = () => idbDo<StoredSound | undefined>("readonly", (s) => s.get("alarm_sesi"));
const saveSound = (v: StoredSound) => idbDo<unknown>("readwrite", (s) => s.put(v, "alarm_sesi"));
const clearSound = () => idbDo<unknown>("readwrite", (s) => s.delete("alarm_sesi"));

// ---- varsayılan bip (dosya yüklenmemişse) ----
let audioCtx: AudioContext | null = null;
function ensureAudio() {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}
function beep(ctx: AudioContext, freq: number, start: number, dur: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.25, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}
function playBeep(crit: boolean) {
  const ctx = ensureAudio();
  const t = ctx.currentTime + 0.02;
  if (crit) { beep(ctx, 1046, t, 0.18); beep(ctx, 784, t + 0.25, 0.18); }
  else beep(ctx, 880, t, 0.2);
}

export function TempEmergency({ level, tempH, stale }: { level: TempLevel; tempH: number | null; stale: boolean }) {
  const [ack, setAck] = useState<TempLevel>("normal");
  // Sıcaklık onaylanan seviyenin altına inerse onayı da indir (React'in
  // "prop değişince state'i ayarla" kalıbı; render sırasında yapılır).
  if (RANK[level] < RANK[ack]) setAck(level);
  const open = RANK[level] > RANK[ack];
  const crit = level === "kritik";

  const soundOn = useSyncExternalStore(subscribeSound, soundSnapshot, soundServerSnapshot);
  const [menu, setMenu] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [menuMsg, setMenuMsg] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  // Kayıtlı ses dosyasını yükle.
  useEffect(() => {
    let cancelled = false;
    loadSound().then((v) => {
      if (cancelled || !v) return;
      setFileName(v.name);
      setFileUrl(URL.createObjectURL(v.blob));
    }).catch(() => { /* IndexedDB yoksa varsayılan bip */ });
    return () => { cancelled = true; };
  }, []);

  // Dosya değişince çalıcıyı hazırla, eskisini bırak.
  useEffect(() => {
    if (!fileUrl) { player.current = null; return; }
    const a = new Audio(fileUrl);
    a.preload = "auto";
    player.current = a;
    return () => { a.pause(); URL.revokeObjectURL(fileUrl); };
  }, [fileUrl]);

  // Pencere açıkken ve ses açıksa çal. Yüklenen dosya: bitince yeniden
  // başlar (kritikte hemen, uyarıda en geç 4 sn sonra). Dosya yoksa bip.
  useEffect(() => {
    if (!open || !soundOn) return;
    const play = () => {
      const a = player.current;
      if (a) {
        if (a.paused || a.ended) { a.currentTime = 0; void a.play().catch(() => {}); }
      } else playBeep(crit);
    };
    play();
    const id = setInterval(play, crit ? 1000 : 4000);
    return () => { clearInterval(id); player.current?.pause(); };
  }, [open, soundOn, crit, fileUrl]);

  // Tarayıcılar sesi ancak sayfaya bir tıklamadan sonra çalar: ilk
  // dokunuşta ses motorunu hazırla (tercih açıksa).
  useEffect(() => {
    if (!soundOn) return;
    const prime = () => { ensureAudio(); };
    window.addEventListener("pointerdown", prime, { once: true });
    window.addEventListener("keydown", prime, { once: true });
    return () => {
      window.removeEventListener("pointerdown", prime);
      window.removeEventListener("keydown", prime);
    };
  }, [soundOn]);

  // Menü: Escape ile kapanır.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  const toggleSound = () => {
    const next = !soundOn;
    if (next) ensureAudio(); // bu tıklama sesi "izinli" hale getirir
    setSoundPref(next);
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("audio/")) { setMenuMsg("Bu bir ses dosyası değil."); return; }
    if (f.size > MAX_FILE_MB * 1024 * 1024) { setMenuMsg(`Dosya en fazla ${MAX_FILE_MB} MB olmalı.`); return; }
    try {
      await saveSound({ name: f.name, blob: f });
      setFileName(f.name);
      setFileUrl(URL.createObjectURL(f));
      setMenuMsg("Kaydedildi.");
    } catch {
      setMenuMsg("Kaydedilemedi (tarayıcı izin vermedi).");
    }
  };

  const testSound = () => {
    const a = player.current;
    if (a) {
      if (!a.paused) { a.pause(); return; }
      a.currentTime = 0;
      void a.play().catch(() => setMenuMsg("Dosya çalınamadı (biçim desteklenmiyor olabilir)."));
    } else playBeep(true);
  };

  const resetSound = async () => {
    try { await clearSound(); } catch { /* yok say */ }
    setFileName(null);
    setFileUrl(null);
    setMenuMsg("Varsayılan bip'e dönüldü.");
  };

  return (
    <>
      {open && tempH != null && (
        <div className="emg-backdrop">
          <div className={`emg ${crit ? "crit" : "warn"}`} role="alertdialog" aria-modal="true"
            aria-labelledby="emg-title" aria-describedby="emg-desc">
            <div className="emg-icon" aria-hidden>⚠</div>
            <div id="emg-title" className="emg-title">{crit ? "ACİL DURUM" : "SICAKLIK UYARISI"}</div>
            <div className="emg-sub">{crit ? "Batarya kritik sıcaklıkta" : "Batarya sıcaklığı yüksek"}</div>
            <div className="emg-temp">{tempH}<span> °C</span></div>
            <p id="emg-desc">
              {crit
                ? <>{TEMP_CRIT_C} °C ve üzerinde AKS aracı korumaya alıp <b>kapatır</b>. Aracı hemen durdurun ve bataryayı soğumaya bırakın.</>
                : <>Uyarı eşiği {TEMP_WARN_C} °C. {TEMP_CRIT_C} °C&apos;de araç kendini kapatır; yükü azaltın, hızı düşürün.</>}
              {stale && <><br /><i>Son veri eski: araç kapanmış ya da bağlantı kopmuş olabilir.</i></>}
            </p>
            <button className="btn emg-btn" autoFocus onClick={() => setAck(level)}>Gördüm</button>
          </div>
        </div>
      )}

      {/* Gizli sesli alarm menüsü: sol alt köşe, görünmez kare. */}
      <button type="button" className="secret-sound" tabIndex={-1} aria-hidden
        onClick={() => { setMenuMsg(""); setMenu((m) => !m); }} />
      {menu && (
        <div className="sound-menu" role="dialog" aria-label="Sesli alarm ayarı">
          <div className="sound-menu-head">
            <b>Sesli alarm</b>
            <button type="button" className="sound-x" onClick={() => setMenu(false)} aria-label="Kapat">×</button>
          </div>
          <label className="sound-row">
            <input type="checkbox" checked={soundOn} onChange={toggleSound} />
            <span>{soundOn ? "Açık" : "Kapalı"} <span className="muted">(bu tarayıcıda)</span></span>
          </label>
          <div className="sound-row muted small">Ses: {fileName ?? "varsayılan bip"}</div>
          <div className="row-actions">
            <button type="button" className="btn small secondary" onClick={() => fileInput.current?.click()}>Dosya seç</button>
            <button type="button" className="btn small secondary" onClick={testSound}>Dinle</button>
            {fileName && <button type="button" className="btn small danger" onClick={resetSound}>Bip&apos;e dön</button>}
          </div>
          <input ref={fileInput} type="file" accept="audio/*" hidden
            onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          {menuMsg && <div className="muted small">{menuMsg}</div>}
        </div>
      )}
    </>
  );
}
