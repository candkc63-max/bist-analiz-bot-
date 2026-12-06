import type { Bar } from "./csv.js";

export interface Match {
  index: number;
  date: string;
  similarity: number;
  dtw: number;
}

interface WindowFeatures {
  path: number[];
  normalized: number[];
}

export function zNormalize(values: number[]): number[] {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  if (std === 0) return values.map(() => 0);
  return values.map((v) => (v - mean) / std);
}

function extractWindow(bars: Bar[], start: number, windowSize: number): WindowFeatures {
  const firstClose = bars[start].close;
  const path = bars
    .slice(start, start + windowSize)
    .map((b) => (b.close / firstClose - 1) * 100);
  return { path, normalized: zNormalize(path) };
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] ** 2;
    normB += b[i] ** 2;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function dtwDistance(a: number[], b: number[]): number {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity));
  dp[0][0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = Math.abs(a[i - 1] - b[j - 1]);
      dp[i][j] = cost + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[n][m] / (n + m);
}

export interface MatchOptions {
  windowSize: number;
  topK: number;
}

export interface MatchResult {
  current: WindowFeatures;
  currentStartDate: string;
  currentEndDate: string;
  matches: Match[];
  all: Match[];
}

export function findSimilarWindows(bars: Bar[], options: MatchOptions): MatchResult {
  const { windowSize, topK } = options;
  if (bars.length < windowSize * 2) {
    throw new Error(`En az ${windowSize * 2} bar gerekli (pencere ${windowSize} + eşit sayıda geçmiş örnek).`);
  }

  const queryStart = bars.length - windowSize;
  const current = extractWindow(bars, queryStart, windowSize);
  const candidates: Match[] = [];

  for (let start = 0; start + windowSize <= queryStart; start++) {
    const candidate = extractWindow(bars, start, windowSize);
    const similarity = cosineSimilarity(current.normalized, candidate.normalized);
    const dtw = dtwDistance(current.normalized, candidate.normalized);
    candidates.push({ index: start, date: bars[start].date, similarity, dtw });
  }

  candidates.sort((a, b) => b.similarity - a.similarity || a.dtw - b.dtw);

  return {
    current,
    currentStartDate: bars[queryStart].date,
    currentEndDate: bars[bars.length - 1].date,
    matches: candidates.slice(0, topK),
    all: candidates,
  };
}
