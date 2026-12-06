import type { Bar } from "./csv.js";
import type { Match } from "./pattern.js";

export interface ValidationCheck {
  trainSamples: number;
  validationSamples: number;
  trainUpProbability: number;
  validationUpProbability: number;
  directionAgrees: boolean | null;
}

export interface HorizonStats {
  horizon: number;
  samples: number;
  upProbability: number;
  downProbability: number;
  upCount: number;
  downCount: number;
  avgUpMove: number;
  avgDownMove: number;
  over20Count: number;
  over40Count: number;
  over50Count: number;
  avgBarsToPeak: number | null;
  avgBarsToTrough: number | null;
  avgDrawdownBeforeRise: number | null;
  maxDrawdownBeforeRise: number | null;
  avgMfe: number;
  avgMae: number;
  bestCase: number;
  worstCase: number;
  expectancy: number;
  pValue: number | null;
  validation: ValidationCheck | null;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function binomialUpperTail(k: number, n: number): number | null {
  if (n <= 0) return null;
  let sum = 0;
  let pmf = Math.pow(0.5, n);
  for (let i = 0; i <= n; i++) {
    if (i >= k) sum += pmf;
    pmf = (pmf * (n - i)) / (i + 1);
  }
  return Math.min(1, sum);
}

function maxDrawdownWithinWindow(bars: Bar[], start: number, endIdx: number): number {
  let peak = -Infinity;
  let maxDd = 0;
  for (let i = start; i <= endIdx; i++) {
    const c = bars[i].close;
    if (c > peak) peak = c;
    const dd = ((peak - c) / peak) * 100;
    if (dd > maxDd) maxDd = dd;
  }
  return maxDd;
}

export function computeHorizonStats(
  bars: Bar[],
  matches: Match[],
  windowSize: number,
  horizon: number,
  validation: ValidationCheck | null = null
): HorizonStats {
  const forwardReturns: number[] = [];
  const mfes: number[] = [];
  const maes: number[] = [];
  const barsToPeaks: number[] = [];
  const barsToTroughs: number[] = [];
  const drawdownsBeforeRise: number[] = [];

  for (const match of matches) {
    const endIdx = match.index + windowSize - 1;
    const targetIdx = endIdx + horizon;
    if (targetIdx >= bars.length) continue;

    const endClose = bars[endIdx].close;
    const forwardClose = bars[targetIdx].close;
    const ret = (forwardClose / endClose - 1) * 100;
    forwardReturns.push(ret);

    let maxHigh = endClose;
    let minLow = endClose;
    let peakIdx = endIdx + 1;
    let troughIdx = endIdx + 1;
    for (let i = endIdx + 1; i <= targetIdx; i++) {
      if (bars[i].high > maxHigh) {
        maxHigh = bars[i].high;
        peakIdx = i;
      }
      if (bars[i].low < minLow) {
        minLow = bars[i].low;
        troughIdx = i;
      }
    }
    mfes.push((maxHigh / endClose - 1) * 100);
    maes.push((minLow / endClose - 1) * 100);
    if (ret > 0) {
      barsToPeaks.push(peakIdx - endIdx);
      drawdownsBeforeRise.push(maxDrawdownWithinWindow(bars, match.index, endIdx));
    } else {
      barsToTroughs.push(troughIdx - endIdx);
    }
  }

  const ups = forwardReturns.filter((r) => r > 0);
  const downs = forwardReturns.filter((r) => r <= 0);
  const samples = forwardReturns.length;
  const upProbability = samples > 0 ? (ups.length / samples) * 100 : 0;
  const avgUpMove = mean(ups);
  const avgDownMove = mean(downs);
  const expectancy = (upProbability / 100) * avgUpMove + (1 - upProbability / 100) * avgDownMove;

  return {
    horizon,
    samples,
    upProbability,
    downProbability: samples > 0 ? (downs.length / samples) * 100 : 0,
    upCount: ups.length,
    downCount: downs.length,
    avgUpMove,
    avgDownMove,
    over20Count: forwardReturns.filter((r) => r > 20).length,
    over40Count: forwardReturns.filter((r) => r > 40).length,
    over50Count: forwardReturns.filter((r) => r > 50).length,
    avgBarsToPeak: barsToPeaks.length > 0 ? mean(barsToPeaks) : null,
    avgBarsToTrough: barsToTroughs.length > 0 ? mean(barsToTroughs) : null,
    avgDrawdownBeforeRise: drawdownsBeforeRise.length > 0 ? mean(drawdownsBeforeRise) : null,
    maxDrawdownBeforeRise: drawdownsBeforeRise.length > 0 ? Math.max(...drawdownsBeforeRise) : null,
    avgMfe: mean(mfes),
    avgMae: mean(maes),
    bestCase: forwardReturns.length > 0 ? Math.max(...forwardReturns) : 0,
    worstCase: forwardReturns.length > 0 ? Math.min(...forwardReturns) : 0,
    expectancy,
    pValue: binomialUpperTail(Math.max(ups.length, samples - ups.length), samples),
    validation,
  };
}
