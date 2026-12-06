const $ = (id) => document.getElementById(id);

let lastAnalysis = null;
let lastDiscovery = null;
let selectedHorizon = null;
let mode = "pattern";

function setMode(next) {
  mode = next;
  $("mode-pattern").classList.toggle("active", mode === "pattern");
  $("mode-discovery").classList.toggle("active", mode === "discovery");
  if (mode === "pattern") {
    showEl($("pattern-params"));
    hideEl($("discovery-params"));
    $("analyze-btn").textContent = "Analiz Et";
  } else {
    hideEl($("pattern-params"));
    showEl($("discovery-params"));
    $("discover-btn").textContent = "Fırsat Ara";
  }
}

$("mode-pattern").addEventListener("click", () => setMode("pattern"));
$("mode-discovery").addEventListener("click", () => setMode("discovery"));

$("discover-btn").addEventListener("click", async () => {
  hideError();
  const csv = $("csv-text").value.trim();
  if (!csv) return showError("Lütfen bir CSV dosyası yükleyin veya veri yapıştırın.");
  setBusy($("discover-btn"), true, "Tarihi tarıyor...");
  try {
    const res = await fetch("/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Keşif analizi başarısız oldu.");
    lastDiscovery = data;
    renderDiscovery(data);
  } catch (err) {
    showError(err.message);
  } finally {
    setBusy($("discover-btn"), false, "Fırsat Ara");
  }
});

$("csv-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $("csv-text").value = await file.text();
});

$("analyze-btn").addEventListener("click", async () => {
  hideError();
  const csv = $("csv-text").value.trim();
  if (!csv) return showError("Lütfen bir CSV dosyası yükleyin veya veri yapıştırın.");

  const body = {
    csv,
    windowSize: Number($("window-size").value) || 20,
    horizons: $("horizons").value.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0),
    topK: Number($("top-k").value) || 15,
  };

  setBusy($("analyze-btn"), true, "Analiz ediliyor...");
  try {
    const res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Analiz başarısız oldu.");
    lastAnalysis = data;
    selectedHorizon = data.meta.horizons[0];
    render(data);
  } catch (err) {
    showError(err.message);
  } finally {
    setBusy($("analyze-btn"), false, "Analiz Et");
  }
});

$("interpret-btn").addEventListener("click", async () => {
  if (!lastAnalysis) return;
  hideEl($("summary"));
  setBusy($("interpret-btn"), true, "Mistral düşünüyor...");
  try {
    const res = await fetch("/api/interpret", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analysis: lastAnalysis }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Yorum üretilemedi.");
    $("summary").textContent = data.summary;
    showEl($("summary"));
  } catch (err) {
    showError(err.message);
  } finally {
    setBusy($("interpret-btn"), false, "Mistral ile Yorumla");
  }
});

$("toggle-detail").addEventListener("click", () => {
  const detail = $("detail");
  const isHidden = detail.classList.contains("hidden");
  if (isHidden) {
    showEl(detail);
    $("toggle-detail").textContent = "Teknik Detayı Gizle";
    drawChart(lastAnalysis);
  } else {
    hideEl(detail);
    $("toggle-detail").textContent = "Teknik Detayı Göster";
  }
});

function renderHorizonTabs(data) {
  const tabs = $("horizon-tabs");
  tabs.innerHTML = "";
  for (const h of data.meta.horizons) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab" + (h === selectedHorizon ? " active" : "");
    btn.textContent = `${h} bar sonrası`;
    btn.addEventListener("click", () => {
      selectedHorizon = h;
      renderHorizonTabs(data);
      renderQa(data);
    });
    tabs.appendChild(btn);
  }
}

function statFor(data, horizon) {
  return data.stats.find((s) => s.horizon === horizon);
}

function advantageVerdict(s) {
  if (s.samples < 10) {
    return `Yeterli kanıt yok: yalnızca ${s.samples} örnek var. Güvenilir bir istatistiksel avantaj göstermek için en az 10-20 benzer dönem gerekir.`;
  }
  const p = s.pValue;
  if (p !== null && p < 0.05) {
    return `Olası bir istatistiksel avantaj var gibi görünüyor: ${s.samples} örnekte dengenin bu kadar sapması rastgele bir veride %-${(p * 100).toFixed(1)} ihtimalle görülür (binom testi p=${p.toFixed(4)}). Ancak çok sayıda ufuk ve parametre denendiği için bu sonuç şansa bağlanma riski taşır.`;
  }
  return `Anlamlı bir istatistiksel avantaj gösterilemiyor: ${s.samples} örnekte yukarı/aşağı dengesi rastgelelikten ayırt edilebilir değil (binom testi p=${p !== null ? p.toFixed(4) : "—"})${s.samples < 20 ? ", ayrıca örnek sayısı az" : ""}.`;
}

function validationAnswer(s) {
  const v = s.validation;
  if (!v) return "Bağımsız doğrulama yapılamadı.";
  if (v.directionAgrees === null) {
    return `Doğrulama için yeterli bağımsız örnek yok: verinin son %30'unda bu olaya benzeyen yalnızca ${v.validationSamples} dönem bulundu (en az 5 gerekir). Sonuç yalnızca tek veri setinden geldiği için kesin sayılmaz.`;
  }
  if (v.directionAgrees) {
    return `Evet, verinin son %30'unda da aynı yönde sonuç gözlendi: eğitim bölümünde yukarı olasılığı %${v.trainUpProbability.toFixed(0)}, doğrulama bölümünde %${v.validationUpProbability.toFixed(0)} (${v.validationSamples} örnek). Bu, sonucun yalnızca tek bir döneme özgü olmadığını düşündürür; ancak ayrı bir piyasa/kayıt üzerinde test edilmedikçe kesin doğrulama sayılmaz.`;
  }
  return `Hayır, doğrulanamadı: verinin son %30'unda aynı yönde sonuç gözlenmedi (eğitim: yukarı %${v.trainUpProbability.toFixed(0)}, doğrulama: yukarı %${v.validationUpProbability.toFixed(0)}, ${v.validationSamples} örnek). Bu bulgu sağlam sayılmaz.`;
}

function renderQa(data) {
  const s = statFor(data, selectedHorizon);
  if (!s) return;
  const qa = $("qa");
  const no = (label) => `Yok — bu ufukta hiç örnek bulunmadı.`;

  const rows = [
    {
      q: "Geçmişte bu olay kaç kere gerçekleşti?",
      a: `Geçmişte güncel hareketinize en çok benzeyen ${s.samples} dönem bulundu ve analiz edildi (benzerlik motoru toplam ${data.meta.totalCandidates} pencereyi taradı, en iyi ${data.meta.topK} tanesi alındı).`,
    },
    {
      q: `Kaçında yükseliş, kaçında düşüş yaşandı?`,
      a: `${selectedHorizon} bar sonunda ${s.upCount} tanesinde yükseliş, ${s.downCount} tanesinde düşüş yaşandı. (Yukarı yönlü olasılık: %${s.upProbability.toFixed(0)})`,
    },
    {
      q: "Ortalama yükseliş ve düşüş yüzde kaç?",
      a:
        s.upCount > 0 && s.downCount > 0
          ? `Yükselen dönemler ortalama +%${s.avgUpMove.toFixed(1)}, düşen dönemler ortalama %${s.avgDownMove.toFixed(1)} değişti.`
          : s.upCount > 0
            ? `Düşüş örneği yok; yükselen dönemler ortalama +%${s.avgUpMove.toFixed(1)} değişti.`
            : s.downCount > 0
              ? `Yükseliş örneği yok; düşen dönemler ortalama %${s.avgDownMove.toFixed(1)} değişti.`
              : "Örnek yok.",
    },
    {
      q: "Kaçında %20, %40 ve %50 üzeri yükseliş gerçekleşti?",
      a:
        s.over20Count === 0 && s.over40Count === 0 && s.over50Count === 0
          ? "Hiçbir dönemde bu eşiklerin üzerinde yükseliş görülmedi."
          : `%20 üzeri: ${s.over20Count} dönem · %40 üzeri: ${s.over40Count} dönem · %50 üzeri: ${s.over50Count} dönem.`,
    },
    {
      q: "Bu hareketler ortalama kaç mumda tamamlandı?",
      a:
        s.avgBarsToPeak !== null || s.avgBarsToTrough !== null
          ? [
              s.avgBarsToPeak !== null ? `Yükselişler ortalama ${s.avgBarsToPeak.toFixed(0)} mumda zirvesine ulaştı` : null,
              s.avgBarsToTrough !== null ? `düşüşler ortalama ${s.avgBarsToTrough.toFixed(0)} mumda dibi gördü` : null,
            ]
              .filter(Boolean)
              .join("; ") + "."
          : no("hareket"),
    },
    {
      q: "Yükseliş öncesinde fiyat maksimum ne kadar düştü?",
      a:
        s.avgDrawdownBeforeRise !== null
          ? `Yükseliş görülen dönemlerde, benzer oluşum sırasında fiyat ortalama en çok %${s.avgDrawdownBeforeRise.toFixed(1)} geriledi; en kötü dönemde bu gerileme %${(s.maxDrawdownBeforeRise ?? 0).toFixed(1)} oldu.`
          : "Yükseliş örneği bulunmadığı için bu soruya cevap verilemiyor.",
    },
    {
      q: "Bağımsız test verilerinde sonuçlar doğrulandı mı?",
      a: validationAnswer(s),
    },
    {
      q: "Gerçek bir istatistiksel avantaj var mı?",
      a: advantageVerdict(s),
    },
  ];

  qa.innerHTML = rows
    .map((r) => `<div class="qa-item"><div class="qa-q">${esc(r.q)}</div><div class="qa-a">${esc(r.a)}</div></div>`)
    .join("");
}

function render(data) {
  showEl($("results"));
  hideEl($("discovery-results"));
  renderHorizonTabs(data);
  renderQa(data);
  renderDetailTables(data);
  hideEl($("summary"));
  hideEl($("detail"));
  $("toggle-detail").textContent = "Teknik Detayı Göster";
  drawChart(data);
}

function renderDetailTables(data) {
  const pct = (v, digits = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;
  const cls = (v) => (v >= 0 ? "up" : "down");

  const headHorizons = data.meta.horizons;
  let matchesHtml = "<thead><tr><th>Tarih</th><th>Benzerlik</th><th>DTW</th>";
  for (const h of headHorizons) matchesHtml += `<th>${h} bar ileri</th>`;
  matchesHtml += "</tr></thead><tbody>";
  for (const m of data.matches) {
    matchesHtml += `<tr><td>${esc(m.date)}</td><td>${m.similarity.toFixed(4)}</td><td>${m.dtw.toFixed(3)}</td>`;
    for (const h of headHorizons) {
      const f = m.forward.find((x) => x.horizon === h);
      matchesHtml += f ? `<td class="${cls(f.ret)}">${pct(f.ret)}</td>` : "<td>—</td>";
    }
    matchesHtml += "</tr>";
  }
  matchesHtml += "</tbody>";
  $("matches-table").innerHTML = matchesHtml;

  let statsHtml = "<thead><tr><th>Ufuk</th><th>Örnek</th><th>Yukarı</th><th>Aşağı</th><th>Yukarı %</th><th>Ort. Yükseliş</th><th>Ort. Düşüş</th><th>%20+</th><th>%40+</th><th>%50+</th><th>Ort. MFE</th><th>Ort. MAE</th><th>En İyi</th><th>En Kötü</th><th>Edge (Bekl. Değer)</th><th>p değeri</th><th>Doğrulama yön uyumu</th></tr></thead><tbody>";
  for (const s of data.stats) {
    statsHtml += `<tr>
      <td>${s.horizon} bar</td>
      <td>${s.samples}</td>
      <td>${s.upCount}</td>
      <td>${s.downCount}</td>
      <td class="up">${s.upProbability.toFixed(1)}%</td>
      <td class="up">${pct(s.avgUpMove)}</td>
      <td class="down">${pct(s.avgDownMove)}</td>
      <td>${s.over20Count}</td>
      <td>${s.over40Count}</td>
      <td>${s.over50Count}</td>
      <td class="up">${pct(s.avgMfe)}</td>
      <td class="down">${pct(s.avgMae)}</td>
      <td class="up">${pct(s.bestCase)}</td>
      <td class="down">${pct(s.worstCase)}</td>
      <td class="${cls(s.expectancy)}">${pct(s.expectancy, 3)}</td>
      <td>${s.pValue !== null ? s.pValue.toFixed(4) : "—"}</td>
      <td>${s.validation ? (s.validation.directionAgrees === null ? "—" : s.validation.directionAgrees ? "var" : "yok") : "—"}</td>
    </tr>`;
  }
  statsHtml += "</tbody>";
  $("stats-table").innerHTML = statsHtml;
}

function drawChart(data) {
  if (!data) return;
  const canvas = $("chart");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  const pad = 34;
  ctx.clearRect(0, 0, W, H);

  const windowSize = data.meta.windowSize;
  const maxHorizon = Math.max(...data.meta.horizons);
  const totalLen = windowSize + maxHorizon;

  const continuation = [];
  for (const m of data.matches.slice(0, 5)) {
    const endVal = m.path[m.path.length - 1];
    const pts = m.forward.map((f) => ({
      i: windowSize - 1 + f.horizon,
      v: endVal + f.ret + (endVal * f.ret) / 100,
    }));
    if (pts.length > 0) continuation.push(pts);
  }

  const allSeries = [data.current.path, ...continuation];
  let min = Infinity;
  let max = -Infinity;
  for (const s of allSeries) {
    for (const p of s) {
      const v = p.v ?? p;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  const range = max - min || 1;

  const x = (i) => pad + (i / (totalLen - 1)) * (W - pad * 2);
  const y = (v) => H - pad - ((v - min) / range) * (H - pad * 2);

  ctx.strokeStyle = "#2a3550";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, pad);
  ctx.lineTo(pad, H - pad);
  ctx.moveTo(pad, H - pad);
  ctx.lineTo(W - pad, H - pad);
  ctx.stroke();

  ctx.strokeStyle = "#7f8db0";
  ctx.lineWidth = 1;
  for (const pts of continuation) {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(x(p.i), y(p.v)) : ctx.lineTo(x(p.i), y(p.v))));
    ctx.stroke();
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(x(p.i), y(p.v), 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = "#4da3ff";
  ctx.lineWidth = 3;
  ctx.beginPath();
  data.current.path.forEach((v, i) => (i === 0 ? ctx.moveTo(x(i), y(v)) : ctx.lineTo(x(i), y(v))));
  ctx.stroke();

  const markX = x(windowSize - 1);
  ctx.strokeStyle = "#43507a";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(markX, pad);
  ctx.lineTo(markX, H - pad);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#8b95ab";
  ctx.font = "11px sans-serif";
  ctx.fillText("0 bar", pad, H - 8);
  ctx.fillText(`${totalLen - 1} bar`, W - pad - 34, H - 8);
  ctx.fillText("bugün", markX - 14, pad - 8);
}

let discoverySortKey = "score";

function renderDiscovery(data) {
  showEl($("discovery-results"));
  hideEl($("results"));

  const m = data.meta;
  const skippedNote =
    m.horizonsSkipped.length > 0
      ? ` Veri uzunluğu yetersiz olduğu için ${m.horizonsSkipped.map((h) => h.horizon + " mum").join(", ")} ufukları değerlendirilemedi.`
      : "";

  $("discovery-summary").innerHTML = esc(
    `Motor, ${m.bars} barlık veride ${m.totalTested} aday koşul × ufuk × hedef kombinasyonunu bağımsız olarak test etti. ` +
      `${m.validatedCount} tanesi tüm doğrulama adımlarını geçti; ${m.rejectedCount} tanesi doğrulanamadı. ` +
      `Tüm sonuçlar — başarılı ya da başarısız — aşağıdaki tabloda listelenir; hiçbir sonuç gizlenmez ve doğrulama filtreleri gevşetilmedi.` +
      (m.skippedRareTests > 0 ? ` Ayrıca ${m.skippedRareTests} kombinasyon, geçmişte temel olasılığı çok düşük olduğu için test edilemedi.` : "") +
      skippedNote
  );

  const list = $("discovery-list");
  if (data.results.length === 0) {
    list.innerHTML = `<div class="qa-item"><div class="qa-a">Test edilebilecek hiçbir kombinasyon bulunamadı. Daha uzun geçmiş veriyle tekrar deneyin.</div></div>`;
    $("discovery-table").innerHTML = "";
    return;
  }

  list.innerHTML = data.results
    .slice(0, 10)
    .map((o, idx) => discoveryCard(o, idx, m))
    .join("");

  discoverySortKey = "score";
  $("discovery-sort").value = "score";
  renderDiscoveryTable(data);
}

$("discovery-sort").addEventListener("change", (e) => {
  discoverySortKey = e.target.value;
  if (lastDiscovery) renderDiscoveryTable(lastDiscovery);
});

function sortDiscovery(data, key) {
  const arr = [...data.results];
  const cmp = {
    score: (a, b) => b.score - a.score,
    successRate: (a, b) => b.successRate - a.successRate,
    avgReturn: (a, b) => b.avgReturn - a.avgReturn,
    events: (a, b) => b.events - a.events,
  }[key];
  arr.sort(cmp || ((a, b) => b.score - a.score));
  return arr;
}

function renderDiscoveryTable(data) {
  const rows = sortDiscovery(data, discoverySortKey);
  const fmtCount = (o) =>
    THRESHOLD_KEYS.map((t) => `%${t}: ${o.thresholdCounts[t] ?? 0}`).join(" · ");
  let html =
    "<thead><tr><th>Araştırılan piyasa davranışı</th><th>Ufuk</th><th>Hedef</th><th>Gerçekleşme</th><th>Başarı</th><th>Normal koşul</th><th>Avantaj</th><th>Ort. Getiri</th><th>Ort. Maks. Düşüş</th><th>Eşik başına yükseliş sayısı</th><th>Durum</th><th>Red gerekçesi</th></tr></thead><tbody>";
  for (const o of rows) {
    const status = o.validated
      ? `<span class="badge badge-strong">${o.confidence === "strong" ? "Doğrulandı (yüksek güven)" : "Doğrulandı (orta güven)"}</span>`
      : `<span class="badge badge-rejected">Doğrulanmadı</span>`;
    html += `<tr class="${o.validated ? "" : "row-rejected"}">
      <td>${esc(o.conditionLabel)}</td>
      <td>${o.horizon} mum</td>
      <td>%${o.threshold}</td>
      <td>${o.events}</td>
      <td class="up">%${o.successRate.toFixed(1)}</td>
      <td>%${o.baselineRate.toFixed(1)}</td>
      <td>${o.lift.toFixed(1)}×</td>
      <td class="${o.avgReturn >= 0 ? "up" : "down"}">%${o.avgReturn.toFixed(1)}</td>
      <td class="down">%${o.avgMaxDrawdown.toFixed(1)}</td>
      <td>${fmtCount(o)}</td>
      <td>${status}</td>
      <td class="reason">${esc(o.rejectionReason ?? "—")}</td>
    </tr>`;
  }
  html += "</tbody>";
  $("discovery-table").innerHTML = html;
}

const THRESHOLD_KEYS = ["20", "40", "50", "100"];

function discoveryCard(o, idx, m) {
  const badge = o.validated
    ? o.confidence === "strong"
      ? `<span class="badge badge-strong">Doğrulandı · Yüksek güven</span>`
      : `<span class="badge badge-moderate">Doğrulandı · Orta güven</span>`
    : `<span class="badge badge-rejected">Doğrulanmadı — fırsat olarak sunulmuyor</span>`;

  const tc = THRESHOLD_KEYS.map((t) => `%${t} üzeri: ${o.thresholdCounts[t] ?? 0} dönem`).join(" · ");
  const advantage =
    `Bu koşulda hedefe ulaşma oranı %${o.successRate.toFixed(1)}, normal piyasa koşullarında %${o.baselineRate.toFixed(1)} — yani yaklaşık ${o.lift.toFixed(1)} kat. ` +
    `Ortalama getiri %${o.avgReturn.toFixed(1)} (normal: %${o.baselineAvgReturn.toFixed(1)}).`;
  const validation = o.validated
    ? `Tüm doğrulama kriterlerini geçti: walk-forward testi, istatistiksel anlamlılık (düzeltilmiş p=${o.qValue.toFixed(3)}) ve ekonomik avantaj. Örtüşen örnekler elendi, gelecek verisi hesaplara sızdırılmadı.`
    : `Red gerekçesi: ${o.rejectionReason ?? "kanıt yetersiz"}. Bu sonuç fırsat olarak sunulmuyor; yalnızca yapılan araştırmanın bir parçası olarak gösteriliyor.`;
  const durationLine =
    o.avgBarsToTarget !== null
      ? `Hedefe ulaşan hareketler ortalama ${Math.round(o.avgBarsToTarget)} mumda tamamlandı.`
      : "Hedefe ulaşan örnek yok.";

  return `<div class="qa-item discovery-card ${o.validated ? "" : "card-unvalidated"}">
    <div class="qa-q">${idx + 1}. ${esc(o.conditionLabel)} → sonraki ${o.horizon} mum içinde %${o.threshold} üzeri yükseliş ${badge}</div>
    <div class="qa-a">
      <b>Araştırılan davranış:</b> ${esc(o.conditionLabel)}; hedef, sonraki ${o.horizon} mum içinde %${o.threshold} üzeri yükseliş.<br/>
      <b>Geçmişte kaç kere:</b> ${o.events} kez.<br/>
      <b>Eşik başına yükseliş:</b> ${tc}.<br/>
      <b>Ortalama getiri:</b> %${o.avgReturn.toFixed(1)} (ufuk sonunda; normal koşulda %${o.baselineAvgReturn.toFixed(1)}).<br/>
      <b>Ortalama maksimum düşüş:</b> %${o.avgMaxDrawdown.toFixed(1)} (normal koşulda %${o.baselineAvgDrawdown.toFixed(1)}). ${durationLine}<br/>
      <b>Normal koşullara göre avantaj:</b> ${esc(advantage)}<br/>
      <b>Doğrulama:</b> ${esc(validation)}
    </div>
  </div>`;
}

function setBusy(btn, busy, text) {
  btn.disabled = busy;
  btn.textContent = text;
}
function showEl(el) { el.classList.remove("hidden"); }
function hideEl(el) { el.classList.add("hidden"); }
function showError(msg) { $("error").textContent = msg; showEl($("error")); }
function hideError() { hideEl($("error")); }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
