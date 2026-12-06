import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Mistral } from "@mistralai/mistralai";
import { parseOhlcvCsv, type Bar } from "./csv.js";
import { analyze, type AnalysisResult } from "./analysis.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const MODEL = "mistral-small-latest";
const MAX_CSV_BYTES = 8 * 1024 * 1024;

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

const mistralApiKey = process.env.MISTRAL_API_KEY;
const mistral = mistralApiKey ? new Mistral({ apiKey: mistralApiKey }) : null;

interface AnalyzeBody {
  csv?: string;
  windowSize?: number;
  horizons?: number[];
  topK?: number;
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

app.post("/api/analyze", (req, res) => {
  try {
    const body = req.body as AnalyzeBody;
    const csv = body.csv ?? "";
    if (!csv.trim()) {
      res.status(400).json({ error: "CSV verisi boş. Dosya yükleyin veya yapıştırın." });
      return;
    }
    if (Buffer.byteLength(csv, "utf8") > MAX_CSV_BYTES) {
      res.status(413).json({ error: "CSV çok büyük (maksimum 8 MB)." });
      return;
    }

    let bars: Bar[];
    try {
      bars = parseOhlcvCsv(csv);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "CSV ayrıştırılamadı." });
      return;
    }

    const windowSize = clamp(Number(body.windowSize), 5, 120, 20);
    const topK = clamp(Number(body.topK), 5, 100, 15);
    const horizonsRaw = Array.isArray(body.horizons) ? body.horizons.map(Number) : [5, 10, 20];
    const horizons = horizonsRaw
      .filter((h) => Number.isFinite(h) && h >= 1 && h <= 250)
      .map((h) => Math.round(h))
      .slice(0, 5);

    const result = analyze({ bars, windowSize, horizons, topK });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Analiz başarısız oldu." });
  }
});

function buildPrompt(result: AnalysisResult): string {
  const statLines = result.stats
    .map(
      (s) =>
        `- ${s.horizon} bar ileri: örnek=${s.samples}, yukarı olasılığı=%${s.upProbability.toFixed(1)}, ` +
        `ortalama yükseliş=%${s.avgUpMove.toFixed(2)}, ortalama düşüş=%${s.avgDownMove.toFixed(2)}, ` +
        `ort. MFE=%${s.avgMfe.toFixed(2)}, ort. MAE=%${s.avgMae.toFixed(2)}, beklenen değer(edge)=%${s.expectancy.toFixed(3)}`
    )
    .join("\n");

  const matchLines = result.matches
    .slice(0, 10)
    .map((m) => {
      const fwd = m.forward.map((f) => `${f.horizon} bar:%${f.ret.toFixed(2)}`).join(", ");
      return `- ${m.date} (benzerlik=${m.similarity.toFixed(3)}, DTW=${m.dtw.toFixed(3)}) ileri getiriler: ${fwd}`;
    })
    .join("\n");

  return [
    `Analiz aralığı: ${result.meta.firstDate} - ${result.meta.lastDate} (${result.meta.bars} bar).`,
    `Güncel pencere: ${result.current.startDate} - ${result.current.endDate} (${result.meta.windowSize} bar), son kapanış ${result.current.lastClose}.`,
    `Güncel pencerenin kümülatif yüzde değişim yolu: [${result.current.path.map((p) => p.toFixed(2)).join(", ")}]`,
    "",
    "Geçmişte en benzer dönemler (k-NN, kosinüs benzerliği + DTW):",
    matchLines,
    "",
    "Benzer dönemler sonrasındaki istatistiksel sonuçlar:",
    statLines,
  ].join("\n");
}

const SYSTEM_PROMPT =
  "Sen bir finansal veri analistisin. Sana bir örüntü eşleştirme motorunun hesapladığı istatistikleri veriyorum. " +
  "Bu istatistikleri kısa ve net bir Türkçe özet rapor olarak yorumla: benzer dönemlerin ortak yönü, yukarı/aşağı olasılıklarının dengesi, " +
  "beklenen değer (edge) ve risk (MAE/MFE) açısından ne işaret ettiklerini 4-6 madde ile açıkla. " +
  "Yeni sayı uydurma, yalnızca verilen verileri kullan. Kesin gelecek tahmini verme; olasılıksal dil kullan. " +
  "Yatırım tavsiyesi verme, sonuna tek cümlelik bir risk notu ekle.";

app.post("/api/interpret", async (req, res) => {
  try {
    if (!mistral) {
      res
        .status(500)
        .json({ error: "MISTRAL_API_KEY tanımlı değil. .env dosyasına ekleyip sunucuyu yeniden başlatın." });
      return;
    }
    const result = req.body?.analysis as AnalysisResult | undefined;
    if (!result || !result.stats || !result.matches) {
      res.status(400).json({ error: "Geçersiz analiz verisi. Önce /api/analyze çağrısının sonucunu gönderin." });
      return;
    }

    const response = await mistral.chat.complete({
      model: MODEL,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildPrompt(result) },
      ],
      temperature: 0.3,
    });

    const summary = response.choices?.[0]?.message?.content ?? "Mistral yanıtı boş döndü.";
    res.json({ summary, model: MODEL });
  } catch (err) {
    res.status(502).json({
      error: `Mistral API hatası: ${err instanceof Error ? err.message : "bilinmeyen hata"}`,
    });
  }
});

app.listen(PORT, () => {
  console.log(`Örüntü analiz sunucusu http://localhost:${PORT} adresinde çalışıyor`);
  console.log(`Model: ${MODEL} | MISTRAL_API_KEY: ${mistral ? "tanımlı" : "EKSİK (yorum özelliği kapalı)"}`);
});
