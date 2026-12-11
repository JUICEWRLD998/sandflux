/**
 * Live Sequential Dutch Auction (SDA) price decay & post-fill bump SVG chart.
 * Built strictly to `data-terminal` rules: hairline gridlines, real scales &
 * time axis, single amber data hue, dashed bump projection for selected size.
 */

import { useMemo } from "react";
import type { MarketItem } from "../data/protocolData";
import { sdaBumpedPrice, sdaDecayedPrice } from "../lib/sdaMath";

type Props = {
  market: MarketItem;
  nowMs: number;
  selectedPayoutQty: bigint;
};

export function SdaChart({ market, nowMs, selectedPayoutQty }: Props) {
  const width = 760;
  const height = 250;
  const pad = { top: 18, right: 64, bottom: 32, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const data = useMemo(() => {
    const minAda = Number(market.minPrice) / 1e12;
    const maxAda = Number(market.maxPrice) / 1e12;
    const yMin = Math.max(0, minAda * 0.88);
    const yMax = Math.max(maxAda * 1.05, market.spotRefAda * 1.12);

    // X axis spans [-1800s .. +900s] relative to `nowMs` (30m history + 15m projection)
    const xStartSec = -1800;
    const xEndSec = 900;
    const xSpan = xEndSec - xStartSec;

    const toX = (sec: number) =>
      pad.left + ((sec - xStartSec) / xSpan) * plotW;
    const toY = (ada: number) =>
      pad.top + (1 - (ada - yMin) / (yMax - yMin)) * plotH;

    // Build historical segmented line from recentFills up to `now`
    const currentDecayed = sdaDecayedPrice(
      market.lastPrice,
      market.minPrice,
      market.decayPerSec,
      market.lastFillTimeMs,
      nowMs,
    );
    const currentAda = Number(currentDecayed) / 1e12;

    const histPoints: Array<{ x: number; y: number }> = [];
    const sortedFills = [...market.recentFills].sort(
      (a, b) => a.timeOffsetSec - b.timeOffsetSec,
    );
    for (let i = 0; i < sortedFills.length; i++) {
      const f = sortedFills[i];
      if (i > 0) {
        // Show pre-fill decayed point just before each historical fill bump
        const prev = sortedFills[i - 1];
        const dt = f.timeOffsetSec - prev.timeOffsetSec;
        const decayAda = (Number(market.decayPerSec) / 1e12) * dt;
        const preAda = Math.max(minAda, prev.priceAda - decayAda);
        histPoints.push({ x: toX(f.timeOffsetSec - 1), y: toY(preAda) });
      }
      histPoints.push({ x: toX(f.timeOffsetSec), y: toY(f.priceAda) });
    }
    histPoints.push({ x: toX(0), y: toY(currentAda) });

    // Future decay curve if no fill occurs (0s -> +900s)
    const futureDecayPoints: Array<{ x: number; y: number }> = [];
    for (let s = 0; s <= xEndSec; s += 60) {
      const p = sdaDecayedPrice(
        market.lastPrice,
        market.minPrice,
        market.decayPerSec,
        market.lastFillTimeMs,
        nowMs + s * 1000,
      );
      futureDecayPoints.push({ x: toX(s), y: toY(Number(p) / 1e12) });
    }

    // Simulated post-fill bump curve for `selectedPayoutQty`
    const bumped = sdaBumpedPrice(
      currentDecayed,
      market.maxPrice,
      market.bumpPerUnit,
      selectedPayoutQty > 0n ? selectedPayoutQty : 1n,
    );
    const bumpedAda = Number(bumped) / 1e12;
    const bumpedPoints: Array<{ x: number; y: number }> = [
      { x: toX(0), y: toY(currentAda) },
      { x: toX(5), y: toY(bumpedAda) },
    ];
    for (let s = 60; s <= xEndSec; s += 60) {
      const p = sdaDecayedPrice(
        bumped,
        market.minPrice,
        market.decayPerSec,
        nowMs,
        nowMs + s * 1000,
      );
      bumpedPoints.push({ x: toX(s), y: toY(Number(p) / 1e12) });
    }

    const toPath = (pts: Array<{ x: number; y: number }>) =>
      pts
        .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(" ");

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const val = yMin + t * (yMax - yMin);
      return { val, y: toY(val) };
    });

    const xTicks = [
      { sec: -1800, label: "-30m" },
      { sec: -1200, label: "-20m" },
      { sec: -600, label: "-10m" },
      { sec: 0, label: "Now" },
      { sec: 300, label: "+5m" },
      { sec: 600, label: "+10m" },
      { sec: 900, label: "+15m" },
    ];

    return {
      minAda,
      currentAda,
      bumpedAda,
      histPath: toPath(histPoints),
      futureDecayPath: toPath(futureDecayPoints),
      bumpedPath: toPath(bumpedPoints),
      nowX: toX(0),
      nowY: toY(currentAda),
      bumpedY: toY(bumpedAda),
      floorY: toY(minAda),
      spotY: toY(market.spotRefAda),
      fillDots: sortedFills.map((f) => ({
        x: toX(f.timeOffsetSec),
        y: toY(f.priceAda),
        qty: f.payoutQty,
      })),
      yTicks,
      xTicks: xTicks.map((t) => ({ ...t, x: toX(t.sec) })),
    };
  }, [market, nowMs, selectedPayoutQty, plotW, plotH]);

  return (
    <div style={{ width: "100%" }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label={`Sequential Dutch Auction price curve for ${market.payoutTicker}`}
      >
        {/* Hairline Y gridlines */}
        {data.yTicks.map((t, i) => (
          <g key={i}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={t.y}
              y2={t.y}
              stroke="#1f1f23"
              strokeWidth="1"
            />
            <text
              x={pad.left - 8}
              y={t.y + 3.5}
              textAnchor="end"
              fill="#8a8c92"
              fontSize="10.5"
              fontFamily="IBM Plex Mono, monospace"
            >
              {t.val.toFixed(2)}
            </text>
          </g>
        ))}

        {/* Spot reference rule */}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={data.spotY}
          y2={data.spotY}
          stroke="#44a282"
          strokeOpacity="0.45"
          strokeDasharray="3 4"
          strokeWidth="1"
        />
        <text
          x={width - pad.right + 6}
          y={data.spotY + 3.5}
          fill="#5fc39c"
          fontSize="10"
          fontFamily="IBM Plex Mono, monospace"
        >
          Spot {market.spotRefAda.toFixed(2)}
        </text>

        {/* Floor price rule */}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={data.floorY}
          y2={data.floorY}
          stroke="#3a3a3e"
          strokeDasharray="2 3"
          strokeWidth="1"
        />
        <text
          x={width - pad.right + 6}
          y={data.floorY + 3.5}
          fill="#8a8c92"
          fontSize="10"
          fontFamily="IBM Plex Mono, monospace"
        >
          Floor {data.minAda.toFixed(2)}
        </text>

        {/* Vertical "Now" boundary */}
        <line
          x1={data.nowX}
          x2={data.nowX}
          y1={pad.top}
          y2={height - pad.bottom}
          stroke="#2d2d33"
          strokeWidth="1"
        />

        {/* Projected decay without fill */}
        <path
          d={data.futureDecayPath}
          fill="none"
          stroke="#6f7178"
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />

        {/* Simulated post-fill bump path for user's selected bond size */}
        {selectedPayoutQty > 0n && (
          <path
            d={data.bumpedPath}
            fill="none"
            stroke="#e59a3c"
            strokeOpacity="0.65"
            strokeWidth="1.4"
            strokeDasharray="3 3"
          />
        )}

        {/* Historical & live SDA curve (signature amber hue) */}
        <path
          d={data.histPath}
          fill="none"
          stroke="#e59a3c"
          strokeWidth="2"
        />

        {/* Historical fill points */}
        {data.fillDots.map((d, idx) => (
          <circle
            key={idx}
            cx={d.x}
            cy={d.y}
            r="3"
            fill="#131217"
            stroke="#e59a3c"
            strokeWidth="1.5"
          />
        ))}

        {/* Live current price marker */}
        <circle cx={data.nowX} cy={data.nowY} r="4.5" fill="#e59a3c" />
        <text
          x={data.nowX + 8}
          y={data.nowY - 8}
          fill="#ffffff"
          fontSize="11"
          fontWeight="600"
          fontFamily="IBM Plex Mono, monospace"
        >
          {data.currentAda.toFixed(4)} ADA
        </text>

        {/* X axis labels */}
        {data.xTicks.map((t, i) => (
          <text
            key={i}
            x={t.x}
            y={height - 10}
            textAnchor="middle"
            fill={t.sec === 0 ? "#ffffff" : "#8a8c92"}
            fontSize="10.5"
            fontFamily="IBM Plex Mono, monospace"
          >
            {t.label}
          </text>
        ))}
      </svg>

      {/* Inline legend matching exact chart marks */}
      <div
        style={{
          display: "flex",
          gap: "18px",
          flexWrap: "wrap",
          paddingTop: "8px",
          borderTop: "1px solid var(--rule)",
          fontSize: "11.5px",
          color: "var(--muted)",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 14, height: 2, background: "#e59a3c" }} />
          Live SDA decay
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span
            style={{
              width: 14,
              height: 0,
              borderTop: "1.5px dashed rgba(229,154,60,0.7)",
            }}
          />
          Post-fill bump ({selectedPayoutQty.toString()} {market.payoutTicker} →{" "}
          <span className="mono" style={{ color: "var(--text)" }}>
            {data.bumpedAda.toFixed(4)} ADA
          </span>
          )
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span
            style={{
              width: 14,
              height: 0,
              borderTop: "1.5px dashed #44a282",
            }}
          />
          Reference spot
        </span>
      </div>
    </div>
  );
}
