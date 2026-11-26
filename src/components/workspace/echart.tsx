"use client";

import { useEffect, useRef, useState } from "react";
import type { ECharts, EChartsOption } from "echarts";
import { cn } from "@/lib/utils";

/**
 * A quiet ECharts mount: the library is fetched only when a chart
 * actually appears, instances resize with their frame, and everything
 * is disposed without ceremony.
 *
 * PHASE 7 lets the chart speak back: `onEvents` registers element
 * handlers (click, and whatever follows) on the live instance — always
 * reading the latest props through a ref, so a re-render never needs to
 * re-register. This is the wire a reader's click travels on its way to
 * a cross-filter or a drill.
 */

export type EChartHandlers = {
  click?: (params: unknown) => void;
  [event: string]: ((params: unknown) => void) | undefined;
};

export function EChart({
  option,
  className,
  onEvents,
}: {
  option: EChartsOption;
  className?: string;
  onEvents?: EChartHandlers;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);
  const optionRef = useRef(option);
  optionRef.current = option;
  const eventsRef = useRef(onEvents);
  eventsRef.current = onEvents;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;

    void (async () => {
      const echarts = await import("echarts");
      const host = hostRef.current;
      if (disposed || !host) return;
      const chart = echarts.init(host);
      chartRef.current = chart;
      chart.setOption(optionRef.current);
      setReady(true);
      observer = new ResizeObserver(() => chart.resize());
      observer.observe(host);
    })();

    return () => {
      disposed = true;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, true);
  }, [option]);

  // Register once per mount, dispatching through the ref so the handlers
  // are always the freshest render's. The click channel is open whenever
  // the instance lives — a missing handler is simply a no-op.
  useEffect(() => {
    if (!ready) return;
    const chart = chartRef.current;
    if (!chart) return;
    const handler = (params: unknown) => {
      eventsRef.current?.click?.(params);
    };
    chart.on("click", handler);
    return () => {
      chart.off("click", handler);
    };
  }, [ready]);

  return <div ref={hostRef} className={cn("shrink-0", className)} aria-hidden="true" />;
}
