"use client";

import { useEffect, useRef } from "react";
import uPlot from "uplot";

export type SeriesDef = { label: string; color: string; scale?: string; unit?: string; decimals?: number; dash?: number[] };
export type AxisDef = { scale: string; side?: "left" | "right"; unit?: string };

/** Zaman serisi grafiği (uPlot). `data[0]` = unix saniye, sonraki diziler seriler.
 *  `version` değişince veriyi yeniden çizer; `windowSec` görünen son süreyi seçer. */
export function TimeChart({
  series, axes, data, version, windowSec, height = 220,
}: {
  series: SeriesDef[];
  axes: AxisDef[];
  data: uPlot.AlignedData;
  version: number;
  windowSec: number;
  height?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);

  // Grafik bir kez kurulur (seri tanımı değişmez).
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const grid = { stroke: "rgba(139,154,176,0.12)", width: 1 };
    const axisBase = { stroke: "#8b9ab0", grid, ticks: { stroke: "rgba(139,154,176,0.25)", width: 1 } };
    const opts: uPlot.Options = {
      width: box.clientWidth || 600,
      height,
      cursor: { drag: { x: false, y: false } },
      legend: { live: true },
      scales: { x: { time: true } },
      series: [
        {
          label: "Zaman",
          value: (_u, v) => (v == null ? "--" : new Date(v * 1000).toLocaleTimeString("tr-TR")),
        },
        ...series.map((s) => ({
          label: s.label,
          stroke: s.color,
          width: s.dash ? 1.5 : 2,
          dash: s.dash,
          scale: s.scale ?? "y",
          spanGaps: false,
          points: { show: false },
          value: (_u: uPlot, v: number | null) =>
            v == null ? "--" : `${v.toFixed(s.decimals ?? 1)}${s.unit ? " " + s.unit : ""}`,
        })),
      ],
      axes: [
        { ...axisBase, values: (_u, ticks) => ticks.map((t) => new Date(t * 1000).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })) },
        ...axes.map((a) => ({
          ...axisBase,
          scale: a.scale,
          side: a.side === "right" ? 1 : 3,
          grid: a.side === "right" ? { show: false } : grid,
          size: 68,
          values: (_u: uPlot, ticks: number[]) => {
            // Adım küçükse daha çok basamak göster (3.29 / 3.29 / 3.29 olmasın).
            const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
            const d = Math.min(4, Math.max(0, -Math.floor(Math.log10(step || 1))));
            return ticks.map((t) => `${t.toFixed(d)}${a.unit ? " " + a.unit : ""}`);
          },
        })),
      ],
    };
    const plot = new uPlot(opts, [[], ...series.map(() => [])] as unknown as uPlot.AlignedData, box);
    plotRef.current = plot;
    const ro = new ResizeObserver(() => plot.setSize({ width: box.clientWidth, height }));
    ro.observe(box);
    return () => {
      ro.disconnect();
      plot.destroy();
      plotRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    plot.setData(data, true);
    const now = Date.now() / 1000;
    plot.setScale("x", { min: now - windowSec, max: now });
  }, [data, version, windowSec]);

  return <div ref={boxRef} className="chart-box" />;
}
