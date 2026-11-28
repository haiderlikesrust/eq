"use client";

import { CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { Segmented } from "@/components/ui";
import { useCandles } from "@/lib/api";
import { tiny, usd } from "@/lib/format";

const TFS = [
  { value: "60", label: "1m" },
  { value: "300", label: "5m" },
  { value: "900", label: "15m" },
  { value: "3600", label: "1h" },
] as const;

/** Candles in USD, as market cap (default) or price. */
export function PriceChart({ mint, supply }: { mint: string; supply: number }) {
  const [tf, setTf] = useState<(typeof TFS)[number]["value"]>("300");
  const [mode, setMode] = useState<"mcap" | "price">("mcap");
  const { data } = useCandles(mint, Number(tf));
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volume = useRef<ISeriesApi<"Histogram"> | null>(null);
  const fitted = useRef("");

  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, {
      autoSize: true,
      // the page scrolls with the wheel; the chart pans by dragging and zooms by pinching or on its axes
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#63636b", fontFamily: "var(--font-geist-mono), monospace", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "rgba(255,255,255,0.03)" }, horzLines: { color: "rgba(255,255,255,0.03)" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.22 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(255,255,255,0.18)", labelBackgroundColor: "#1c1c22" },
        horzLine: { color: "rgba(255,255,255,0.18)", labelBackgroundColor: "#1c1c22" },
      },
    });
    candles.current = c.addSeries(CandlestickSeries, {
      upColor: "#3ddc97",
      downColor: "#ff5c7a",
      wickUpColor: "#3ddc97",
      wickDownColor: "#ff5c7a",
      borderVisible: false,
      priceLineColor: "rgba(255,255,255,0.25)",
      priceFormat: { type: "custom", minMove: 1e-12, formatter: (p: number) => (p >= 1 ? usd(p) : `$${tiny(p, 4)}`) },
    });
    volume.current = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    if (!data || !candles.current || !volume.current) return;
    const k = mode === "mcap" ? supply : 1;
    candles.current.setData(data.map((d) => ({ time: d.time as UTCTimestamp, open: d.open * k, high: d.high * k, low: d.low * k, close: d.close * k })));
    volume.current.setData(data.map((d) => ({ time: d.time as UTCTimestamp, value: d.volume, color: d.close >= d.open ? "rgba(61,220,151,0.22)" : "rgba(255,92,122,0.22)" })));
    const key = `${mint}:${tf}:${mode}`;
    if (fitted.current !== key && data.length) {
      fitted.current = key;
      const n = data.length;
      chart.current?.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 120), to: n + 4 });
    }
  }, [data, mode, supply, mint, tf]);

  return (
    <div className="surface p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2 mb-2">
        <Segmented size="sm" value={mode} onChange={setMode} options={[{ value: "mcap", label: "Market cap" }, { value: "price", label: "Price" }]} />
        <Segmented size="sm" value={tf} onChange={setTf} options={TFS.map((t) => ({ value: t.value, label: t.label }))} />
      </div>
      <div ref={el} className="h-[340px] sm:h-[400px] w-full" />
    </div>
  );
}
