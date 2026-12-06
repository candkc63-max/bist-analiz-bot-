import type { Bar } from "./csv.js";

export const HORIZONS = [5, 10, 20, 40, 60, 120, 250];
export const THRESHOLDS = [20, 40, 50, 100];

const MAX_LOOKBACK = 60;
const FOLDS = 3;
const MAX_Q = 0.1;
const MIN_EVENTS = 8;
const MIN_EVENTS_FOLD = 2;
const MIN_BASELINE_EXPECTED = 5;

export interface Opportunity {
  conditionId: string;
  conditionLabel: string;
  horizon: number;
  threshold: number;
  events: number;
  successes: number;
  successRate: number;
  baselineRate: number;
  avgMaxGain: number;
  baselineAvgGain: number;
  avgReturn: number;
  baselineAvgReturn: number;
  avgMaxDrawdown: number;
  avgBarsToTarget: number | null;
  pValue: number;
  qValue: number;
  walkForwardPass: boolean | null;
  confidence: "strong" | "moderate";
  score: number;
}

export interface DiscoveryResult {
  meta: {
    bars: number;
    firstDate: string;
    lastDate: string;
    horizonsUsed: number[];
    horizonsSkipped: { horizon: number; reason: string }[];
    thresholds: number[];
    totalTested: number;
    validatedCount: number;
    rejectedCount: number;
    skippedRareTests: number;
  };
  opportunities: Opportunity[];
  rejectedLabels: string[];
}

interface Features {
  n: number;
  closes: number[];
  highs: number[];
  lows: number[];
  ret5: number[];
  ret20: number[];
  ret60: number[];
  vol20: number[];
  medVol250: number[];
  hh20: boolean[];
  ll20: boolean[];
  range60: number[];
  maxGainAt: Map<number, number[]>;
  endReturnAt: Map<number, number[]>;
  maxDdAt: Map<number, number[]>;
}

export function precompute(bars: Bar[]): Features {
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);

  const pctChange = (len: number): number[] => {
    const arr = new Array<number>(n).fill(NaN);
    for (let i = len; i < n; i++) arr[i] = closes[i] / closes[i - len] - 1;
    return arr;
  };

  const ret5 = pctChange(5);
  const ret20 = pctChange(20);
  const ret60 = pctChange(60);

  const vol20 = new Array<number>(n).fill(NaN);
  for (let i = 20; i < n; i++) {
    let sum = 0;
    let sumSq = 0;
    for (let j = i - 19; j <= i; j++) {
      const r = closes[j] / closes[j - 1] - 1;
      sum += r;
      sumSq += r * r;
    }
    const mean = sum / 20;
    vol20[i] = Math.sqrt(Math.max(0, sumSq / 20 - mean * mean));
  }

  const medVol250 = new Array<number>(n).fill(NaN);
  for (let i = 250; i < n; i++) {
    const slice = vol20.slice(i - 250, i).filter(Number.isFinite).sort((a, b) => a - b);
    medVol250[i] = slice.length > 0 ? slice[Math.floor(slice.length / 2)] : NaN;
  }

  const hh20 = new Array<boolean>(n).fill(false);
  const ll20 = new Array<boolean>(n).fill(false);
  for (let i = 20; i < n; i++) {
    let mx = -Infinity;
    let mn = Infinity;
    for (let j = i - 20; j < i; j++) {
      if (closes[j] > mx) mx = closes[j];
      if (closes[j] < mn) mn = closes[j];
    }
    hh20[i] = closes[i] > mx;
    ll20[i] = closes[i] < mn;
  }

  const range60 = new Array<number>(n).fill(NaN);
  for (let i = 60; i < n; i++) {
    let mx = -Infinity;
    let mn = Infinity;
    for (let j = i - 59; j <= i; j++) {
      if (closes[j] > mx) mx = closes[j];
      if (closes[j] < mn) mn = closes[j];
    }
    range60[i] = mn > 0 ? (mx - mn) / mn : NaN;
  }

  return {
    n,
    closes,
    highs,
    lows,
    ret5,
    ret20,
    ret60,
    vol20,
    medVol250,
    hh20,
    ll20,
    range60,
    maxGainAt: new Map(),
    endReturnAt: new Map(),
    maxDdAt: new Map(),
  };
}

export function forwardArrays(f: Features, horizon: number): void {
  if (f.maxGainAt.has(horizon)) return;
  const { n, closes, highs, lows } = f;
  const maxGain = new Array<number>(n).fill(NaN);
  const endReturn = new Array<number>(n).fill(NaN);
  const maxDd = new Array<number>(n).fill(NaN);
  for (let i = MAX_LOOKBACK; i + horizon < n; i++) {
    const entry = closes[i];
    let mx = entry;
    let mn = entry;
    for (let j = i + 1; j <= i + horizon; j++) {
      if (highs[j] > mx) mx = highs[j];
      if (lows[j] < mn) mn = lows[j];
    }
    maxGain[i] = (mx / entry - 1) * 100;
    endReturn[i] = (closes[i + horizon] / entry - 1) * 100;
    maxDd[i] = (mn / entry - 1) * 100;
  }
  f.maxGainAt.set(horizon, maxGain);
  f.endReturnAt.set(horizon, endReturn);
  f.maxDdAt.set(horizon, maxDd);
}

interface ConditionDef {
  id: string;
  label: string;
  minIndex: number;
  evalAt: (f: Features, i: number) => boolean;
}

export function buildConditions(): ConditionDef[] {
  return [
    {
      id: "momentum_up",
      label: "Son 20 mumda %10'dan fazla yükselen dönemler",
      minIndex: 21,
      evalAt: (ft, i) => ft.ret20[i] > 0.1,
    },
    {
      id: "momentum_down",
      label: "Son 20 mumda %10'dan fazla düşen dönemler",
      minIndex: 21,
      evalAt: (ft, i) => ft.ret20[i] < -0.1,
    },
    {
      id: "breakout20",
      label: "20 mumluk en yüksek seviyesini yeni kıran dönemler",
      minIndex: 21,
      evalAt: (ft, i) => ft.hh20[i],
    },
    {
      id: "breakdown20",
      label: "20 mumluk en düşük seviyesini yeni kıran dönemler",
      minIndex: 21,
      evalAt: (ft, i) => ft.ll20[i],
    },
    {
      id: "squeeze",
      label: "Oynaklığın normalin çok altına indiği (sıkışma) dönemler",
      minIndex: 251,
      evalAt: (ft, i) => Number.isFinite(ft.medVol250[i]) && ft.vol20[i] < 0.5 * ft.medVol250[i],
    },
    {
      id: "highvol",
      label: "Oynaklığın normalin çok üzerine çıktığı dönemler",
      minIndex: 251,
      evalAt: (ft, i) => Number.isFinite(ft.medVol250[i]) && ft.vol20[i] > 2 * ft.medVol250[i],
    },
    {
      id: "recovery",
      label: "Uzun düşüşten sonra hızla toparlanan dönemler",
      minIndex: 61,
      evalAt: (ft, i) => ft.ret60[i] < -0.15 && ft.ret5[i] > 0.05,
    },
    {
      id: "overheated",
      label: "Son 5 mumda aşırı hızlı yükselen dönemler",
      minIndex: 6,
      evalAt: (ft, i) => ft.ret5[i] > 0.08,
    },
    {
      id: "long_decline",
      label: "Son 60 mumda %20'den fazla düşen dönemler",
      minIndex: 61,
      evalAt: (ft, i) => ft.ret60[i] < -0.2,
    },
    {
      id: "range_break",
      label: "Uzun süre sıkışan fiyatın zirveyi yeni kırdığı dönemler",
      minIndex: 61,
      evalAt: (ft, i) => ft.range60[i] < 0.1 && ft.hh20[i],
    },
  ];
}

export function extractEvents(
  condition: ConditionDef,
  f: Features,
  horizon: number,
  start: number,
  end: number
): number[] {
  const events: number[] = [];
  let lastEventEnd = -Infinity;
  for (let i = Math.max(condition.minIndex, MAX_LOOKBACK, start); i + horizon < Math.min(end, f.n); i++) {
    if (i <= lastEventEnd) continue;
    if (!condition.evalAt(f, i)) continue;
    events.push(i);
    lastEventEnd = i + horizon - 1;
  }
  return events;
}

function outcomeFor(
  f: Features,
  i: number,
  horizon: number,
  thresholdPct: number
): { success: boolean; maxGain: number; endReturn: number; maxDd: number; barsToTarget: number | null } {
  const maxGain = f.maxGainAt.get(horizon)![i];
  const endReturn = f.endReturnAt.get(horizon)![i];
  const maxDd = f.maxDdAt.get(horizon)![i];
  let barsToTarget: number | null = null;
  if (maxGain >= thresholdPct) {
    for (let j = i + 1; j <= i + horizon; j++) {
      if ((f.highs[j] / f.closes[i] - 1) * 100 >= thresholdPct) {
        barsToTarget = j - i;
        break;
      }
    }
  }
  return { success: maxGain >= thresholdPct, maxGain, endReturn, maxDd, barsToTarget };
}

export function baselineFor(f: Features, horizon: number, threshold: number, start: number, end: number) {
  const maxGain = f.maxGainAt.get(horizon)!;
  const endReturn = f.endReturnAt.get(horizon)!;
  const maxDd = f.maxDdAt.get(horizon)!;
  let count = 0;
  let successes = 0;
  let gainSum = 0;
  let returnSum = 0;
  let ddSum = 0;
  for (let i = Math.max(MAX_LOOKBACK, start); i + horizon < Math.min(end, f.n); i++) {
    count++;
    gainSum += maxGain[i];
    returnSum += endReturn[i];
    ddSum += maxDd[i];
    if (maxGain[i] >= threshold) successes++;
  }
  return {
    count,
    successRate: count > 0 ? (successes / count) * 100 : 0,
    avgGain: count > 0 ? gainSum / count : 0,
    avgReturn: count > 0 ? returnSum / count : 0,
    avgDd: count > 0 ? ddSum / count : 0,
  };
}

function binomialUpperTail(k: number, n: number, p0: number): number {
  if (n <= 0) return 1;
  if (p0 <= 0) return k > 0 ? 0 : 1;
  if (p0 >= 1) return k >= n ? 1 : 0;
  let sum = 0;
  let pmf = Math.pow(1 - p0, n);
  const ratio = p0 / (1 - p0);
  for (let i = 0; i <= n; i++) {
    if (i >= k) sum += pmf;
    if (i === n) break;
    pmf = pmf * ((n - i) / (i + 1)) * ratio;
  }
  return Math.min(1, sum);
}

function benjaminiHochberg(pValues: number[]): number[] {
  const m = pValues.length;
  const indexed = pValues.map((p, idx) => ({ p, idx })).sort((a, b) => a.p - b.p);
  const q = new Array<number>(m).fill(1);
  let prev = 1;
  for (let rank = m; rank >= 1; rank--) {
    const item = indexed[rank - 1];
    const adjusted = Math.min(prev, (item.p * m) / rank);
    prev = adjusted;
    q[item.idx] = adjusted;
  }
  return q;
}

function walkForwardValidate(
  condition: ConditionDef,
  f: Features,
  horizon: number,
  threshold: number
): boolean | null {
  const foldSize = Math.floor((f.n - MAX_LOOKBACK) / FOLDS);
  if (foldSize <= horizon + 5) return null;

  let informativeFolds = 0;
  let agreeingFolds = 0;

  for (let fold = 0; fold < FOLDS; fold++) {
    const start = MAX_LOOKBACK + fold * foldSize;
    const end = fold === FOLDS - 1 ? f.n : MAX_LOOKBACK + (fold + 1) * foldSize;
    const events = extractEvents(condition, f, horizon, start, end);
    if (events.length < MIN_EVENTS_FOLD) continue;
    const base = baselineFor(f, horizon, threshold, start, end);
    if (base.count < MIN_EVENTS_FOLD * 3) continue;

    let successes = 0;
    for (const i of events) {
      if (f.maxGainAt.get(horizon)![i] >= threshold) successes++;
    }
    const eventRate = (successes / events.length) * 100;
    informativeFolds++;
    if (eventRate > base.successRate) agreeingFolds++;
  }

  if (informativeFolds < 2) return null;
  return agreeingFolds >= 2;
}

export function discoverOpportunities(bars: Bar[]): DiscoveryResult {
  const f = precompute(bars);
  const allConditions = buildConditions();
  const conditions = allConditions.filter((c) => c.minIndex < f.n);

  const horizonsUsed: number[] = [];
  const horizonsSkipped: { horizon: number; reason: string }[] = [];
  for (const h of HORIZONS) {
    if (f.n > MAX_LOOKBACK + h + 10) {
      horizonsUsed.push(h);
      forwardArrays(f, h);
    } else {
      horizonsSkipped.push({
        horizon: h,
        reason: `Veri uzunluğu (${f.n} bar) bu ufuk için yetersiz`,
      });
    }
  }

  if (horizonsUsed.length === 0 || conditions.length === 0) {
    return {
      meta: {
        bars: f.n,
        firstDate: bars[0].date,
        lastDate: bars[bars.length - 1].date,
        horizonsUsed,
        horizonsSkipped,
        thresholds: THRESHOLDS,
        totalTested: 0,
        validatedCount: 0,
        rejectedCount: 0,
        skippedRareTests: 0,
      },
      opportunities: [],
      rejectedLabels: [],
    };
  }

  interface Candidate extends Opportunity {
    verdict: "strong" | "moderate" | "rejected";
    economic: boolean;
    rejectionReason?: string;
  }
  const candidates: Candidate[] = [];
  let skippedRareTests = 0;

  for (const condition of conditions) {
    for (const horizon of horizonsUsed) {
      for (const threshold of THRESHOLDS) {
        const base = baselineFor(f, horizon, threshold, 0, f.n);
        if (base.count * (base.successRate / 100) < MIN_BASELINE_EXPECTED) {
          skippedRareTests++;
          continue;
        }

        const events = extractEvents(condition, f, horizon, 0, f.n);
        if (events.length === 0) {
          skippedRareTests++;
          continue;
        }

        let successes = 0;
        let gainSum = 0;
        let returnSum = 0;
        let ddSum = 0;
        const barsToTargets: number[] = [];
        for (const i of events) {
          const o = outcomeFor(f, i, horizon, threshold);
          if (o.success) {
            successes++;
            gainSum += o.maxGain;
            if (o.barsToTarget !== null) barsToTargets.push(o.barsToTarget);
          }
          returnSum += o.endReturn;
          ddSum += o.maxDd;
        }

        const successRate = (successes / events.length) * 100;
        const lift = base.successRate > 0 ? successRate / base.successRate : successes > 0 ? 999 : 0;
        const pValue = binomialUpperTail(successes, events.length, base.successRate / 100);
        const economic = lift >= 1.5 && returnSum / events.length > base.avgReturn;
        const walkForwardPass =
          events.length >= MIN_EVENTS ? walkForwardValidate(condition, f, horizon, threshold) : null;

        candidates.push({
          conditionId: condition.id,
          conditionLabel: condition.label,
          horizon,
          threshold,
          events: events.length,
          successes,
          successRate,
          baselineRate: base.successRate,
          avgMaxGain: gainSum / Math.max(successes, 1),
          baselineAvgGain: base.avgGain,
          avgReturn: returnSum / events.length,
          baselineAvgReturn: base.avgReturn,
          avgMaxDrawdown: ddSum / events.length,
          avgBarsToTarget:
            barsToTargets.length > 0
              ? barsToTargets.reduce((a, b) => a + b, 0) / barsToTargets.length
              : null,
          pValue,
          qValue: 1,
          walkForwardPass,
          confidence: "moderate",
          economic,
          verdict: "rejected",
          score: 0,
        });
      }
    }
  }

  const qValues = benjaminiHochberg(candidates.map((c) => c.pValue));
  candidates.forEach((c, idx) => (c.qValue = qValues[idx]));

  for (const c of candidates) {
    const significant = c.qValue <= MAX_Q;
    const walkOk = c.walkForwardPass === true;
    const validated = significant && c.economic && walkOk && c.events >= MIN_EVENTS;
    if (!validated) {
      c.verdict = "rejected";
      const reasons: string[] = [];
      if (c.events < MIN_EVENTS) reasons.push(`örnek sayısı yetersiz (${c.events})`);
      if (!significant) reasons.push(`istatistiksel olarak anlamlı değil (q=${c.qValue.toFixed(3)})`);
      if (!c.economic) reasons.push("ekonomik avantaj gösterilemedi");
      if (c.walkForwardPass === false) reasons.push("walk-forward doğrulamasını geçemedi");
      else if (c.walkForwardPass === null) reasons.push("walk-forward için örnek yetersiz");
      c.rejectionReason = reasons.join(", ");
    } else if (c.events >= 20 && c.successRate / c.baselineRate >= 2) {
      c.verdict = "strong";
    } else {
      c.verdict = "moderate";
    }
    c.score =
      (c.successRate / c.baselineRate) * Math.sqrt(c.events) * (c.qValue > 0 ? -Math.log10(c.qValue) : 10);
  }

  const validated = candidates.filter((c) => c.verdict !== "rejected");
  validated.sort((a, b) => b.score - a.score);
  const rejected = candidates.filter((c) => c.verdict === "rejected");

  return {
    meta: {
      bars: f.n,
      firstDate: bars[0].date,
      lastDate: bars[bars.length - 1].date,
      horizonsUsed,
      horizonsSkipped,
      thresholds: THRESHOLDS,
      totalTested: candidates.length,
      validatedCount: validated.length,
      rejectedCount: rejected.length,
      skippedRareTests,
    },
    opportunities: validated.map((c) => ({
      conditionId: c.conditionId,
      conditionLabel: c.conditionLabel,
      horizon: c.horizon,
      threshold: c.threshold,
      events: c.events,
      successes: c.successes,
      successRate: c.successRate,
      baselineRate: c.baselineRate,
      avgMaxGain: c.avgMaxGain,
      baselineAvgGain: c.baselineAvgGain,
      avgReturn: c.avgReturn,
      baselineAvgReturn: c.baselineAvgReturn,
      avgMaxDrawdown: c.avgMaxDrawdown,
      avgBarsToTarget: c.avgBarsToTarget,
      pValue: c.pValue,
      qValue: c.qValue,
      walkForwardPass: c.walkForwardPass,
      confidence: c.verdict === "strong" ? "strong" : "moderate",
      score: c.score,
    })),
    rejectedLabels: [
      ...new Set(
        rejected
          .sort((a, b) => b.score - a.score)
          .slice(0, 20)
          .map(
            (c) =>
              `${c.conditionLabel} → ${c.horizon} mum içinde %${c.threshold} hedef (doğrulanamadı: ${c.rejectionReason ?? "kanıt yetersiz"})`
          )
      ),
    ],
  };
}
