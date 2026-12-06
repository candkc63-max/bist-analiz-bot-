import type { Bar } from "./csv.js";
import { findSimilarWindows, type Match, type MatchResult } from "./pattern.js";
import { computeHorizonStats, type HorizonStats, type ValidationCheck } from "./stats.js";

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
    splitIndex: number;
    totalCandidates: number;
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

function pickByIndex(all: Match[], fromIndex: number, toIndex: number, topK: number): Match[] {
  return all.filter((m) => m.index >= fromIndex && m.index < toIndex).slice(0, topK);
}

function buildValidation(
  bars: Bar[],
  allMatches: Match[],
  windowSize: number,
  horizon: number,
  splitIndex: number,
  topK: number
): ValidationCheck {
  const train = pickByIndex(allMatches, 0, splitIndex, topK);
  const validation = pickByIndex(allMatches, splitIndex, bars.length, topK);
  const trainStats = computeHorizonStats(bars, train, windowSize, horizon);
  const validationStats = computeHorizonStats(bars, validation, windowSize, horizon);

  const directionAgrees =
    trainStats.samples >= 5 && validationStats.samples >= 5
      ? (trainStats.upProbability > 50) === (validationStats.upProbability > 50)
      : null;

  return {
    trainSamples: trainStats.samples,
    validationSamples: validationStats.samples,
    trainUpProbability: trainStats.upProbability,
    validationUpProbability: validationStats.upProbability,
    directionAgrees,
  };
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

  const splitIndex = Math.floor(bars.length * 0.7);
  const stats = horizons.map((h) =>
    computeHorizonStats(
      bars,
      matchResult.matches,
      windowSize,
      h,
      buildValidation(bars, matchResult.all, windowSize, h, splitIndex, topK)
    )
  );

  return {
    meta: {
      bars: bars.length,
      firstDate: bars[0].date,
      lastDate: bars[bars.length - 1].date,
      windowSize,
      topK,
      horizons,
      splitIndex,
      totalCandidates: matchResult.all.length,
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
