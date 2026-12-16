/*
 * limn-view mobile benchmark harness.
 *
 * Runs in Ego's embedded Node runtime:
 *   ego-browser nodejs < benchmarks/mobile.mjs
 *
 * Optional JSON config at /tmp/limn-view-benchmark-config.json:
 *   {
 *     "targets": [{ "name": "after", "ref": "...", "bigUrl": "...", "smallUrl": "..." }],
 *     "outputPath": "/tmp/limn-view-benchmark-result.json",
 *     "settleMs": 900,
 *     "scrollMs": 2200,
 *     "scrollRangePx": 25000
 *   }
 *
 * Without a config it measures the local production URL on :4173. The wrapper
 * benchmarks/run-mobile-compare.sh builds both refs and writes the config.
 */
const fs = await import("node:fs/promises");

const CONFIG_PATH = "/tmp/limn-view-benchmark-config.json";
const DEFAULT_CONFIG = {
  targets: [
    {
      name: "current",
      ref: null,
      bigUrl: "http://127.0.0.1:4173/?repo=limn-view&path=public%2Fapp.js&q=openFile",
      smallUrl: "http://127.0.0.1:4173/?repo=limn-view&path=src%2Fexec.ts&q=execFile",
    },
  ],
  outputPath: "/tmp/limn-view-benchmark-result.json",
  settleMs: 900,
  scrollMs: 2200,
  scrollRangePx: 25000,
};

let config = DEFAULT_CONFIG;
try {
  const raw = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
  config = { ...DEFAULT_CONFIG, ...raw };
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (!Array.isArray(config.targets) || config.targets.length === 0) {
  throw new Error("benchmark config needs at least one target");
}

const VIEWPORT = { width: 390, height: 844, deviceScaleFactor: 3, mobile: true };
const OBSERVER_SCRIPT = `
window.__perf = { longTasks: [], lcp: [], cls: 0 };
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) window.__perf.longTasks.push({ start: +e.startTime.toFixed(1), dur: +e.duration.toFixed(1) });
}).observe({ type: "longtask", buffered: true });
new PerformanceObserver((list) => {
  const es = list.getEntries();
  if (es.length) {
    const e = es[es.length - 1];
    window.__perf.lcp = { start: +e.startTime.toFixed(1), size: e.size, tag: e.element && e.element.tagName };
  }
}).observe({ type: "largest-contentful-paint", buffered: true });
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value;
}).observe({ type: "layout-shift", buffered: true });
`;

const task = await taskSpace(`limn-view benchmark ${Date.now()}`);
const page = (await task.pages())[0] ?? (await task.newPage());

function parseMetrics(res) {
  const arr = res && (res.metrics || (res.result && res.result.metrics) || []);
  const out = {};
  for (const item of arr) out[item.name] = item.value;
  return out;
}

const METRIC_KEYS = [
  "TaskDuration",
  "ScriptDuration",
  "LayoutDuration",
  "RecalcStyleDuration",
  "LayoutCount",
  "RecalcStyleCount",
];

function diffMetrics(before, after) {
  const out = {};
  for (const key of METRIC_KEYS) {
    if (!(key in after)) continue;
    let value = after[key] - (before[key] || 0);
    if (value < 0) value = after[key];
    out[key] = key.endsWith("Duration") ? +(value * 1000).toFixed(1) : Math.round(value);
  }
  return out;
}

function frameStats(frames, extra = {}) {
  const sorted = frames.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    ...extra,
    frames: sorted.length,
    fps: sorted.length ? +(1000 / (sum / sorted.length)).toFixed(1) : 0,
    avgMs: sorted.length ? +(sum / sorted.length).toFixed(1) : 0,
    p50Ms: sorted.length ? +sorted[Math.floor(sorted.length * 0.5)].toFixed(1) : 0,
    p95Ms: sorted.length ? +sorted[Math.floor(sorted.length * 0.95)].toFixed(1) : 0,
    maxMs: sorted.length ? +sorted[sorted.length - 1].toFixed(1) : 0,
    over33ms: sorted.filter((x) => x > 33.4).length,
    over50ms: sorted.filter((x) => x > 50).length,
  };
}

function scrollBench(rangePx, durationMs) {
  return page.evaluate(
    async ({ rangePx, durationMs }) => {
      const sc = document.querySelector("#code-scroll");
      sc.scrollTop = 0;
      const max = Math.min(sc.scrollHeight - sc.clientHeight, rangePx);
      const frames = [];
      let last = performance.now();
      const start = last;
      await new Promise((resolve) => {
        function step(now) {
          if (frames.length > 0 || now - last > 1) frames.push(now - last);
          last = now;
          const t = Math.min(1, (now - start) / durationMs);
          const p = t < 0.5 ? t * 2 : (1 - t) * 2;
          sc.scrollTop = Math.round(max * p);
          if (now - start < durationMs) requestAnimationFrame(step);
          else resolve();
        }
        requestAnimationFrame(step);
      });
      return {
        frames,
        scrollHeight: sc.scrollHeight,
        clientHeight: sc.clientHeight,
        rowsInDom: document.querySelectorAll(".code-row").length,
        elements: document.querySelectorAll("*").length,
      };
    },
    { rangePx, durationMs },
  );
}

async function ensureBenchmarkFocus() {
  await page.cdp("Page.bringToFront");
  await page.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.evaluate(() => window.focus());
  await page.waitForFunction(() => !document.hidden && document.hasFocus(), undefined, { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(80);
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const intervals = [];
        let last = performance.now();
        const start = last;
        let settled = false;
        function finish(timedOut) {
          if (settled) return;
          settled = true;
          const usable = intervals.slice(1);
          const avg = usable.length ? usable.reduce((a, b) => a + b, 0) / usable.length : 999;
          resolve({
            timedOut: !!timedOut,
            hidden: document.hidden,
            visibility: document.visibilityState,
            focus: document.hasFocus(),
            warmupFrames: intervals.length,
            warmupAvgMs: +avg.toFixed(1),
          });
        }
        function step(now) {
          intervals.push(now - last);
          last = now;
          if (intervals.length < 9 && now - start < 1600) requestAnimationFrame(step);
          else finish(false);
        }
        requestAnimationFrame(step);
        setTimeout(() => finish(true), 1800);
      }),
  );
}

async function touchBench() {
  const focusBefore = await ensureBenchmarkFocus();
  await page.evaluate(() => {
    const sc = document.querySelector("#code-scroll");
    sc.scrollTop = 0;
    window.__frames = [];
    window.__done = false;
    window.__started = false;
    let last = performance.now();
    function step(now) {
      if (window.__started) window.__frames.push(now - last);
      else window.__started = true;
      last = now;
      if (!window.__done) requestAnimationFrame(step);
    }
    window.__startTouch = performance.now();
    requestAnimationFrame(step);
  });
  await page.waitForTimeout(120);
  const before = parseMetrics(await page.cdp("Performance.getMetrics"));
  let gesture = "ok";
  try {
    await page.cdp("Input.synthesizeScrollGesture", {
      x: VIEWPORT.width / 2,
      y: 520,
      yDistance: -2600,
      speed: 1600,
      gestureSourceType: "touch",
      repeatCount: 2,
      repeatDelayMs: 0,
      preventFling: false,
    });
  } catch (error) {
    gesture = `ERR ${String(error).slice(0, 120)}`;
  }
  await page.waitForTimeout(200);
  const after = parseMetrics(await page.cdp("Performance.getMetrics"));
  const measured = await page.evaluate(() => {
    window.__done = true;
    const sc = document.querySelector("#code-scroll");
    return {
      frames: window.__frames,
      scrollTop: Math.round(sc.scrollTop),
      rowsInDom: document.querySelectorAll(".code-row").length,
      elements: document.querySelectorAll("*").length,
      elapsedMs: +(performance.now() - window.__startTouch).toFixed(0),
    };
  });
  const stats = frameStats(measured.frames, {
    scrollTop: measured.scrollTop,
    rowsInDom: measured.rowsInDom,
    elements: measured.elements,
    elapsedMs: measured.elapsedMs,
  });
  const focusAfter = await page.evaluate(() => ({ hidden: document.hidden, focus: document.hasFocus() }));
  return {
    gestureResult: gesture,
    focusBefore,
    focusAfter,
    touchScroll: stats,
    mainThreadDuringTouch: diffMetrics(before, after),
  };
}

function buildScenarios(target) {
  const big = target.bigUrl;
  const small = target.smallUrl;
  return [
    { name: "big-file-mobile-1x", url: big, cpu: 1, net: null, touch: false, hasTarget: true },
    { name: "big-file-mobile-4x", url: big, cpu: 4, net: null, touch: true, hasTarget: true },
    { name: "big-file-mobile-6x", url: big, cpu: 6, net: null, touch: true, hasTarget: true },
    {
      name: "big-file-mobile-4x-slow4g",
      url: big,
      cpu: 4,
      net: { latency: 150, downloadThroughput: 200 * 1024, uploadThroughput: 100 * 1024 },
      touch: false,
      hasTarget: true,
    },
    { name: "small-file-mobile-4x", url: small, cpu: 4, net: null, touch: false, hasTarget: false },
  ];
}

async function collectPageData() {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const paint = {};
    for (const p of performance.getEntriesByType("paint")) paint[p.name] = +p.startTime.toFixed(1);
    const fcpEl = performance.getEntriesByName("first-contentful-paint")[0];
    const lts = (window.__perf && window.__perf.longTasks) || [];
    const target = document.querySelector(".code-row.is-target");
    const sc = document.querySelector("#code-scroll");
    const sr = sc.getBoundingClientRect();
    const tr = target?.getBoundingClientRect();
    const rows = [...document.querySelectorAll(".code-row")];
    let textNodes = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) textNodes++;
    return {
      nav: nav
        ? {
            ttfb: +(nav.responseStart - nav.startTime).toFixed(1),
            domInteractive: +(nav.domInteractive - nav.startTime).toFixed(1),
            domContentLoaded: +(nav.domContentLoadedEventEnd - nav.startTime).toFixed(1),
            loadEventEnd: +(nav.loadEventEnd - nav.startTime).toFixed(1),
            transfer: nav.transferSize,
            encoded: nav.encodedBodySize,
            decoded: nav.decodedBodySize,
          }
        : null,
      fcp: fcpEl ? +fcpEl.startTime.toFixed(1) : paint["first-contentful-paint"] ?? null,
      lcp: window.__perf ? window.__perf.lcp : null,
      cls: window.__perf ? +(window.__perf.cls || 0).toFixed(4) : null,
      longTasks: {
        count: lts.length,
        totalMs: +lts.reduce((a, b) => a + b.dur, 0).toFixed(1),
        maxMs: lts.length ? Math.max(...lts.map((x) => x.dur)) : 0,
      },
      dom: {
        elements: document.querySelectorAll("*").length,
        codeRows: rows.length,
        syntaxSpansInDom: document.querySelectorAll('.code-line [class^="limn-"]').length,
        stickyGutters: [...document.querySelectorAll(".code-gutter")].filter(
          (el) => getComputedStyle(el).position === "sticky",
        ).length,
        textNodes,
        nodeEstimate: document.querySelectorAll("*").length + textNodes,
        outerHtmlKB: +(document.documentElement.outerHTML.length / 1024).toFixed(1),
        scrollHeight: sc.scrollHeight,
        scrollWidth: sc.scrollWidth,
        clientWidth: sc.clientWidth,
        clientHeight: sc.clientHeight,
        scrollTop: Math.round(sc.scrollTop),
      },
      target: {
        line: target?.dataset.line,
        present: !!target,
        inView: tr ? tr.bottom > sr.top && tr.top < sr.bottom : false,
        text: target?.querySelector(".code-line")?.textContent.trim().slice(0, 60),
      },
      resources: performance.getEntriesByType("resource").map((r) => ({
        name: r.name.replace(location.origin, ""),
        start: Math.round(r.startTime),
        dur: Math.round(r.duration),
        transfer: r.transferSize,
        encoded: r.encodedBodySize,
        decoded: r.decodedBodySize,
      })),
    };
  });
}

const result = {
  meta: {
    timestamp: new Date().toISOString(),
    viewport: VIEWPORT,
    settleMs: config.settleMs,
    scrollMs: config.scrollMs,
    scrollRangePx: config.scrollRangePx,
    targets: config.targets.map((t) => ({
      name: t.name,
      ref: t.ref || null,
      bigUrl: t.bigUrl,
      smallUrl: t.smallUrl,
    })),
  },
  runs: [],
};

try {
  await page.cdp("Page.bringToFront");
  await page.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.cdp("Page.enable");
  await page.cdp("Network.enable");
  await page.cdp("Performance.enable");
  await page.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT);
  await page.cdp("Network.setCacheDisabled", { cacheDisabled: true });
  await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT });

  for (const target of config.targets) {
    for (const sc of buildScenarios(target)) {
      let run = null;
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        await page.cdp("Page.bringToFront");
        await page.cdp("Emulation.setCPUThrottlingRate", { rate: sc.cpu });
        if (sc.net) {
          await page.cdp("Network.emulateNetworkConditions", {
            offline: false,
            latency: sc.net.latency,
            downloadThroughput: sc.net.downloadThroughput,
            uploadThroughput: sc.net.uploadThroughput,
            connectionType: "cellular4g",
          });
        } else {
          await page.cdp("Network.emulateNetworkConditions", {
            offline: false,
            latency: 0,
            downloadThroughput: -1,
            uploadThroughput: -1,
            connectionType: "wifi",
          });
        }

        const wall0 = Date.now();
        await page.goto(sc.url, { timeout: 45000 });
        await page.waitForFunction(
          (requireTarget) => {
            if (document.readyState !== "complete") return false;
            if (document.querySelectorAll(".code-row").length === 0) return false;
            return requireTarget ? !!document.querySelector(".code-row.is-target") : true;
          },
          sc.hasTarget,
          { timeout: 30000 },
        );
        const wallLoadMs = Date.now() - wall0;
        await page.waitForTimeout(config.settleMs);
        const focusStart = await ensureBenchmarkFocus();

        const pageData = await collectPageData();
        await page.evaluate(() => {
          window.__perf.longTasks = [];
        });
        const before = parseMetrics(await page.cdp("Performance.getMetrics"));
        const rawScroll = await scrollBench(config.scrollRangePx, config.scrollMs);
        const after = parseMetrics(await page.cdp("Performance.getMetrics"));
        const focusAfterScroll = await page.evaluate(() => ({
          hidden: document.hidden,
          focus: document.hasFocus(),
        }));
        const scrollLongTasks = await page.evaluate(() => {
          const lts = window.__perf.longTasks.slice();
          return {
            count: lts.length,
            totalMs: +lts.reduce((a, b) => a + b.dur, 0).toFixed(1),
            maxMs: lts.length ? Math.max(...lts.map((x) => x.dur)) : 0,
          };
        });
        const candidate = {
          target: target.name,
          ref: target.ref || null,
          scenario: sc.name,
          cpuRate: sc.cpu,
          network: sc.net ? "Slow4G(150ms RTT, ~1.6Mbps)" : "no throttling",
          attempt,
          focusStart,
          focusAfterScroll,
          wallLoadMs,
          page: pageData,
          scroll: frameStats(rawScroll.frames, {
            scrollHeight: rawScroll.scrollHeight,
            clientHeight: rawScroll.clientHeight,
            rowsInDom: rawScroll.rowsInDom,
            elements: rawScroll.elements,
          }),
          scrollLongTasks,
          mainThreadDuringScroll: diffMetrics(before, after),
        };
        if (sc.touch) candidate.touch = await touchBench();
        const focusAfterTouch = candidate.touch ? candidate.touch.focusAfter : focusAfterScroll;
        const stableFocus =
          focusStart.focus &&
          !focusStart.hidden &&
          !focusStart.timedOut &&
          focusStart.warmupAvgMs <= 40 &&
          focusAfterScroll.focus &&
          !focusAfterScroll.hidden &&
          focusAfterTouch.focus &&
          !focusAfterTouch.hidden;
        candidate.stableFocus = stableFocus;
        run = candidate;
        if (stableFocus) break;
        if (attempt < maxAttempts) {
          console.log(
            `[benchmark] retry ${target.name} ${sc.name} (attempt ${attempt}: ` +
              `focus=${focusStart.focus}/${focusAfterScroll.focus}/${focusAfterTouch.focus}, ` +
              `warmup=${focusStart.warmupAvgMs}ms)`,
          );
        } else {
          console.log(`[benchmark] warning: ${target.name} ${sc.name} kept unstable focus after ${maxAttempts} attempts`);
        }
      }
      result.runs.push(run);
      console.log(
        `[benchmark] ${target.name} ${sc.name}: LCP=${run.page.lcp?.start ?? "-"}ms ` +
          `longTasks=${run.page.longTasks.totalMs}ms elements=${run.page.dom.elements} ` +
          `scrollTask=${run.mainThreadDuringScroll.TaskDuration}ms` +
          (run.touch ? ` touchTask=${run.touch.mainThreadDuringTouch.TaskDuration}ms` : "") +
          (run.stableFocus ? "" : " [unstable focus]"),
      );
    }
  }
} finally {
  if (config.outputPath) {
    await fs.writeFile(config.outputPath, JSON.stringify(result, null, 2) + "\n");
    console.log(`[benchmark] wrote ${config.outputPath}`);
  }
  await task.finish({ keep: [] });
}
