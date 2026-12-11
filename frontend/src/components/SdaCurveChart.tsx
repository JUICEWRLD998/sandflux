import { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MarketItem } from "../data/protocolData";
import { sdaBumpedPrice, sdaDecayedPrice } from "../lib/sdaMath";

type Props = {
  market: MarketItem;
  nowMs: number;
  previewPayoutQty: bigint;
};

type CurvePoint = {
  offsetMin: number;
  label: string;
  priceAda: number;
  discountPct: number;
  isNow: boolean;
  isPostFill: boolean;
};

export function SdaCurveChart({ market, nowMs, previewPayoutQty }: Props) {
  const { points, currentPriceAda, bumpedPriceAda, minAda, maxAda, yDomain } =
    useMemo(() => {
      const decayedNow = sdaDecayedPrice(
        market.lastPrice,
        market.minPrice,
        market.decayPerSec,
        market.lastFillTimeMs,
        nowMs,
      );
      const bumpedNow = sdaBumpedPrice(
        decayedNow,
        market.maxPrice,
        market.bumpPerUnit,
        previewPayoutQty,
      );

      const curAda = Number(decayedNow) / 1e12;
      const bmpAda = Number(bumpedNow) / 1e12;
      const mnAda = Number(market.minPrice) / 1e12;
      const mxAda = Number(market.maxPrice) / 1e12;

      const pts: CurvePoint[] = [];
      // Build curve from -6m (since last fill) to +18m forward projection
      for (let m = -4; m <= 18; m += 1) {
        const sampleMs = nowMs + m * 60_000;
        const pScaled = sdaDecayedPrice(
          market.lastPrice,
          market.minPrice,
          market.decayPerSec,
          market.lastFillTimeMs,
          sampleMs,
        );
        const pAda = Number(pScaled) / 1e12;
        const disc = ((market.spotRefAda - pAda) / market.spotRefAda) * 100;
        pts.push({
          offsetMin: m,
          label: m === 0 ? "Now" : m > 0 ? `+${m}m` : `${m}m`,
          priceAda: Number(pAda.toFixed(4)),
          discountPct: Number(disc.toFixed(2)),
          isNow: m === 0,
          isPostFill: false,
        });
      }

      const allVals = [
        ...pts.map((p) => p.priceAda),
        market.spotRefAda,
        mnAda,
        bmpAda,
      ];
      const lo = Math.max(0, Math.min(...allVals) * 0.9);
      const hi = Math.max(...allVals) * 1.08;

      return {
        points: pts,
        currentPriceAda: Number(curAda.toFixed(4)),
        bumpedPriceAda: Number(bmpAda.toFixed(4)),
        minAda: Number(mnAda.toFixed(4)),
        maxAda: Number(mxAda.toFixed(4)),
        yDomain: [Number(lo.toFixed(3)), Number(hi.toFixed(3))] as [
          number,
          number,
        ],
      };
    }, [market, nowMs, previewPayoutQty]);

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-tertiary)]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
            SDA clearing curve
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[1.5px] w-3.5 border-t border-dashed border-[var(--yield)]" />
            Spot ref ({market.spotRefAda.toFixed(2)} {market.quoteTicker})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[1.5px] w-3.5 border-t border-dashed border-[var(--ink-muted)]" />
            Floor ({minAda.toFixed(2)}) · Cap ({maxAda.toFixed(2)})
          </span>
        </div>
        {previewPayoutQty > 0n && bumpedPriceAda > currentPriceAda && (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--vesting-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--vesting)] tabular">
            Post-fill bump: {bumpedPriceAda.toFixed(4)} {market.quoteTicker}
          </span>
        )}
      </div>

      <div className="h-[250px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={points}
            margin={{ top: 10, right: 12, left: -8, bottom: 2 }}
          >
            <defs>
              <linearGradient id="sdaAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--accent)"
                  stopOpacity={0.16}
                />
                <stop
                  offset="100%"
                  stopColor="var(--accent)"
                  stopOpacity={0.01}
                />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="var(--chart-grid)"
              strokeDasharray="3 3"
              vertical={false}
            />

            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: "var(--chart-axis)" }}
              axisLine={{ stroke: "var(--hairline)" }}
              tickLine={false}
              interval={2}
            />
            <YAxis
              domain={yDomain}
              tick={{ fontSize: 11, fill: "var(--chart-axis)" }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: number) => `${v.toFixed(2)}`}
              width={46}
            />

            <Tooltip
              cursor={{
                stroke: "var(--hairline-strong)",
                strokeWidth: 1,
                strokeDasharray: "3 3",
              }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as CurvePoint;
                return (
                  <div className="rounded-xl border border-[var(--hairline-strong)] bg-[var(--sand-surface-raised)] px-3 py-2.5 shadow-lg">
                    <div className="mb-1 flex items-center justify-between gap-4 text-[11px] text-[var(--ink-tertiary)]">
                      <span>Time horizon</span>
                      <span className="font-mono font-medium text-[var(--ink-primary)]">
                        {d.label}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-xs text-[var(--ink-secondary)]">
                        Unit price
                      </span>
                      <span className="font-mono text-sm font-semibold text-[var(--ink-primary)] tabular">
                        {d.priceAda.toFixed(4)} {market.quoteTicker}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-baseline justify-between gap-4">
                      <span className="text-xs text-[var(--ink-secondary)]">
                        vs Spot
                      </span>
                      <span
                        className={`font-mono text-xs font-medium tabular ${
                          d.discountPct >= 0
                            ? "text-[var(--yield)]"
                            : "text-[var(--danger)]"
                        }`}
                      >
                        {d.discountPct >= 0
                          ? `-${d.discountPct.toFixed(2)}% discount`
                          : `+${Math.abs(d.discountPct).toFixed(2)}% premium`}
                      </span>
                    </div>
                  </div>
                );
              }}
            />

            <ReferenceLine
              y={market.spotRefAda}
              stroke="var(--yield)"
              strokeDasharray="4 4"
              strokeWidth={1.25}
            />
            <ReferenceLine
              y={minAda}
              stroke="var(--ink-muted)"
              strokeDasharray="3 4"
              strokeWidth={1}
            />

            <Area
              type="monotone"
              dataKey="priceAda"
              stroke="var(--accent)"
              strokeWidth={2}
              fill="url(#sdaAreaFill)"
              isAnimationActive={false}
              activeDot={{
                r: 4.5,
                fill: "var(--accent)",
                stroke: "var(--sand-surface)",
                strokeWidth: 2,
              }}
            />

            <ReferenceDot
              x="Now"
              y={currentPriceAda}
              r={5}
              fill="var(--accent)"
              stroke="var(--sand-surface)"
              strokeWidth={2.5}
            />

            {previewPayoutQty > 0n && bumpedPriceAda > currentPriceAda && (
              <ReferenceDot
                x="Now"
                y={bumpedPriceAda}
                r={4}
                fill="var(--vesting)"
                stroke="var(--sand-surface)"
                strokeWidth={2}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
