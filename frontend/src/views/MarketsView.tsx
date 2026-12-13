import { useMemo, useState } from "react";
import NumberFlow from "@number-flow/react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock,
  Info,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import type { MarketItem } from "../data/protocolData";
import {
  feeCeil,
  formatAda,
  formatDuration,
  quoteAmountCeil,
  sdaBumpedPrice,
  sdaDecayedPrice,
  truncateHash,
} from "../lib/sdaMath";
import { cn } from "../lib/cn";
import {
  AtomicSettlementStrip,
  type SettlementStage,
} from "../components/AtomicSettlementStrip";
import { SdaCurveChart } from "../components/SdaCurveChart";
import { Button } from "../components/ui/Button";
import { TokenBadge } from "../components/ui/TokenBadge";

type Props = {
  markets: MarketItem[];
  selectedMarketId: string;
  onSelectMarket: (id: string) => void;
  nowMs: number;
  feeBps: number;
  onBuyBond: (marketId: string, payoutQty: bigint) => void;
};

export function MarketsView({
  markets,
  selectedMarketId,
  onSelectMarket,
  nowMs,
  feeBps,
  onBuyBond,
}: Props) {
  const market =
    markets.find((m) => m.id === selectedMarketId) ?? markets[0];

  const [qtyInput, setQtyInput] = useState("250");
  const [settlementStage, setSettlementStage] =
    useState<SettlementStage>("idle");
  const [activeStepIndex, setActiveStepIndex] = useState(0);

  const parsedQty = useMemo(() => {
    const cleaned = qtyInput.replace(/[^0-9]/g, "");
    if (!cleaned) return 0n;
    try {
      return BigInt(cleaned);
    } catch {
      return 0n;
    }
  }, [qtyInput]);

  const maxAllowed =
    market.remainingCapacity < market.maxPayoutPerTx
      ? market.remainingCapacity
      : market.maxPayoutPerTx;

  const decayedPrice = sdaDecayedPrice(
    market.lastPrice,
    market.minPrice,
    market.decayPerSec,
    market.lastFillTimeMs,
    nowMs,
  );
  const currentPriceAda = Number(decayedPrice) / 1e12;
  const discountPct =
    ((market.spotRefAda - currentPriceAda) / market.spotRefAda) * 100;

  const grossLovelace = quoteAmountCeil(parsedQty, decayedPrice);
  const feeLovelace = feeCeil(grossLovelace, feeBps);
  const issuerNetLovelace = grossLovelace - feeLovelace;
  const bumpedPrice = sdaBumpedPrice(
    decayedPrice,
    market.maxPrice,
    market.bumpPerUnit,
    parsedQty,
  );
  const bumpedPriceAda = Number(bumpedPrice) / 1e12;

  const totalLiquidityRaisedAda = useMemo(
    () =>
      markets.reduce(
        (acc, m) => acc + Number(m.treasuryTotalRaisedLovelace) / 1e6,
        0,
      ),
    [markets],
  );

  const bestDiscount = useMemo(() => {
    return Math.max(
      ...markets.map((m) => {
        const p =
          Number(
            sdaDecayedPrice(
              m.lastPrice,
              m.minPrice,
              m.decayPerSec,
              m.lastFillTimeMs,
              nowMs,
            ),
          ) / 1e12;
        return ((m.spotRefAda - p) / m.spotRefAda) * 100;
      }),
    );
  }, [markets, nowMs]);

  const qtyError = useMemo(() => {
    if (qtyInput.trim() === "" || parsedQty === 0n) return null;
    if (parsedQty > maxAllowed) {
      return `Exceeds single-tx cap (${maxAllowed.toLocaleString()} ${market.payoutTicker})`;
    }
    return null;
  }, [qtyInput, parsedQty, maxAllowed, market.payoutTicker]);

  const canBuy =
    parsedQty > 0n &&
    parsedQty <= maxAllowed &&
    settlementStage !== "validating";

  function handleExecuteBond() {
    if (!canBuy) return;
    setSettlementStage("validating");
    setActiveStepIndex(0);

    // Choreographed 4-contract atomic settlement sequence (~600ms total)
    window.setTimeout(() => setActiveStepIndex(1), 150);
    window.setTimeout(() => setActiveStepIndex(2), 300);
    window.setTimeout(() => setActiveStepIndex(3), 450);
    window.setTimeout(() => {
      onBuyBond(market.id, parsedQty);
      setSettlementStage("confirmed");
      setActiveStepIndex(4);
      window.setTimeout(() => setSettlementStage("idle"), 2600);
    }, 620);
  }

  const capacityUsedPct =
    market.totalCapacity > 0n
      ? Number(
          ((market.totalCapacity - market.remainingCapacity) * 1000n) /
            market.totalCapacity,
        ) / 10
      : 0;

  const latestLiveTx = market.recentFills.find((f) => f.isOnChain)?.txHash;

  return (
    <div className="space-y-6">
      {/* Top Hero Header + Concise Institutional Metrics */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--hairline-strong)] bg-[var(--sand-surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--yield)]" />
            Oracle-free Sequential Dutch Auction · Cardano Preprod
          </div>
          <h1 className="mt-2.5 text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink-primary)] sm:text-[30px]">
            Bond Markets
          </h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--ink-secondary)]">
            Acquire discounted protocol tokens directly from treasuries. Every fill mints a transferable Receipt NFT backed by a zero-contention linear vesting UTxO.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-6">
          <div>
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              POL Raised
            </div>
            <div className="mt-0.5 flex items-baseline gap-1 font-semibold text-[var(--ink-primary)] text-lg sm:text-xl tabular">
              <NumberFlow
                value={totalLiquidityRaisedAda}
                format={{ maximumFractionDigits: 1 }}
              />
              <span className="text-xs font-medium text-[var(--ink-tertiary)]">
                ADA
              </span>
            </div>
          </div>
          <div className="sm:border-l sm:border-[var(--hairline)] sm:pl-6">
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              Best Discount
            </div>
            <div className="mt-0.5 flex items-baseline gap-0.5 font-semibold text-[var(--yield)] text-lg sm:text-xl tabular">
              <NumberFlow
                value={bestDiscount}
                format={{ maximumFractionDigits: 2 }}
                prefix="-"
                suffix="%"
              />
            </div>
          </div>
          <div className="col-span-2 border-t border-[var(--hairline)] pt-2.5 sm:col-span-1 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              Protocol Fee
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold text-[var(--ink-primary)] sm:text-xl tabular">
              {(feeBps / 100).toFixed(2)}%
            </div>
          </div>
        </div>
      </div>

      {/* Market Selector Strip */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {markets.map((m) => {
          const isSelected = m.id === market.id;
          const pScaled = sdaDecayedPrice(
            m.lastPrice,
            m.minPrice,
            m.decayPerSec,
            m.lastFillTimeMs,
            nowMs,
          );
          const pAda = Number(pScaled) / 1e12;
          const disc = ((m.spotRefAda - pAda) / m.spotRefAda) * 100;
          const remPct =
            m.totalCapacity > 0n
              ? Number((m.remainingCapacity * 100n) / m.totalCapacity)
              : 0;

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onSelectMarket(m.id);
                setSettlementStage("idle");
              }}
              className={cn(
                "pressable flex flex-col gap-3 rounded-2xl p-4 text-left cursor-pointer sm:flex-row sm:items-center sm:justify-between sm:gap-4",
                isSelected
                  ? "bg-[var(--sand-surface)] ring-[1.5px] ring-[var(--accent)] shadow-[0_4px_16px_-6px_rgba(29,78,216,0.16)]"
                  : "sand-card hover:bg-[var(--sand-surface-raised)] opacity-85 hover:opacity-100",
              )}
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <TokenBadge ticker={m.payoutTicker} size="lg" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--ink-primary)]">
                      {m.payoutTicker} / {m.quoteTicker}
                    </span>
                    {m.id === "sflux-ada-pol" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                        Live Preprod
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--ink-tertiary)]">
                    {m.protocolName}
                  </p>
                  <div className="mt-2 flex items-center gap-2 text-[11px] text-[var(--ink-secondary)] tabular">
                    <span>Vest {formatDuration(m.vestingDurationMs)}</span>
                    <span className="text-[var(--ink-muted)]">·</span>
                    <span>
                      {m.remainingCapacity.toLocaleString()} {m.payoutTicker} ({remPct}%)
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-between border-t border-[var(--hairline)] pt-2.5 sm:block sm:border-t-0 sm:pt-0 sm:text-right">
                <div className="font-mono text-base font-semibold text-[var(--ink-primary)] tabular">
                  {pAda.toFixed(4)}{" "}
                  <span className="text-xs font-normal text-[var(--ink-tertiary)]">
                    {m.quoteTicker}
                  </span>
                </div>
                <div
                  className={cn(
                    "mt-1 inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-xs font-medium tabular",
                    disc >= 0
                      ? "bg-[var(--yield-soft)] text-[var(--yield)]"
                      : "bg-[var(--danger-soft)] text-[var(--danger)]",
                  )}
                >
                  <TrendingDown className="h-3 w-3" />
                  {disc >= 0
                    ? `-${disc.toFixed(2)}% vs spot`
                    : `+${Math.abs(disc).toFixed(2)}%`}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main 12-Col Asymmetric Workspace: Left Curve + Fills (7 cols) | Right Sticky Order Ticket (5 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left Column: SDA Curve + Atomic Pipeline + Recent Fills */}
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <div className="sand-card p-5">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <TokenBadge ticker={market.payoutTicker} size="md" />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                      {market.payoutTicker} Sequential Dutch Auction
                    </h2>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ink-tertiary)]">
                    <span>Market ID {truncateHash(market.marketIdHex, 8, 6)}</span>
                    <span>·</span>
                    <span>
                      Decay -{(Number(market.decayPerSec) / 1e12).toFixed(4)} ADA/s
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
                  Current Clearing Price
                </div>
                <div className="mt-0.5 flex items-baseline justify-end gap-1.5 font-mono text-2xl font-semibold text-[var(--ink-primary)] tabular">
                  <NumberFlow
                    value={currentPriceAda}
                    format={{
                      minimumFractionDigits: 4,
                      maximumFractionDigits: 4,
                    }}
                  />
                  <span className="text-xs font-medium text-[var(--ink-tertiary)]">
                    {market.quoteTicker}
                  </span>
                </div>
              </div>
            </div>

            <SdaCurveChart
              market={market}
              nowMs={nowMs}
              previewPayoutQty={parsedQty}
            />

            {/* Capacity Progress Bar */}
            <div className="mt-5 border-t border-[var(--hairline)] pt-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="text-[var(--ink-secondary)]">
                  Market bond capacity utilized
                </span>
                <span className="font-mono font-medium text-[var(--ink-primary)] tabular">
                  {(market.totalCapacity - market.remainingCapacity).toLocaleString()} /{" "}
                  {market.totalCapacity.toLocaleString()} {market.payoutTicker} (
                  {capacityUsedPct.toFixed(1)}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--sand-inset)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                  style={{ width: `${Math.max(2, capacityUsedPct)}%` }}
                />
              </div>
            </div>
          </div>

          <AtomicSettlementStrip
            stage={settlementStage}
            activeStepIndex={activeStepIndex}
            lastTxHash={latestLiveTx}
          />

          {/* Recent On-Chain Fills */}
          <div className="sand-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--hairline)] px-5 py-3.5">
              <h3 className="text-[13px] font-semibold text-[var(--ink-primary)]">
                Recent Bond Fills
              </h3>
              <span className="font-mono text-[11px] text-[var(--ink-tertiary)] tabular">
                {market.recentFills.length} recorded
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--hairline)] text-[11px] font-medium text-[var(--ink-tertiary)]">
                    <th className="px-5 py-2.5 font-medium">Payout</th>
                    <th className="px-4 py-2.5 font-medium">Clearing Price</th>
                    <th className="px-4 py-2.5 font-medium">Quote Paid</th>
                    <th className="px-5 py-2.5 text-right font-medium">
                      Preprod Tx
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hairline)]">
                  {market.recentFills.map((fill, i) => (
                    <tr
                      key={`${fill.txHash}-${i}`}
                      className="transition-colors hover:bg-[var(--sand-inset)]/60"
                    >
                      <td className="px-5 py-3 font-mono font-medium text-[var(--ink-primary)] tabular">
                        {fill.payoutQty.toLocaleString()} {market.payoutTicker}
                      </td>
                      <td className="px-4 py-3 font-mono text-[var(--ink-secondary)] tabular">
                        {fill.priceAda.toFixed(4)} {market.quoteTicker}
                      </td>
                      <td className="px-4 py-3 font-mono text-[var(--ink-secondary)] tabular">
                        {(fill.payoutQty * fill.priceAda).toFixed(2)}{" "}
                        {market.quoteTicker}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {fill.isOnChain ? (
                          <a
                            href={`https://preprod.cardanoscan.io/transaction/${fill.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--accent)] hover:underline"
                          >
                            {truncateHash(fill.txHash, 8, 6)}
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-tertiary)]">
                            <span>{truncateHash(fill.txHash, 6, 4)}</span>
                            <span className="rounded bg-[var(--sand-inset)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]">
                              Simulated
                            </span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: Sticky Mercury × Morpho Bonding Order Ticket */}
        <div className="min-w-0 lg:sticky lg:top-20 lg:col-span-5">
          <div className="sand-card p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                  Buy {market.payoutTicker} Bond
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-tertiary)]">
                  Mints 1 transferable Receipt NFT + linear vesting schedule
                </p>
              </div>
              <span
                className={cn(
                  "rounded-lg px-2.5 py-1 font-mono text-xs font-semibold tabular",
                  discountPct >= 0
                    ? "bg-[var(--yield-soft)] text-[var(--yield)]"
                    : "bg-[var(--danger-soft)] text-[var(--danger)]",
                )}
              >
                {discountPct >= 0
                  ? `-${discountPct.toFixed(2)}%`
                  : `+${Math.abs(discountPct).toFixed(2)}%`}
              </span>
            </div>

            {/* Recessed Quantity Input */}
            <div className="mt-4 sand-inset-panel p-3.5">
              <div className="flex items-center justify-between text-xs text-[var(--ink-tertiary)]">
                <label htmlFor="bond-qty-input" className="font-medium">
                  Bond Payout Quantity
                </label>
                <span className="font-mono tabular">
                  Max tx: {maxAllowed.toLocaleString()} {market.payoutTicker}
                </span>
              </div>

              <div className="mt-2 flex items-center gap-3">
                <input
                  id="bond-qty-input"
                  type="text"
                  inputMode="numeric"
                  value={qtyInput}
                  onChange={(e) => setQtyInput(e.target.value)}
                  placeholder="0"
                  className="w-full bg-transparent font-mono text-2xl font-semibold text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)] tabular"
                />
                <div className="flex shrink-0 items-center gap-2 rounded-lg border border-[var(--hairline)] bg-[var(--sand-surface)] px-2.5 py-1.5">
                  <TokenBadge ticker={market.payoutTicker} size="sm" />
                  <span className="text-xs font-semibold text-[var(--ink-primary)]">
                    {market.payoutTicker}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {[50n, 250n, 1000n, maxAllowed].map((preset, idx) => {
                  const capped = preset > maxAllowed ? maxAllowed : preset;
                  const label = idx === 3 ? "Max" : capped.toLocaleString();
                  const isActive = parsedQty === capped;
                  return (
                    <button
                      key={`${label}-${idx}`}
                      type="button"
                      onClick={() => setQtyInput(capped.toString())}
                      className={cn(
                        "pressable rounded-md px-2.5 py-1 font-mono text-[11px] font-medium cursor-pointer",
                        isActive
                          ? "bg-[var(--ink-primary)] text-[var(--sand-surface)]"
                          : "bg-[var(--sand-surface)] text-[var(--ink-secondary)] border border-[var(--hairline)] hover:border-[var(--hairline-strong)]",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {qtyError && (
              <p className="mt-2 text-xs font-medium text-[var(--danger)]">
                {qtyError}
              </p>
            )}

            {/* Live Quote Breakdown */}
            <div className="mt-4 space-y-2.5 rounded-xl border border-[var(--hairline)] p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--ink-secondary)]">
                  You pay (ceiling quote)
                </span>
                <span className="font-mono text-sm font-semibold text-[var(--ink-primary)] tabular">
                  <NumberFlow
                    value={Number(grossLovelace) / 1e6}
                    format={{
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }}
                  />{" "}
                  {market.quoteTicker}
                </span>
              </div>

              <div className="h-px bg-[var(--hairline)]" />

              <div className="flex items-center justify-between text-[var(--ink-secondary)]">
                <span>Spot value equivalent</span>
                <span className="font-mono tabular">
                  {(Number(parsedQty) * market.spotRefAda).toFixed(2)}{" "}
                  {market.quoteTicker}
                </span>
              </div>

              <div className="flex items-center justify-between text-[var(--ink-secondary)]">
                <span>
                  Protocol fee ({(feeBps / 100).toFixed(2)}% ceil)
                </span>
                <span className="font-mono tabular">
                  {formatAda(feeLovelace, 4)} {market.quoteTicker}
                </span>
              </div>

              <div className="flex items-center justify-between text-[var(--ink-secondary)]">
                <span>Net POL to {market.treasuryWalletName}</span>
                <span className="font-mono font-medium text-[var(--ink-primary)] tabular">
                  {formatAda(issuerNetLovelace, 4)} {market.quoteTicker}
                </span>
              </div>

              <div className="flex items-center justify-between text-[var(--ink-secondary)]">
                <span>Post-fill auction price</span>
                <span className="font-mono tabular">
                  {bumpedPriceAda.toFixed(4)} {market.quoteTicker}
                </span>
              </div>

              <div className="flex items-center justify-between text-[var(--ink-secondary)]">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-[var(--ink-tertiary)]" />
                  Linear vesting stream
                </span>
                <span className="font-mono font-medium text-[var(--ink-primary)] tabular">
                  {formatDuration(market.vestingDurationMs)}
                </span>
              </div>
            </div>

            {/* Anti-splitting note */}
            <div className="mt-3 flex items-start gap-2 rounded-xl bg-[var(--sand-inset)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--ink-tertiary)]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span>
                Ceiling math &amp; deterministic per-unit bump eliminate order-splitting arbitrage. Your Receipt NFT can be sold anytime on the Secondary OTC desk before maturity.
              </span>
            </div>

            {/* Primary CTA */}
            <div className="mt-4">
              <Button
                variant={settlementStage === "confirmed" ? "yield" : "primary"}
                size="lg"
                className="w-full"
                disabled={!canBuy}
                loading={settlementStage === "validating"}
                onClick={handleExecuteBond}
              >
                {settlementStage === "confirmed" ? (
                  <>
                    <Check className="h-4 w-4" />
                    Bond Minted · Receipt NFT Added to Portfolio
                  </>
                ) : settlementStage === "validating" ? (
                  <>Validating 4 Plutus V3 Contracts...</>
                ) : (
                  <>
                    Buy {parsedQty > 0n ? parsedQty.toLocaleString() : "0"}{" "}
                    {market.payoutTicker} Bond
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </div>

            <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--ink-tertiary)]">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--yield)]" />
                Zero-oracle Plutus V3
              </span>
              <span className="font-mono">Validity window ≤ 300s</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
