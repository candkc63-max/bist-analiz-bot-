import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Mistral } from "@mistralai/mistralai";
import { parseOhlcvCsv, type Bar } from "./csv.js";
import { analyze, type AnalysisResult } from "./analysis.js";
import { discoverOpportunities } from "./discovery.js";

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

app.post("/api/discover", (req, res) => {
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

    const result = discoverOpportunities(bars);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Keşif analizi başarısız oldu." });
  }
});

function buildPrompt(result: AnalysisResult): string {
  const blocks = result.stats
    .map((s) => {
      const v = s.validation;
      return [
        `--- ${s.horizon} bar ileri ---`,
        `Benzer dönem sayısı: ${s.samples} (analiz edilen veri: ${result.meta.bars} bar, benzerlik motorunun taradığı toplam pencere: ${result.meta.totalCandidates})`,
        `Yükseliş yaşanan dönem: ${s.upCount}, düşüş yaşanan dönem: ${s.downCount}`,
        `Ortalama yükseliş: %${s.avgUpMove.toFixed(2)}, ortalama düşüş: %${s.avgDownMove.toFixed(2)}`,
        `%20 üzeri yükseliş: ${s.over20Count} dönem, %40 üzeri: ${s.over40Count} dönem, %50 üzeri: ${s.over50Count} dönem`,
        `Yükselişlerin zirveye ulaşma süresi: ${s.avgBarsToPeak !== null ? `ortalama ${s.avgBarsToPeak.toFixed(1)} mum` : "yükseliş örneği yok"}; düşüşlerin dipe ulaşma süresi: ${s.avgBarsToTrough !== null ? `ortalama ${s.avgBarsToTrough.toFixed(1)} mum` : "düşüş örneği yok"}`,
        `Yükseliş öncesi oluşum içindeki en büyük geri çekilme: ${s.avgDrawdownBeforeRise !== null ? `ortalama %${s.avgDrawdownBeforeRise.toFixed(2)}, en kötü %${(s.maxDrawdownBeforeRise ?? 0).toFixed(2)}` : "yükseliş örneği yok"}`,
        v
          ? `Bağımsız doğrulama (verinin ilk %70'i vs son %30'u): eğitim ${v.trainSamples} örnek (yukarı olasılığı %${v.trainUpProbability.toFixed(1)}), doğrulama ${v.validationSamples} örnek (yukarı olasılığı %${v.validationUpProbability.toFixed(1)}), yön uyumu: ${v.directionAgrees === null ? "değerlendirilemedi (örnek az)" : v.directionAgrees ? "var" : "yok"}`
          : "Bağımsız doğrulama yapılamadı.",
        `İstatistiksel test: yukarı/aşağı dengesi için binom testi p değeri = ${s.pValue !== null ? s.pValue.toFixed(4) : "hesaplanamadı"} (0,05'ten küçükse rastgelelikten kaynaklanma ihtimali düşük sayılır)`,
      ].join("\n");
    })
    .join("\n\n");

  const matchDates = result.matches
    .slice(0, 10)
    .map((m) => m.date)
    .join(", ");

  return [
    `Analiz aralığı: ${result.meta.firstDate} - ${result.meta.lastDate} (${result.meta.bars} bar).`,
    `Güncel pencere: ${result.current.startDate} - ${result.current.endDate} (${result.meta.windowSize} bar), son kapanış ${result.current.lastClose}.`,
    `Güncel pencerenin kümülatif yüzde değişim yolu: [${result.current.path.map((p) => p.toFixed(2)).join(", ")}]`,
    `En benzer geçmiş dönemlerin başlangıç tarihleri: ${matchDates}`,
    "",
    blocks,
  ].join("\n");
}

const SYSTEM_PROMPT =
  "Sen bir finansal veri analistisin. Sana bir örüntü eşleştirme motorunun hesapladığı istatistikleri veriyorum. " +
  "Bunları sade Türkçeyle, teknik jargon kullanmadan yorumla. Yanıtını şu başlıklar halinde ver:\n" +
  "1) Geçmişte bu olay kaç kere gerçekleşti?\n" +
  "2) Kaçında yükseliş, kaçında düşüş yaşandı?\n" +
  "3) Ortalama yükseliş ve düşüş yüzde kaç?\n" +
  "4) Kaçında %20, %40 ve %50 üzeri yükseliş gerçekleşti?\n" +
  "5) Bu hareketler ortalama kaç mumda tamamlandı?\n" +
  "6) Yükseliş öncesinde fiyat maksimum ne kadar düştü?\n" +
  "7) Bağımsız test verilerinde sonuçlar doğrulandı mı?\n" +
  "8) Gerçek bir istatistiksel avantaj var mı?\n" +
  "Kurallar: Yalnızca verilen sayıları kullan, yeni sayı uydurma. Yeterli kanıt veya örnek yoksa bunu açıkça belirt " +
  "(örneğin 'doğrulama için yeterli örnek yok'). Kesin gelecek tahmini verme; olasılıksal dil kullan. " +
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
