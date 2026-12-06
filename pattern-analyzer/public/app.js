const $ = (id) => document.getElementById(id);

let lastAnalysis = null;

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

function render(data) {
  showEl($("results"));

  const pct = (v, digits = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;
  const cls = (v) => (v >= 0 ? "up" : "down");

  $("current-info").innerHTML = `
    <div class="card"><div class="label">Veri Aralığı</div><div class="value">${esc(data.meta.firstDate)} → ${esc(data.meta.lastDate)}</div></div>
    <div class="card"><div class="label">Bar Sayısı</div><div class="value">${data.meta.bars}</div></div>
    <div class="card"><div class="label">Güncel Pencere</div><div class="value">${esc(data.current.startDate)} → ${esc(data.current.endDate)}</div></div>
    <div class="card"><div class="label">Son Kapanış</div><div class="value">${data.current.lastClose}</div></div>
    <div class="card"><div class="label">Pencere Getirisi</div><div class="value ${cls(data.current.path.at(-1))}">${pct(data.current.path.at(-1))}</div></div>
  `;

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

  let statsHtml = "<thead><tr><th>Ufuk</th><th>Örnek</th><th>Yukarı %</th><th>Aşağı %</th><th>Ort. Yükseliş</th><th>Ort. Düşüş</th><th>Ort. MFE</th><th>Ort. MAE</th><th>En İyi</th><th>En Kötü</th><th>Edge (Bekl. Değer)</th></tr></thead><tbody>";
  for (const s of data.stats) {
    statsHtml += `<tr>
      <td>${s.horizon} bar</td>
      <td>${s.samples}</td>
      <td class="up">${s.upProbability.toFixed(1)}%</td>
      <td class="down">${s.downProbability.toFixed(1)}%</td>
      <td class="up">${pct(s.avgUpMove)}</td>
      <td class="down">${pct(s.avgDownMove)}</td>
      <td class="up">${pct(s.avgMfe)}</td>
      <td class="down">${pct(s.avgMae)}</td>
      <td class="up">${pct(s.bestCase)}</td>
      <td class="down">${pct(s.worstCase)}</td>
      <td class="${cls(s.expectancy)}">${pct(s.expectancy, 3)}</td>
    </tr>`;
  }
  statsHtml += "</tbody>";
  $("stats-table").innerHTML = statsHtml;

  drawChart(data);
}

function drawChart(data) {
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

function setBusy(btn, busy, text) {
  btn.disabled = busy;
  btn.textContent = text;
}
function showEl(el) { el.classList.remove("hidden"); }
function hideEl(el) { el.classList.add("hidden"); }
function showError(msg) { $("error").textContent = msg; showEl($("error")); }
function hideError() { hideEl($("error")); }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
