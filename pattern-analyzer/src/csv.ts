export interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

function findColumn(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => h.trim().toLowerCase());
  for (const candidate of candidates) {
    const exact = normalized.indexOf(candidate);
    if (exact !== -1) return exact;
    const partial = normalized.findIndex((h) => h.includes(candidate));
    if (partial !== -1) return partial;
  }
  return -1;
}

export function parseOhlcvCsv(text: string): Bar[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new Error("CSV dosyası en az başlık satırı + 1 veri satırı içermelidir.");
  }

  const delimiter = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const headers = lines[0].split(delimiter);

  const dateIdx = findColumn(headers, ["date", "time", "timestamp", "tarih", "zaman"]);
  const openIdx = findColumn(headers, ["open", "açılış", "acilis"]);
  const highIdx = findColumn(headers, ["high", "yüksek", "yuksek"]);
  const lowIdx = findColumn(headers, ["low", "düşük", "dusuk"]);
  const closeIdx = findColumn(headers, ["close", "adj close", "kapanış", "kapanis"]);
  const volumeIdx = findColumn(headers, ["volume", "vol", "hacim"]);

  if (dateIdx === -1 || closeIdx === -1) {
    throw new Error(
      "CSV başlıklarında tarih (date/time) ve kapanış (close) sütunları bulunamadı. Beklenen sütunlar: Date,Open,High,Low,Close,Volume"
    );
  }

  const toNum = (raw: string | undefined): number | null => {
    if (raw === undefined) return null;
    const cleaned = raw.replace(/"/g, "").replace(/\s/g, "").replace(",", ".");
    if (cleaned === "") return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };

  const bars: Bar[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(delimiter);
    const close = toNum(cells[closeIdx]);
    if (close === null) continue;
    const date = (cells[dateIdx] ?? "").replace(/"/g, "").trim();
    if (!date) continue;
    bars.push({
      date,
      open: toNum(cells[openIdx]) ?? close,
      high: toNum(cells[highIdx]) ?? close,
      low: toNum(cells[lowIdx]) ?? close,
      close,
      volume: toNum(cells[volumeIdx]),
    });
  }

  if (bars.length < 30) {
    throw new Error(`Yeterli geçerli veri satırı yok (${bars.length} satır). En az 30 satır gerekli.`);
  }
  return bars;
}
