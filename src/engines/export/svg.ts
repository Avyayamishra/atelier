/**
 * ATELIER — EXPORT ENGINE · SVG (VECTOR)
 *
 * True vector files for the elements that support them — the charts.
 * Every chart is re-rendered through ECharts' server-side SVG string
 * renderer at the size it occupies on the board, colour-matched to the
 * paper (theme included), and handed to the downloads folder. Vector
 * output means the chart scales forever without a rasterised edge.
 *
 * Non-chart elements (cards, KPIs, tables) are raster or HTML territory —
 * this engine is honest about which elements it can carry.
 */

import type { ChartSpec } from "@/engines/viz/types";
import type { ChartConfig } from "@/engines/editor/types";
import { buildChartOption } from "@/engines/viz";
import type { ThemedPaper } from "@/engines/theme/resolve";
import { downloadBlob, safeExportName } from "./raster";

/**
 * Render one chart to an SVG string at the given natural size. Uses the
 * headless (SSR) SVG renderer — no DOM mount, no flicker, exact options.
 */
export async function chartSvgString(
  chart: ChartSpec,
  config: ChartConfig | undefined,
  opts: {
    width: number;
    height: number;
    paper: ThemedPaper;
  },
): Promise<string> {
  const echarts = await import("echarts");
  const option = buildChartOption(chart, "light", {
    surface: "paper",
    paperDark: opts.paper.dark,
    config,
    theme: opts.paper.theme ?? null,
  });

  const instance = echarts.init(null, null, {
    renderer: "svg",
    ssr: true,
    width: opts.width,
    height: opts.height,
  });
  try {
    instance.setOption(option);
    const svg = instance.renderToSVGString();
    return svg;
  } finally {
    instance.dispose();
  }
}

/** Download one chart as an SVG file. */
export async function exportChartSvg(
  chart: ChartSpec,
  config: ChartConfig | undefined,
  opts: {
    width: number;
    height: number;
    paper: ThemedPaper;
    fileName: string;
  },
): Promise<void> {
  const svg = await chartSvgString(chart, config, opts);
  downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `${safeExportName(opts.fileName)}.svg`);
}
