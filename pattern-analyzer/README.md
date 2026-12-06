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
4. **Sade sonuç ekranı:** Her ufuk için 8 soruya sade Türkçe cevap:
   - Geçmişte bu olay kaç kere gerçekleşti?
   - Kaçında yükseliş, kaçında düşüş yaşandı?
   - Ortalama yükseliş ve düşüş yüzde kaç?
   - Kaçında %20, %40 ve %50 üzeri yükseliş gerçekleşti?
   - Bu hareketler ortalama kaç mumda tamamlandı?
   - Yükseliş öncesinde fiyat maksimum ne kadar düştü?
   - Bağımsız test verilerinde sonuçlar doğrulandı mı? (verinin ilk %70'i ile son %30'u karşılaştırılır)
   - Gerçek bir istatistiksel avantaj var mı? (binom testi p değeri ile, kanıt yetersizse açıkça belirtilir)
5. **Mistral yorumu:** Tüm bu istatistikler modele verilir; aynı soru-cevap formatında, sayı uydurması engellenmiş sade Türkçe özet döner.
6. **Teknik detay sekmesi:** Ham benzerlik/istatistik tabloları ve bindirmeli grafik varsayılan olarak gizlidir.
7. **Otomatik Fırsat Keşfi (ikinci mod):** Yüklenen verinin tamamını bağımsız olarak tarar; yalnızca güncel harekete benzeyen değil, tekrar eden tüm piyasa davranışlarını ve büyük trend başlangıç koşullarını arar.
   - 10 sabit koşul (momentum, kırılım, sıkışma, toparlanma vb.) × 5/10/20/40/60/120/250 mum ufukları × %20/%40/%50/%100 hedefleri
   - Geleceği görme hatası yok (tüm koşullar yalnızca geçmiş veriyle değerlendirilir), örtüşen örnekler elenir
   - Aşırı optimizasyona karşı sabit koşul ailesi; çoklu hipotez yanlılığı Benjamini-Hochberg FDR düzeltmesiyle kontrol edilir
   - Walk-forward doğrulaması (verinin 3 kronolojik bölümünde tutarlılık şartı)
   - Sonuçlar piyasanın normal getiri dağılımıyla (tüm barların koşulsuz olasılıkları) karşılaştırılır
   - İstatistiksel (q ≤ 0,10) VE ekonomik (getiri avantajı) VE walk-forward doğrulamasını geçemeyen bulgular fırsat olarak sunulmaz; nedenleriyle birlikte şeffaf şekilde listelenir
   - Her doğrulanmış bulgu için sade Türkçe rapor: gerçekleşme sayısı, başarı oranı, normal dağılımla karşılaştırma, ortalama getiri, maksimum düşüş, hedefe ulaşma süresi ve güven derecesi (Yüksek/Orta)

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
