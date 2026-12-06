# Örüntü Analiz Dashboard (Mistral + TypeScript)

OHLCV piyasa verisi üzerinde makine öğrenmesi tabanlı geçmiş benzerlik tespiti ve istatistiksel edge analizi yapan minimal web uygulaması.

**Mantık:** Matematik ve ML hesapları tamamen kod tarafında yapılır. Mistral API (`mistral-small-latest`, resmî `@mistralai/mistralai` SDK'sı) **yalnızca** hesaplanan istatistikleri yorumlayıp kısa bir özet rapor üretmek için kullanılır. `MISTRAL_API_KEY` yalnızca sunucuda tutulur; tarayıcıya hiç gönderilmez.

## Özellikler

1. **Veri girişi:** Geçmiş OHLCV verisini CSV yükleme veya yapıştırma (`Date,Open,High,Low,Close,Volume`).
2. **Geçmiş benzerlik tespiti:** Güncel N barlık pencere; kümülatif getiri yolu + z-skor normalize edilerek tüm geçmişle karşılaştırılır. Sıralama **kosinüs benzerliği** (k-NN) ile yapılır, her eşleşme için **DTW (Dynamic Time Warping)** mesafesi de raporlanır.
3. **Olasılık ve edge hesabı:** Benzer dönemler sonrasındaki 5/10/20 barlık tepkilerden:
   - Yukarı / aşağı kapanış olasılıkları (%)
   - Ortalama yükseliş ve ortalama düşüş oranları
   - Ortalama MFE (maksimum lehte hareket) ve MAE (maksimum aleyhte hareket)
   - Beklenen değer (Edge / Expectancy) skoru ve örnek sayısı
4. **Mistral yorumu:** Tüm bu istatistikler modele verilir; olasılıksal dille kısa Türkçe özet rapor döner.
5. **Dashboard:** Güncel hareket, benzer dönemlerin grafik üstü bindirmesi, eşleşme ve edge tabloları.

## Kurulum

Node.js 20+ gereklidir.

```bash
npm install
```

API anahtarınızı ayarlayın:

```bash
cp .env.example .env
# .env dosyasını düzenleyip MISTRAL_API_KEY değerini girin
```

Anahtarı [console.mistral.ai](https://console.mistral.ai) üzerinden alabilirsiniz.

## Çalıştırma

```bash
# Geliştirme (TypeScript doğrudan çalışır)
npm run dev

# veya derleyip üretim modunda:
npm run build
npm start
```

Tarayıcıda **http://localhost:3000** adresini açın.

## Kullanım

1. CSV dosyanızı yükleyin (veya `sample-data.csv` oluşturup deneyin, aşağıya bakın).
2. Pencere (N), ufuklar ve eş sayısını (K) ayarlayıp **Analiz Et**'e basın.
3. Tabloları inceleyin, ardından **Mistral ile Yorumla** ile özet raporu üretin.

Deneme verisi üretmek için (sentetik OHLCV, 800 bar):

```bash
node scripts/generate-sample-csv.mjs
```

## Proje Yapısı

```
src/
  csv.ts        OHLCV CSV ayrıştırıcı (başlık algılama, TR/EN sütun adları)
  pattern.ts    Pencere çıkarma, z-normalizasyon, kosinüs benzerliği, DTW, k-NN eşleştirme
  stats.ts      Forward getiri, olasılık, MFE/MAE, beklenen değer hesapları
  analysis.ts   Analiz hattı (patter + istatistik birleştirme)
  server.ts     Express API + Mistral yorumlama endpoint'i
public/         Dashboard arayüzü (vanilla HTML/CSS/JS)
```

## API

- `POST /api/analyze` — `{ csv, windowSize, horizons, topK }` → benzer dönemler + istatistikler
- `POST /api/interpret` — `{ analysis }` (analyze çıktısı) → `{ summary }` (Mistral özeti)

## Uyarı

Bu araç istatistiksel geçmiş benzerlikleri gösterir; yatırım tavsiyesi değildir.
