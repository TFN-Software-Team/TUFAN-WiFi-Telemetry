"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type uPlot from "uplot";
import type { MqttClient } from "mqtt";
import { parseTel, SYS_LABEL, TEMP_CRIT_C, TEMP_WARN_C, tempLevel, type EspStatus, type Tel } from "@/lib/tel";
import { TimeChart } from "./TimeChart";
import { TempEmergency } from "./TempEmergency";

// Canlı panel: tarayıcı EMQX'e WSS ile bağlanır (yalnız okuma yetkili
// kullanıcı), TEL satırlarını çözer. Açılışta son 15 dk'lık geçmiş
// sunucudan (/api/history, saniyede 1 örnek) yüklenir.

const STALE_MS = 3000;
const KEEP_SEC = 3600;
const RAW_KEEP = 40;
const WINDOWS = [
  { label: "1 dk", sec: 60 },
  { label: "5 dk", sec: 300 },
  { label: "15 dk", sec: 900 },
  { label: "1 sa", sec: 3600 },
];

type Conn = "baglaniyor" | "bagli" | "kopuk" | "hata";
type Point = { t: number; tel: Tel };
type Charts = { motion: uPlot.AlignedData; energy: uPlot.AlignedData; temp: uPlot.AlignedData; cells: uPlot.AlignedData };
type View = { rx: number; gaps: number; bad: number; rate: number; raw: string; sessionLines: number; charts: Charts };

const EMPTY: uPlot.AlignedData = [[], [], []];
const EMPTY_VIEW: View = {
  rx: 0, gaps: 0, bad: 0, rate: 0, raw: "", sessionLines: 0,
  charts: { motion: EMPTY, energy: EMPTY, temp: EMPTY, cells: EMPTY },
};

function buildCharts(points: Point[], winSec: number): Charts {
  const from = Date.now() - winSec * 1000;
  const pts = points.filter((p) => p.t >= from);
  const xs = pts.map((p) => p.t / 1000);
  const col = (f: (t: Tel) => number) => pts.map((p) => f(p.tel));
  return {
    motion: [xs, col((t) => t.speed), col((t) => t.current)],
    energy: [xs, col((t) => t.packV), col((t) => t.soc)],
    temp: [xs, col((t) => t.tempH), col((t) => t.tempL), xs.map(() => TEMP_WARN_C), xs.map(() => TEMP_CRIT_C)],
    cells: [xs, col((t) => t.cellVMax), col((t) => t.cellVMin)],
  };
}

const fmt = (v: number | undefined, d = 1) => (v == null || !Number.isFinite(v) ? "--" : v.toFixed(d));

function uptime(ms?: number): string {
  if (ms == null) return "--";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} sa ${m} dk` : `${m} dk ${s % 60} sn`;
}

export function Dashboard({ isAdmin }: { isAdmin: boolean }) {
  const [conn, setConn] = useState<Conn>("baglaniyor");
  const [connErr, setConnErr] = useState<string>("");
  const [esp, setEsp] = useState<EspStatus | null>(null);
  const [last, setLast] = useState<Point | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [win, setWin] = useState(300);
  const [version, setVersion] = useState(0);
  const [view, setView] = useState<View>(EMPTY_VIEW);
  const [histInfo, setHistInfo] = useState<string>("yükleniyor…");

  const points = useRef<Point[]>([]);
  const raw = useRef<string[]>([]);
  const session = useRef<string[]>([]);
  const stats = useRef({ rx: 0, gaps: 0, bad: 0, lastSeq: null as number | null, rxTimes: [] as number[] });
  const dirty = useRef(false);
  const winRef = useRef(win);

  const pushPoint = useCallback((t: number, tel: Tel) => {
    const arr = points.current;
    // Geçmişle canlı karışabilir: sıralı tut (çoğunlukla sona eklenir).
    if (arr.length && arr[arr.length - 1].t > t) {
      let i = arr.length - 1;
      while (i > 0 && arr[i - 1].t > t) i--;
      arr.splice(i, 0, { t, tel });
    } else {
      arr.push({ t, tel });
    }
    const cut = Date.now() - KEEP_SEC * 1000;
    let drop = 0;
    while (drop < arr.length && arr[drop].t < cut) drop++;
    if (drop) arr.splice(0, drop);
    dirty.current = true;
  }, []);

  // ---- Geçmiş (son 15 dk) ----
  useEffect(() => {
    let cancelled = false;
    fetch("/api/history?minutes=15", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((rows: { t: number; line: string }[]) => {
        if (cancelled) return;
        let n = 0;
        for (const r of rows) {
          const tel = parseTel(r.line);
          if (tel) { pushPoint(r.t, tel); n++; }
        }
        setHistInfo(n ? `${n} kayıt yüklendi` : "bulutta kayıt yok");
        dirty.current = true;
      })
      .catch(() => !cancelled && setHistInfo("geçmiş alınamadı"));
    return () => { cancelled = true; };
  }, [pushPoint]);

  // ---- Canlı yayın (MQTT over WSS) ----
  useEffect(() => {
    let client: MqttClient | null = null;
    let stopped = false;
    (async () => {
      try {
        const cfgRes = await fetch("/api/mqtt-config", { cache: "no-store" });
        const cfg = await cfgRes.json();
        if (!cfgRes.ok) throw new Error(cfg.error || `HTTP ${cfgRes.status}`);
        const mqtt = (await import("mqtt")).default;
        if (stopped) return;
        client = mqtt.connect(cfg.url, {
          username: cfg.username,
          password: cfg.password,
          clientId: `tufan-web-${Math.random().toString(16).slice(2, 10)}`,
          clean: true,
          reconnectPeriod: 3000,
          connectTimeout: 10000,
          keepalive: 30,
        });
        const telTopic = `${cfg.topicBase}/tel`;
        const statusTopic = `${cfg.topicBase}/status`;
        client.on("connect", () => {
          setConn("bagli");
          setConnErr("");
          client!.subscribe([telTopic, statusTopic], { qos: 0 });
        });
        client.on("reconnect", () => setConn("baglaniyor"));
        client.on("offline", () => setConn("kopuk"));
        client.on("close", () => setConn((c) => (c === "hata" ? c : "kopuk")));
        client.on("error", (e) => { setConn("hata"); setConnErr(e.message); });
        client.on("message", (topic, payload) => {
          const text = payload.toString();
          if (topic === statusTopic) {
            try { setEsp(JSON.parse(text)); } catch { /* yok say */ }
            return;
          }
          const t = Date.now();
          const st = stats.current;
          for (const line of text.split(/\r?\n/)) {
            if (!line.trim()) continue;
            const tel = parseTel(line);
            raw.current.push(line.trim());
            if (raw.current.length > RAW_KEEP) raw.current.shift();
            if (!tel) { st.bad++; continue; }
            session.current.push(`${new Date(t).toISOString()};${line.trim()}`);
            st.rx++;
            st.rxTimes.push(t);
            if (st.lastSeq != null && tel.seq > st.lastSeq + 1) st.gaps += tel.seq - st.lastSeq - 1;
            st.lastSeq = tel.seq;
            pushPoint(t, tel);
            setLast({ t, tel });
          }
        });
      } catch (e) {
        setConn("hata");
        setConnErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { stopped = true; client?.end(true); };
  }, [pushPoint]);

  // ---- Ekranı yarım saniyede bir tazele ----
  const refresh = useCallback((force: boolean) => {
    setNow(Date.now());
    const st = stats.current;
    const cut = Date.now() - 5000;
    while (st.rxTimes.length && st.rxTimes[0] < cut) st.rxTimes.shift();
    const changed = dirty.current || force;
    dirty.current = false;
    setView((v) => ({
      rx: st.rx, gaps: st.gaps, bad: st.bad, rate: st.rxTimes.length / 5,
      raw: raw.current.slice().reverse().join("\n"),
      sessionLines: session.current.length,
      charts: changed ? buildCharts(points.current, winRef.current) : v.charts,
    }));
    if (changed) setVersion((n) => n + 1);
  }, []);

  useEffect(() => {
    const id = setInterval(() => refresh(false), 500);
    return () => clearInterval(id);
  }, [refresh]);

  const chooseWindow = (sec: number) => {
    winRef.current = sec;
    setWin(sec);
    refresh(true);
  };

  const chartData = view.charts;

  const tel = last?.tel;
  const ageMs = last ? Math.max(0, now - last.t) : null;
  const stale = ageMs == null || ageMs > STALE_MS;
  const rate = view.rate;
  // BMS verisi geçersizse sıcaklık anlamsızdır; uyarı verme.
  const level = tel && tel.bmsValid ? tempLevel(tel.tempH) : "normal";

  // Sekme başlığında da uyar (başka sekmedeyken fark edilsin).
  useEffect(() => {
    const base = "TUFAN Telemetri";
    document.title = level === "kritik" ? `⚠ KRİTİK SICAKLIK · ${base}`
      : level === "uyari" ? `⚠ Sıcaklık uyarısı · ${base}` : base;
    return () => { document.title = base; };
  }, [level]);

  const downloadSession = () => {
    const blob = new Blob(["tarayici_zaman;tel_satiri\r\n" + session.current.join("\r\n") + "\r\n"],
      { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tufan_web_oturum_${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "_")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const connBadge = {
    bagli: <span className="badge ok"><span className="dot" />Canlı bağlantı açık</span>,
    baglaniyor: <span className="badge warn"><span className="dot" />Bağlanıyor…</span>,
    kopuk: <span className="badge bad"><span className="dot" />Bağlantı koptu, yeniden deneniyor</span>,
    hata: <span className="badge bad" title={connErr}><span className="dot" />Bağlantı hatası</span>,
  }[conn];

  return (
    <main className="page">
      <TempEmergency level={level} tempH={tel ? tel.tempH : null} stale={stale} isAdmin={isAdmin} />
      {/* ---- durum satırı ---- */}
      <section className="status-row">
        {connBadge}
        {conn === "bagli" && (stale
          ? <span className="badge warn">Veri bekleniyor{ageMs != null ? ` · son veri ${Math.round(ageMs / 1000)} sn önce` : ""}</span>
          : <span className="badge ok">Veri akıyor · {rate.toFixed(1)} satır/sn</span>)}
        {esp?.sim && <span className="badge sim">SAHTE VERİ · S3 simülatörü</span>}
        {esp && esp.sim === false && <span className="badge info">Gerçek AKS verisi</span>}
        {esp?.rssi != null && <span className="badge">Wi-Fi sinyali {esp.rssi} dBm</span>}
        <span className="spacer" />
        <span className="muted small">Geçmiş: {histInfo}</span>
      </section>
      {conn === "hata" && connErr && <div className="msg error">Canlı yayına bağlanılamadı: {connErr}</div>}

      {/* ---- batarya sıcaklık uyarısı (eşikler AKS ile aynı) ---- */}
      {tel && level === "kritik" && (
        <div className="alert crit" role="alert">
          <b>BATARYA KRİTİK SICAKLIKTA: {tel.tempH} °C</b>
          <span>
            {TEMP_CRIT_C} °C ve üzerinde AKS aracı korumaya alıp kapatır. Aracı hemen durdurun ve soğumaya bırakın.
            {stale && " (Son veri eski: araç kapanmış olabilir.)"}
          </span>
        </div>
      )}
      {tel && level === "uyari" && (
        <div className="alert warn" role="status">
          <b>Batarya sıcaklığı yüksek: {tel.tempH} °C</b>
          <span>
            Uyarı eşiği {TEMP_WARN_C} °C. {TEMP_CRIT_C} °C&apos;de araç kendini kapatır; yükü azaltın.
          </span>
        </div>
      )}

      {/* ---- göstergeler ---- */}
      <section className="kpis">
        <div className={`kpi ${stale ? "stale" : ""}`} style={{ ["--kpi" as string]: "var(--accent)" }}>
          <div className="k">Hız</div>
          <div className="v">{fmt(tel?.speed)}<span className="u">km/h</span></div>
          <div className="s">Motor {tel ? tel.rpm : "--"} rpm</div>
        </div>
        <div className={`kpi ${stale ? "stale" : ""}`} style={{ ["--kpi" as string]: "var(--warn)" }}>
          <div className="k">Akım</div>
          <div className="v">{fmt(tel?.current, 2)}<span className="u">A</span></div>
          <div className="s">{tel ? (tel.current < 0 ? "deşarj" : tel.current > 0 ? "şarj" : "akım yok") : "--"}</div>
        </div>
        <div className={`kpi ${stale ? "stale" : ""}`} style={{ ["--kpi" as string]: "var(--ok)" }}>
          <div className="k">Batarya (SoC)</div>
          <div className="v">{fmt(tel?.soc)}<span className="u">%</span></div>
          <div className="socbar"><i style={{ width: `${Math.max(0, Math.min(100, tel?.soc ?? 0))}%` }} /></div>
        </div>
        <div className={`kpi ${stale ? "stale" : ""}`} style={{ ["--kpi" as string]: "var(--violet)" }}>
          <div className="k">Paket gerilimi</div>
          <div className="v">{fmt(tel?.packV)}<span className="u">V</span></div>
          <div className="s">Motor gerilimi {fmt(tel?.motorV)} V</div>
        </div>
        <div className={`kpi ${stale ? "stale" : ""} ${level === "kritik" ? "crit" : level === "uyari" ? "warn" : ""}`}
          style={{ ["--kpi" as string]: "var(--bad)" }}>
          <div className="k">Batarya sıcaklığı {level === "kritik" ? "· KRİTİK" : level === "uyari" ? "· UYARI" : ""}</div>
          <div className="v">{tel ? tel.tempH : "--"}<span className="u">°C</span></div>
          <div className="s">en düşük {tel ? tel.tempL : "--"} °C · uyarı {TEMP_WARN_C}, kapanma {TEMP_CRIT_C} °C</div>
        </div>
        <div className={`kpi ${stale ? "stale" : ""}`} style={{ ["--kpi" as string]: "#5fd3e6" }}>
          <div className="k">Hücre gerilimi</div>
          <div className="v">{fmt(tel?.cellVMax, 3)}<span className="u">V</span></div>
          <div className="s">
            en düşük {fmt(tel?.cellVMin, 3)} V · fark {tel ? Math.round((tel.cellVMax - tel.cellVMin) * 1000) : "--"} mV
          </div>
        </div>
        <div className={`kpi ${stale ? "stale" : ""}`} style={{ ["--kpi" as string]: "#8b9ab0" }}>
          <div className="k">Çalışma modu</div>
          <div className="v" style={{ fontSize: 24 }}>{tel ? (SYS_LABEL[tel.sysState] ?? `kod ${tel.sysState}`) : "--"}</div>
          <div className="s">
            {tel ? (
              <>
                BMS {tel.bmsValid ? "✓" : "✗"} · Motor {tel.motorValid ? "✓" : "✗"}
                {tel.motorTimeout && " · motor zaman aşımı"}
                {tel.motorErr !== 0 && ` · motor hata 0x${tel.motorErr.toString(16)}`}
              </>
            ) : "--"}
          </div>
        </div>
      </section>

      {/* ---- grafikler ---- */}
      <section className="panel">
        <h2>
          Grafikler
          <span className="grow" />
          <span className="seg" role="group" aria-label="Zaman aralığı">
            {WINDOWS.map((w) => (
              <button key={w.sec} className={win === w.sec ? "on" : ""} onClick={() => chooseWindow(w.sec)}>{w.label}</button>
            ))}
          </span>
        </h2>
        <div className="charts">
          <div>
            <div className="muted small">Hız ve akım</div>
            <TimeChart data={chartData.motion} version={version} windowSec={win}
              series={[
                { label: "Hız", color: "#4da3ff", scale: "spd", unit: "km/h" },
                { label: "Akım", color: "#f5b942", scale: "cur", unit: "A", decimals: 2 },
              ]}
              axes={[{ scale: "spd", unit: "km/h" }, { scale: "cur", side: "right", unit: "A" }]} />
          </div>
          <div>
            <div className="muted small">Paket gerilimi ve SoC</div>
            <TimeChart data={chartData.energy} version={version} windowSec={win}
              series={[
                { label: "Paket", color: "#b68cff", scale: "v", unit: "V" },
                { label: "SoC", color: "#3ccf8e", scale: "soc", unit: "%" },
              ]}
              axes={[{ scale: "v", unit: "V" }, { scale: "soc", side: "right", unit: "%" }]} />
          </div>
          <div>
            <div className="muted small">Batarya sıcaklığı</div>
            <TimeChart data={chartData.temp} version={version} windowSec={win}
              series={[
                { label: "En yüksek", color: "#ff6b6b", unit: "°C", decimals: 0 },
                { label: "En düşük", color: "#ffa98f", unit: "°C", decimals: 0 },
                { label: "Uyarı", color: "rgba(245,185,66,0.7)", unit: "°C", decimals: 0, dash: [6, 6] },
                { label: "Kapanma", color: "rgba(255,80,80,0.8)", unit: "°C", decimals: 0, dash: [6, 6] },
              ]}
              axes={[{ scale: "y", unit: "°C" }]} />
          </div>
          <div>
            <div className="muted small">Hücre gerilimi</div>
            <TimeChart data={chartData.cells} version={version} windowSec={win}
              series={[
                { label: "En yüksek", color: "#5fd3e6", unit: "V", decimals: 4 },
                { label: "En düşük", color: "#2f8fa3", unit: "V", decimals: 4 },
              ]}
              axes={[{ scale: "y", unit: "V" }]} />
          </div>
        </div>
      </section>

      <div className="grid2">
        {/* ---- bağlantı ayrıntıları ---- */}
        <section className="panel">
          <h2>Bağlantı ve kayıt</h2>
          <div className="stats">
            <div className="stat"><div className="k">Son veri</div><div className="v">{ageMs == null ? "--" : `${(ageMs / 1000).toFixed(1)} sn önce`}</div></div>
            <div className="stat"><div className="k">Bu oturumda alınan</div><div className="v">{view.rx}</div></div>
            <div className="stat"><div className="k">Kayıp satır (seq boşluğu)</div><div className="v">{view.gaps}</div></div>
            <div className="stat"><div className="k">Hatalı satır</div><div className="v">{view.bad}</div></div>
            <div className="stat"><div className="k">Son seq</div><div className="v">{tel?.seq ?? "--"}</div></div>
            <div className="stat"><div className="k">Kart çalışma süresi</div><div className="v">{uptime(esp?.uptimeMs)}</div></div>
            <div className="stat"><div className="k">Buluta geri gönderilen</div><div className="v">{esp?.mqttResent ?? "--"}</div></div>
            <div className="stat"><div className="k">Yazılım</div><div className="v mono">{esp?.fw ?? "--"}</div></div>
          </div>
          <div className="row-actions" style={{ marginTop: 16 }}>
            <a className="btn" href="/api/history?minutes=60&format=csv">Son 1 saati CSV indir</a>
            <button className="btn secondary" onClick={downloadSession} disabled={!view.sessionLines}>
              Bu oturumu CSV indir
            </button>
          </div>
          <p className="muted small" style={{ marginBottom: 0 }}>
            Son 1 saat bulutta saniyede 1 örnekle saklanır; tam kayıt (saniyede 5 satır) bilgisayardaki logger&apos;dadır.
            CSV ayracı noktalı virgüldür.
          </p>
        </section>

        {/* ---- ham satırlar ---- */}
        <section className="panel">
          <h2>Ham TEL satırları <span className="muted" style={{ textTransform: "none", letterSpacing: 0 }}>(son {RAW_KEEP}, değiştirilmeden)</span></h2>
          <pre className="raw">{view.raw || "Henüz satır gelmedi."}</pre>
        </section>
      </div>
    </main>
  );
}
