import type { Bar } from "./csv.js";
import type { Match } from "./pattern.js";

export interface HorizonStats {
  horizon: number;
  samples: number;
  upProbability: number;
  downProbability: number;
  avgUpMove: number;
  avgDownMove: number;
  avgMfe: number;
  avgMae: number;
  bestCase: number;
  worstCase: number;
  expectancy: number;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function computeHorizonStats(
  bars: Bar[],
  matches: Match[],
  windowSize: number,
  horizon: number
): HorizonStats {
  const forwardReturns: number[] = [];
  const mfes: number[] = [];
  const maes: number[] = [];

  for (const match of matches) {
    const endIdx = match.index + windowSize - 1;
    const targetIdx = endIdx + horizon;
    if (targetIdx >= bars.length) continue;

    const endClose = bars[endIdx].close;
    const forwardClose = bars[targetIdx].close;
    forwardReturns.push((forwardClose / endClose - 1) * 100);

    let maxHigh = endClose;
    let minLow = endClose;
    for (let i = endIdx + 1; i <= targetIdx; i++) {
      if (bars[i].high > maxHigh) maxHigh = bars[i].high;
      if (bars[i].low < minLow) minLow = bars[i].low;
    }
    mfes.push((maxHigh / endClose - 1) * 100);
    maes.push((minLow / endClose - 1) * 100);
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
    avgUpMove,
    avgDownMove,
    avgMfe: mean(mfes),
    avgMae: mean(maes),
    bestCase: forwardReturns.length > 0 ? Math.max(...forwardReturns) : 0,
    worstCase: forwardReturns.length > 0 ? Math.min(...forwardReturns) : 0,
    expectancy,
  };
}
