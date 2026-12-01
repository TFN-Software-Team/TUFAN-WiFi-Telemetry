"use client";

// Ekranın ortasında çıkan batarya sıcaklık uyarısı + sesli alarm.
//
// - 40 °C (uyarı) ve 55 °C (kritik) eşiklerinde pencere açılır.
// - "Gördüm" ile kapanır. Seviye yükselirse (uyarı → kritik) ya da sıcaklık
//   düşüp yeniden yükselirse pencere tekrar açılır.
// - Sesli alarm HERKESTE VARSAYILAN AÇIK. Çalan ses, admin'in yüklediği
//   dosyadır (sunucuda, /api/alarm-sesi); yoksa varsayılan bip.
// - Sol alt köşedeki görünmez kare (yerini bilen) küçük bir menü açar:
//   herkes kendi tarayıcısında sesi kapatıp açabilir ve dinleyebilir;
//   yalnız admin ses dosyasını yükler / kaldırır.
// - Tarayıcılar, sayfaya bir kez tıklanmadan ses çaldırmaz; o zamana kadar
//   üstte "bir kez tıklayın" notu görünür.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { TEMP_CRIT_C, TEMP_WARN_C, type TempLevel } from "@/lib/tel";

const RANK: Record<TempLevel, number> = { normal: 0, uyari: 1, kritik: 2 };
const MAX_FILE_MB = 4;

// ---- bu tarayıcıda ses kapatıldı mı? (varsayılan: açık) ----
const MUTE_KEY = "tufan_ses_kapali";
const MUTE_EVENT = "tufan-ses-kapali";
function subscribeMute(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(MUTE_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(MUTE_EVENT, cb);
  };
}
const soundOnSnapshot = () => window.localStorage.getItem(MUTE_KEY) !== "1";
const soundOnServer = () => true;
function setSoundOn(on: boolean) {
  window.localStorage.setItem(MUTE_KEY, on ? "0" : "1");
  window.dispatchEvent(new Event(MUTE_EVENT));
}

// ---- sayfaya tıklandı mı? (tarayıcı ses izni) ----
function subscribeActivation(cb: () => void) {
  const opts = { capture: true } as const;
  window.addEventListener("pointerdown", cb, opts);
  window.addEventListener("keydown", cb, opts);
  return () => {
    window.removeEventListener("pointerdown", cb, opts);
    window.removeEventListener("keydown", cb, opts);
  };
}
let activatedFallback = false;
const activationSnapshot = () => {
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  return ua ? ua.hasBeenActive : activatedFallback;
};
if (typeof window !== "undefined") {
  const mark = () => { activatedFallback = true; };
  window.addEventListener("pointerdown", mark, { capture: true, once: true });
  window.addEventListener("keydown", mark, { capture: true, once: true });
}

// ---- varsayılan bip ----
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

type SoundInfo = { name: string; updatedAt: number } | null;

export function TempEmergency({ level, tempH, stale, isAdmin }: {
  level: TempLevel; tempH: number | null; stale: boolean; isAdmin: boolean;
}) {
  const [ack, setAck] = useState<TempLevel>("normal");
  // Sıcaklık onaylanan seviyenin altına inerse onayı da indir (React'in
  // "prop değişince state'i ayarla" kalıbı; render sırasında yapılır).
  if (RANK[level] < RANK[ack]) setAck(level);
  const open = RANK[level] > RANK[ack];
  const crit = level === "kritik";

  const soundOn = useSyncExternalStore(subscribeMute, soundOnSnapshot, soundOnServer);
  const activated = useSyncExternalStore(subscribeActivation, activationSnapshot, () => false);
  const [menu, setMenu] = useState(false);
  const [menuMsg, setMenuMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<SoundInfo>(null);
  const [reload, setReload] = useState(0);
  const player = useRef<HTMLAudioElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const fileUrl = info ? `/api/alarm-sesi?v=${info.updatedAt}` : null;

  // Sunucudaki alarm sesinin bilgisi.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/alarm-sesi?bilgi=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((v: SoundInfo) => { if (!cancelled) setInfo(v); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [reload]);

  // Dosya değişince çalıcıyı hazırla.
  useEffect(() => {
    if (!fileUrl) { player.current = null; return; }
    const a = new Audio(fileUrl);
    a.preload = "auto";
    player.current = a;
    return () => { a.pause(); };
  }, [fileUrl]);

  // Pencere açıkken ve ses açıksa çal. Dosya bitince yeniden başlar
  // (kritikte hemen, uyarıda en geç 4 sn sonra). Dosya yoksa bip.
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

  // İlk tıklamada bip motorunu da hazırla (bazı tarayıcılar ayrıca ister).
  useEffect(() => {
    if (!soundOn || activated) return;
    const prime = () => { ensureAudio(); };
    window.addEventListener("pointerdown", prime, { once: true });
    window.addEventListener("keydown", prime, { once: true });
    return () => {
      window.removeEventListener("pointerdown", prime);
      window.removeEventListener("keydown", prime);
    };
  }, [soundOn, activated]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  const toggleSound = () => {
    const next = !soundOn;
    if (next) ensureAudio();
    setSoundOn(next);
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("audio/")) { setMenuMsg("Bu bir ses dosyası değil."); return; }
    if (f.size > MAX_FILE_MB * 1024 * 1024) { setMenuMsg(`Dosya en fazla ${MAX_FILE_MB} MB olmalı.`); return; }
    setBusy(true);
    setMenuMsg("Yükleniyor…");
    try {
      const body = new FormData();
      body.append("dosya", f);
      const r = await fetch("/api/alarm-sesi", { method: "POST", body });
      if (!r.ok) {
        const j = await r.json().catch(() => null);
        setMenuMsg(j?.error ?? `Yüklenemedi (${r.status}).`);
      } else {
        setMenuMsg("Kaydedildi. Herkes bu sesi duyacak.");
        setReload((n) => n + 1);
      }
    } catch {
      setMenuMsg("Yüklenemedi (bağlantı).");
    } finally {
      setBusy(false);
    }
  };

  const resetSound = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/alarm-sesi", { method: "DELETE" });
      setMenuMsg(r.ok ? "Varsayılan bip'e dönüldü (herkeste)." : `Silinemedi (${r.status}).`);
      if (r.ok) setReload((n) => n + 1);
    } finally {
      setBusy(false);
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

  return (
    <>
      {soundOn && !activated && (
        <button type="button" className="sound-hint" onClick={() => ensureAudio()}>
          🔊 Sesli sıcaklık uyarısının çalabilmesi için sayfaya bir kez tıklayın
        </button>
      )}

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
          <div className="sound-row muted small">Ses: {info?.name ?? "varsayılan bip"}</div>
          <div className="row-actions">
            <button type="button" className="btn small secondary" onClick={testSound}>Dinle</button>
            {isAdmin && (
              <>
                <button type="button" className="btn small secondary" disabled={busy}
                  onClick={() => fileInput.current?.click()}>Dosya yükle</button>
                {info && <button type="button" className="btn small danger" disabled={busy} onClick={resetSound}>Bip&apos;e dön</button>}
              </>
            )}
          </div>
          {isAdmin
            ? <div className="muted small">Yüklenen ses herkeste çalar (en fazla {MAX_FILE_MB} MB).</div>
            : <div className="muted small">Sesi yalnız admin değiştirebilir.</div>}
          {isAdmin && (
            <input ref={fileInput} type="file" accept="audio/*" hidden
              onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          )}
          {menuMsg && <div className="muted small">{menuMsg}</div>}
        </div>
      )}
    </>
  );
}
