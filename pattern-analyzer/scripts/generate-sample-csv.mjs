import { writeFileSync } from "node:fs";

const BARS = 800;
const START = new Date(Date.UTC(2020, 0, 1));
let price = 100;
const rows = ["Date,Open,High,Low,Close,Volume"];

for (let i = 0; i < BARS; i++) {
  const drift = 0.0003;
  const shock = (Math.random() - 0.5) * 0.03;
  const cycle = Math.sin(i / 30) * 0.002;
  const ret = drift + shock + cycle;
  const open = price;
  const close = open * (1 + ret);
  const high = Math.max(open, close) * (1 + Math.random() * 0.008);
  const low = Math.min(open, close) * (1 - Math.random() * 0.008);
  const volume = Math.round(1_000_000 + Math.random() * 500_000);
  const date = new Date(START.getTime() + i * 86400000).toISOString().slice(0, 10);
  rows.push(`${date},${open.toFixed(2)},${high.toFixed(2)},${low.toFixed(2)},${close.toFixed(2)},${volume}`);
  price = close;
}

writeFileSync("sample-data.csv", rows.join("\n") + "\n");
console.log(`sample-data.csv yazıldı (${BARS} bar)`);
