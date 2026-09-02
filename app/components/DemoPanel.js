"use client";

import { useState } from "react";

const SAMPLE_PAYLOAD = {
  symbol: "THYAO",
  timeframe: "1D",
  price: 285.5,
  ema20: 280.1,
  ema50: 275.3,
  ema200: 260.0,
  rsi: 58.2,
  volume_status: "Yüksek",
  signal: "Alım",
  trend: "Yükseliş",
};

const SAMPLE_ANALYSIS = {
  hisse: "THYAO",
  timeframe: "1D",
  karar: "AL",
  gerekce:
    "Fiyat EMA20 ve EMA50 üzerinde. EMA'lar golden cross yapısında. RSI 58 — aşırı alım bölgesinde değil. Hacim yüksek, trend yükseliş yönünde.",
  giris: "283.00 – 286.50",
  stop: "276.80",
  hedefler: ["295.00", "308.50", "320.00"],
  risk: "Kısa vadede BIST genelinde volatilite artabilir. Stop seviyesine sadık kalın.",
};

const RECENT_ALERTS = [
  { symbol: "THYAO", karar: "AL", time: "14:32" },
  { symbol: "ASELS", karar: "BEKLE", time: "13:15" },
  { symbol: "GARAN", karar: "ALMA", time: "11:48" },
  { symbol: "SISE", karar: "AL", time: "10:22" },
];

function KararBadge({ karar }) {
  const colors = {
    AL: { bg: "#0d3320", border: "#22c55e", text: "#4ade80" },
    BEKLE: { bg: "#332b0d", border: "#eab308", text: "#facc15" },
    ALMA: { bg: "#331414", border: "#ef4444", text: "#f87171" },
  };
  const c = colors[karar] || colors.BEKLE;
  return (
    <span
      style={{
        background: c.bg,
        border: `1px solid ${c.border}`,
        color: c.text,
        padding: "6px 16px",
        borderRadius: 8,
        fontWeight: 700,
        fontSize: 18,
        letterSpacing: 1,
      }}
    >
      {karar}
    </span>
  );
}

export default function DemoPanel() {
  const [loading, setLoading] = useState(false);
  const [showResult, setShowResult] = useState(true);
  const [telegramSent, setTelegramSent] = useState(true);
  const [pulse, setPulse] = useState(false);

  async function triggerDemo() {
    setShowResult(false);
    setTelegramSent(false);
    setLoading(true);
    setPulse(true);

    await new Promise((r) => setTimeout(r, 1800));

    setLoading(false);
    setShowResult(true);
    setTelegramSent(true);
    setTimeout(() => setPulse(false), 600);
  }

  return (
    <div style={{ minHeight: "100vh", background: "linear-gradient(135deg, #0a0e17 0%, #111827 50%, #0f172a 100%)" }}>
      {/* Header */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "20px 32px",
          borderBottom: "1px solid #1e293b",
          background: "rgba(15,23,42,0.8)",
          backdropFilter: "blur(12px)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              background: "linear-gradient(135deg, #3b82f6, #8b5cf6)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 20,
            }}
          >
            📊
          </div>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 700 }}>BIST AI Analyzer</h1>
            <p style={{ fontSize: 13, color: "#64748b" }}>TradingView → OpenAI → Telegram</p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: "#22c55e",
                boxShadow: pulse ? "0 0 12px #22c55e" : "0 0 6px #22c55e",
                transition: "box-shadow 0.3s",
              }}
            />
            <span style={{ fontSize: 14, color: "#94a3b8" }}>Sistem Aktif</span>
          </div>
          <button
            onClick={triggerDemo}
            disabled={loading}
            style={{
              background: loading ? "#334155" : "linear-gradient(135deg, #3b82f6, #6366f1)",
              color: "#fff",
              border: "none",
              padding: "12px 24px",
              borderRadius: 10,
              fontWeight: 600,
              fontSize: 14,
              cursor: loading ? "wait" : "pointer",
              boxShadow: "0 4px 20px rgba(59,130,246,0.3)",
            }}
          >
            {loading ? "⏳ Analiz ediliyor..." : "🔔 Demo Alarm Tetikle"}
          </button>
        </div>
      </header>

      {/* Main grid */}
      <main style={{ padding: 24, display: "grid", gridTemplateColumns: "1fr 1.2fr 1fr", gap: 20, maxWidth: 1400, margin: "0 auto" }}>
        {/* TradingView */}
        <Card title="📡 TradingView Webhook" subtitle="Gelen alarm verisi">
          <pre
            style={{
              background: "#0f172a",
              border: "1px solid #1e293b",
              borderRadius: 8,
              padding: 16,
              fontSize: 12,
              lineHeight: 1.6,
              color: "#94a3b8",
              overflow: "auto",
            }}
          >
            {JSON.stringify(SAMPLE_PAYLOAD, null, 2)}
          </pre>
          <StatusRow label="Endpoint" value="/api/tradingview-webhook" ok />
          <StatusRow label="Durum" value={loading ? "İşleniyor..." : "Bağlı"} ok={!loading} />
        </Card>

        {/* AI Analysis */}
        <Card title="🤖 OpenAI Analiz" subtitle="gpt-4o-mini">
          {loading ? (
            <div style={{ textAlign: "center", padding: "48px 0", color: "#64748b" }}>
              <div style={{ fontSize: 32, marginBottom: 12 }}>⚡</div>
              <p>Teknik veriler analiz ediliyor...</p>
            </div>
          ) : showResult ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 28, fontWeight: 700 }}>{SAMPLE_ANALYSIS.hisse}</div>
                  <div style={{ color: "#64748b", fontSize: 14 }}>{SAMPLE_ANALYSIS.timeframe}</div>
                </div>
                <KararBadge karar={SAMPLE_ANALYSIS.karar} />
              </div>

              <Field label="Teknik Gerekçe" value={SAMPLE_ANALYSIS.gerekce} />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <Field label="Giriş" value={SAMPLE_ANALYSIS.giris} highlight />
                <Field label="Stop" value={SAMPLE_ANALYSIS.stop} danger />
              </div>
              <Field label="Hedefler" value={SAMPLE_ANALYSIS.hedefler.join(" → ")} highlight />
              <Field label="Risk" value={SAMPLE_ANALYSIS.risk} />
            </div>
          ) : null}
        </Card>

        {/* Telegram */}
        <Card title="✈️ Telegram Bildirimi" subtitle="Anlık mesaj">
          <div
            style={{
              background: "#0f172a",
              border: "1px solid #1e293b",
              borderRadius: 12,
              padding: 16,
              fontSize: 13,
              lineHeight: 1.7,
              opacity: telegramSent ? 1 : 0.3,
              transition: "opacity 0.5s",
            }}
          >
            {telegramSent && !loading ? (
              <>
                <div style={{ color: "#3b82f6", fontWeight: 600, marginBottom: 8 }}>BIST AI Bot</div>
                <div style={{ color: "#cbd5e1" }}>
                  <strong>Hisse:</strong> {SAMPLE_ANALYSIS.hisse}
                  <br />
                  <strong>Zaman dilimi:</strong> {SAMPLE_ANALYSIS.timeframe}
                  <br />
                  <strong>Karar:</strong> <span style={{ color: "#4ade80" }}>{SAMPLE_ANALYSIS.karar}</span>
                  <br />
                  <strong>Giriş:</strong> {SAMPLE_ANALYSIS.giris}
                  <br />
                  <strong>Stop:</strong> {SAMPLE_ANALYSIS.stop}
                  <br />
                  <strong>Hedefler:</strong> {SAMPLE_ANALYSIS.hedefler.join(", ")}
                </div>
                <div style={{ marginTop: 12, fontSize: 11, color: "#475569", textAlign: "right" }}>
                  ✓✓ 14:32
                </div>
              </>
            ) : (
              <div style={{ color: "#475569", textAlign: "center", padding: 24 }}>Mesaj bekleniyor...</div>
            )}
          </div>
          <StatusRow label="Bot" value="BIST AI Bot" ok />
          <StatusRow label="Gönderim" value={telegramSent && !loading ? "Başarılı ✓" : "Bekliyor"} ok={telegramSent && !loading} />
        </Card>
      </main>

      {/* Recent alerts */}
      <section style={{ padding: "0 24px 32px", maxWidth: 1400, margin: "0 auto" }}>
        <Card title="📋 Son Alarmlar" subtitle="Bugün">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
            {RECENT_ALERTS.map((a) => (
              <div
                key={a.symbol}
                style={{
                  background: "#0f172a",
                  border: "1px solid #1e293b",
                  borderRadius: 10,
                  padding: "14px 16px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{a.symbol}</div>
                  <div style={{ fontSize: 12, color: "#64748b" }}>{a.time}</div>
                </div>
                <KararBadge karar={a.karar} />
              </div>
            ))}
          </div>
        </Card>
      </section>

      {/* Footer */}
      <footer style={{ textAlign: "center", padding: 16, color: "#334155", fontSize: 12, borderTop: "1px solid #1e293b" }}>
        TradingView Webhook • OpenAI GPT-4o-mini • Telegram Bot API • Vercel
      </footer>
    </div>
  );
}

function Card({ title, subtitle, children }) {
  return (
    <div
      style={{
        background: "rgba(30,41,59,0.5)",
        border: "1px solid #1e293b",
        borderRadius: 16,
        padding: 20,
        backdropFilter: "blur(8px)",
      }}
    >
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 16, fontWeight: 600 }}>{title}</h2>
        <p style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{subtitle}</p>
      </div>
      {children}
    </div>
  );
}

function Field({ label, value, highlight, danger }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.5 }}>
        {label}
      </div>
      <div
        style={{
          fontSize: 14,
          color: danger ? "#f87171" : highlight ? "#60a5fa" : "#cbd5e1",
          lineHeight: 1.5,
        }}
      >
        {value}
      </div>
    </div>
  );
}

function StatusRow({ label, value, ok }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        marginTop: 12,
        padding: "8px 12px",
        background: "#0f172a",
        borderRadius: 8,
        fontSize: 13,
      }}
    >
      <span style={{ color: "#64748b" }}>{label}</span>
      <span style={{ color: ok ? "#4ade80" : "#facc15", fontWeight: 500 }}>{value}</span>
    </div>
  );
}
