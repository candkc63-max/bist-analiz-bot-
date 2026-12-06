import type { Bar } from "./csv.js";
import { findSimilarWindows, type MatchResult } from "./pattern.js";
import { computeHorizonStats, type HorizonStats } from "./stats.js";

export interface AnalysisRequest {
  bars: Bar[];
  windowSize: number;
  horizons: number[];
  topK: number;
}

export interface MatchWithForward {
  index: number;
  date: string;
  similarity: number;
  dtw: number;
  path: number[];
  forward: { horizon: number; ret: number }[];
}

export interface AnalysisResult {
  meta: {
    bars: number;
    firstDate: string;
    lastDate: string;
    windowSize: number;
    topK: number;
    horizons: number[];
  };
  current: {
    startDate: string;
    endDate: string;
    path: number[];
    lastClose: number;
  };
  matches: MatchWithForward[];
  stats: HorizonStats[];
}

export function analyze(req: AnalysisRequest): AnalysisResult {
  const { bars, windowSize, horizons, topK } = req;
  const matchResult: MatchResult = findSimilarWindows(bars, { windowSize, topK });

  const matchesWithForward: MatchWithForward[] = matchResult.matches.map((match) => {
    const endIdx = match.index + windowSize - 1;
    const startClose = bars[match.index].close;
    const path = bars.slice(match.index, match.index + windowSize).map((b) => (b.close / startClose - 1) * 100);
    const forward = horizons
      .filter((h) => endIdx + h < bars.length)
      .map((h) => ({ horizon: h, ret: (bars[endIdx + h].close / bars[endIdx].close - 1) * 100 }));
    return {
      index: match.index,
      date: match.date,
      similarity: match.similarity,
      dtw: match.dtw,
      path,
      forward,
    };
  });

  const stats = horizons.map((h) => computeHorizonStats(bars, matchResult.matches, windowSize, h));

  return {
    meta: {
      bars: bars.length,
      firstDate: bars[0].date,
      lastDate: bars[bars.length - 1].date,
      windowSize,
      topK,
      horizons,
    },
    current: {
      startDate: matchResult.currentStartDate,
      endDate: matchResult.currentEndDate,
      path: matchResult.current.path,
      lastClose: bars[bars.length - 1].close,
    },
    matches: matchesWithForward,
    stats,
  };
}
