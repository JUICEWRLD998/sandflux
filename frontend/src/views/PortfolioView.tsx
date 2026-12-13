import { useMemo, useState } from "react";
import NumberFlow from "@number-flow/react";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  Tag,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import type { ReceiptBond } from "../data/protocolData";
import { formatDuration, truncateHash, vestedQuantity } from "../lib/sdaMath";
import { Button } from "../components/ui/Button";
import { TokenBadge } from "../components/ui/TokenBadge";

type Props = {
  bonds: ReceiptBond[];
  nowMs: number;
  onClaimBond: (bondId: string, burnNft: boolean) => void;
  onListReceipt: (bondId: string, askAda: number) => void;
  onGoToMarkets: () => void;
};

export function PortfolioView({
  bonds,
  nowMs,
  onClaimBond,
  onListReceipt,
  onGoToMarkets,
}: Props) {
  const [listingBondId, setListingBondId] = useState<string | null>(null);
  const [askInput, setAskInput] = useState("");

  const stats = useMemo(() => {
    let totalLockedTokens = 0n;
    let totalClaimableNow = 0n;
    let totalClaimed = 0n;
    let activeCount = 0;

    for (const b of bonds) {
      const vested = vestedQuantity(b.totalQty, b.startTimeMs, b.endTimeMs, nowMs);
      const claimable = vested > b.claimedQty ? vested - b.claimedQty : 0n;
      const remaining = b.totalQty > b.claimedQty ? b.totalQty - b.claimedQty : 0n;
      totalLockedTokens += remaining;
      totalClaimableNow += claimable;
      totalClaimed += b.claimedQty;
      if (remaining > 0n) activeCount += 1;
    }

    return {
      totalLockedTokens: Number(totalLockedTokens),
      totalClaimableNow: Number(totalClaimableNow),
      totalClaimed: Number(totalClaimed),
      activeCount,
    };
  }, [bonds, nowMs]);

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text);
    toast.success(`${label} copied`, {
      description: truncateHash(text, 14, 10),
    });
  }

  return (
    <div className="space-y-6">
      {/* Header + Live Streaming Totals */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink-primary)] sm:text-[30px]">
            Liquid Vesting Portfolio
          </h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--ink-secondary)]">
            Every bond is a transferable Receipt NFT unlocking linearly per second via{" "}
            <span className="font-mono text-xs text-[var(--ink-primary)]">
              ContractsLibrary/linear_vesting
            </span>
            . Claim streamed tokens anytime or list the bearer NFT on Secondary OTC.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-4 sm:gap-6">
          <div>
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              Claimable Now
            </div>
            <div className="mt-0.5 text-lg font-semibold text-[var(--yield)] sm:text-xl tabular">
              <NumberFlow value={stats.totalClaimableNow} />
            </div>
          </div>
          <div className="border-l border-[var(--hairline)] pl-4 sm:pl-6">
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              Remaining Vesting
            </div>
            <div className="mt-0.5 text-lg font-semibold text-[var(--ink-primary)] sm:text-xl tabular">
              <NumberFlow value={stats.totalLockedTokens} />
            </div>
          </div>
          <div className="border-l border-[var(--hairline)] pl-4 sm:pl-6">
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              Active Receipts
            </div>
            <div className="mt-0.5 text-lg font-semibold text-[var(--ink-primary)] sm:text-xl tabular">
              <NumberFlow value={stats.activeCount} />
            </div>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {bonds.length === 0 ? (
        <div className="sand-card flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--sand-inset)] text-[var(--ink-secondary)]">
            <Unlock className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[var(--ink-primary)]">
            No active vesting receipts
          </h2>
          <p className="mt-1 max-w-sm text-sm text-[var(--ink-tertiary)]">
            Purchase a discounted bond on the SDA market to mint a transferable Receipt NFT and begin streaming tokens.
          </p>
          <Button className="mt-5" onClick={onGoToMarkets}>
            Browse Bond Markets
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {bonds.map((bond) => {
            const vested = vestedQuantity(
              bond.totalQty,
              bond.startTimeMs,
              bond.endTimeMs,
              nowMs,
            );
            const claimable =
              vested > bond.claimedQty ? vested - bond.claimedQty : 0n;
            const remaining =
              bond.totalQty > bond.claimedQty
                ? bond.totalQty - bond.claimedQty
                : 0n;
            const isFullyVested = nowMs >= bond.endTimeMs;
            const isFullyClaimed = remaining === 0n;
            const timeLeftMs = Math.max(0, bond.endTimeMs - nowMs);

            const claimedPct =
              bond.totalQty > 0n
                ? Number((bond.claimedQty * 1000n) / bond.totalQty) / 10
                : 0;
            const claimablePct =
              bond.totalQty > 0n
                ? Number((claimable * 1000n) / bond.totalQty) / 10
                : 0;
            const vestedPct = Math.min(100, claimedPct + claimablePct);

            const isListingOpen = listingBondId === bond.bondId;

            return (
              <div key={bond.bondId} className="sand-card p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  {/* Left: Identity & Vesting Metadata */}
                  <div className="flex items-start gap-3.5">
                    <TokenBadge ticker={bond.ticker} size="lg" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-[var(--ink-primary)]">
                          {bond.totalQty.toLocaleString()} {bond.ticker}
                        </h3>
                        {isFullyClaimed ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--sand-inset)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-tertiary)]">
                            <CheckCircle2 className="h-3 w-3" />
                            Settled
                          </span>
                        ) : bond.listedOnSecondary ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--vesting-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--vesting)]">
                            <Tag className="h-3 w-3" />
                            Listed in OTC Escrow
                          </span>
                        ) : isFullyVested ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--yield-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--yield)]">
                            <CheckCircle2 className="h-3 w-3" />
                            100% Matured
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)] tabular">
                            <Clock className="h-3 w-3" />
                            {formatDuration(timeLeftMs)} remaining
                          </span>
                        )}
                      </div>

                      <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                        {bond.protocolName} · Cost basis{" "}
                        <span className="font-mono font-medium text-[var(--ink-primary)] tabular">
                          {bond.paidAda.toFixed(2)} ADA
                        </span>
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--ink-tertiary)]">
                        <button
                          type="button"
                          onClick={() => copyText(bond.bondId, "Receipt NFT ID")}
                          className="inline-flex items-center gap-1 hover:text-[var(--ink-primary)] cursor-pointer"
                        >
                          Receipt {truncateHash(bond.bondId, 8, 6)}
                          <Copy className="h-3 w-3" />
                        </button>
                        <span>·</span>
                        {bond.isOnChain ? (
                          <a
                            href={`https://preprod.cardanoscan.io/address/${bond.vestingAddress}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                          >
                            Live Preprod UTxO {truncateHash(bond.vestingAddress, 12, 6)}
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[var(--ink-tertiary)]">
                            Simulated linear_vesting UTxO
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Live Claimable Counter + Actions */}
                  <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
                    <div className="mr-2 text-left lg:text-right">
                      <div className="text-[11px] text-[var(--ink-tertiary)]">
                        Unlocked &amp; Claimable
                      </div>
                      <div className="font-mono text-lg font-semibold text-[var(--yield)] tabular">
                        <NumberFlow value={Number(claimable)} />{" "}
                        <span className="text-xs font-medium text-[var(--ink-tertiary)]">
                          {bond.ticker}
                        </span>
                      </div>
                    </div>

                    {!isFullyClaimed && !bond.listedOnSecondary && (
                      <>
                        {isFullyVested ? (
                          <Button
                            variant="yield"
                            size="md"
                            onClick={() => onClaimBond(bond.bondId, true)}
                          >
                            <Flame className="h-3.5 w-3.5" />
                            Claim All &amp; Burn NFT
                          </Button>
                        ) : (
                          <Button
                            variant="primary"
                            size="md"
                            disabled={claimable === 0n}
                            onClick={() => onClaimBond(bond.bondId, false)}
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            Claim Unlocked
                          </Button>
                        )}

                        <Button
                          variant="secondary"
                          size="md"
                          onClick={() => {
                            if (isListingOpen) {
                              setListingBondId(null);
                            } else {
                              setListingBondId(bond.bondId);
                              setAskInput(
                                Math.max(10, Math.round(bond.paidAda * 0.96)).toString(),
                              );
                            }
                          }}
                        >
                          <Tag className="h-3.5 w-3.5" />
                          Sell Receipt OTC
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {/* Live Linear Stream Progress Bar */}
                <div className="mt-5">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-4 text-[11px] text-[var(--ink-tertiary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[var(--ink-primary)]" />
                        Claimed ({bond.claimedQty.toLocaleString()})
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[var(--yield)]" />
                        Claimable ({claimable.toLocaleString()})
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[var(--hairline-strong)]" />
                        Streaming ({(remaining - claimable).toLocaleString()})
                      </span>
                    </div>
                    <span className="font-mono text-xs font-medium text-[var(--ink-primary)] tabular">
                      {vestedPct.toFixed(1)}% vested
                    </span>
                  </div>

                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--sand-inset)]">
                    {claimedPct > 0 && (
                      <div
                        className="h-full bg-[var(--ink-primary)] transition-[width] duration-300"
                        style={{ width: `${claimedPct}%` }}
                      />
                    )}
                    {claimablePct > 0 && (
                      <div
                        className="h-full bg-[var(--yield)] transition-[width] duration-300"
                        style={{ width: `${claimablePct}%` }}
                      />
                    )}
                  </div>
                </div>

                {/* Inline Secondary Listing Form */}
                {isListingOpen && !bond.listedOnSecondary && !isFullyClaimed && (
                  <div className="mt-4 flex flex-col gap-3 rounded-xl border border-[var(--hairline-strong)] bg-[var(--sand-inset)] p-4 sm:flex-row sm:items-end sm:justify-between">
                    <div className="flex-1">
                      <label
                        htmlFor={`ask-${bond.bondId}`}
                        className="block text-xs font-medium text-[var(--ink-primary)]"
                      >
                        List Receipt NFT in{" "}
                        <span className="font-mono">receipt_swap</span> OTC Escrow
                      </label>
                      <p className="mt-0.5 text-[11px] text-[var(--ink-tertiary)]">
                        Transfers remaining {remaining.toLocaleString()} {bond.ticker} claim rights atomically when a buyer pays your ask price.
                      </p>
                      <div className="mt-2.5 flex items-center gap-2">
                        <div className="flex items-center rounded-lg border border-[var(--hairline-strong)] bg-[var(--sand-surface)] px-3 py-1.5">
                          <input
                            id={`ask-${bond.bondId}`}
                            type="number"
                            min="1"
                            step="1"
                            value={askInput}
                            onChange={(e) => setAskInput(e.target.value)}
                            className="w-28 bg-transparent font-mono text-sm font-semibold text-[var(--ink-primary)] outline-none tabular"
                          />
                          <span className="ml-2 font-mono text-xs text-[var(--ink-tertiary)]">
                            ADA
                          </span>
                        </div>
                        <span className="font-mono text-xs text-[var(--ink-secondary)] tabular">
                          ≈{" "}
                          {remaining > 0n && Number(askInput) > 0
                            ? (Number(askInput) / Number(remaining)).toFixed(4)
                            : "0.0000"}{" "}
                          ADA/{bond.ticker}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setListingBondId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!Number(askInput) || Number(askInput) <= 0}
                        onClick={() => {
                          onListReceipt(bond.bondId, Number(askInput));
                          setListingBondId(null);
                        }}
                      >
                        Confirm OTC Listing
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
