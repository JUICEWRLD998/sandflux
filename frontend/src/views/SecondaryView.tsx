import NumberFlow from "@number-flow/react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Clock,
  ShieldCheck,
  TrendingDown,
  XCircle,
} from "lucide-react";
import type { SecondaryListing } from "../data/protocolData";
import { formatAda, formatDuration, truncateHash } from "../lib/sdaMath";
import { Button } from "../components/ui/Button";
import { TokenBadge } from "../components/ui/TokenBadge";

type Props = {
  listings: SecondaryListing[];
  nowMs: number;
  onBuyListing: (listingId: string) => void;
  onCancelListing: (listingId: string) => void;
};

export function SecondaryView({
  listings,
  nowMs,
  onBuyListing,
  onCancelListing,
}: Props) {
  const totalVolumeAda = listings.reduce(
    (acc, l) => acc + Number(l.askLovelace) / 1e6,
    0,
  );

  const avgDiscount =
    listings.length > 0
      ? listings.reduce((acc, l) => {
          const askAda = Number(l.askLovelace) / 1e6;
          const spotVal = Number(l.remainingVestingQty) * l.spotRefAda;
          const disc = spotVal > 0 ? ((spotVal - askAda) / spotVal) * 100 : 0;
          return acc + disc;
        }, 0) / listings.length
      : 0;

  return (
    <div className="space-y-6">
      {/* Header + OTC Summary */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink-primary)] sm:text-[30px]">
            Secondary OTC Desk
          </h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--ink-secondary)]">
            Exit vesting early or acquire discounted active Receipt NFTs atomically via{" "}
            <span className="font-mono text-xs text-[var(--ink-primary)]">
              receipt_swap
            </span>
            . The underlying{" "}
            <span className="font-mono text-xs text-[var(--ink-primary)]">
              linear_vesting
            </span>{" "}
            UTxO never moves.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-4 sm:gap-6">
          <div>
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              Active Listings
            </div>
            <div className="mt-0.5 text-lg font-semibold text-[var(--ink-primary)] sm:text-xl tabular">
              <NumberFlow value={listings.length} />
            </div>
          </div>
          <div className="border-l border-[var(--hairline)] pl-4 sm:pl-6">
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              Ask Depth
            </div>
            <div className="mt-0.5 flex items-baseline gap-1 text-lg font-semibold text-[var(--ink-primary)] sm:text-xl tabular">
              <NumberFlow
                value={totalVolumeAda}
                format={{ maximumFractionDigits: 0 }}
              />
              <span className="text-xs font-medium text-[var(--ink-tertiary)]">
                ADA
              </span>
            </div>
          </div>
          <div className="border-l border-[var(--hairline)] pl-4 sm:pl-6">
            <div className="text-[11px] font-medium text-[var(--ink-tertiary)]">
              Avg Discount
            </div>
            <div className="mt-0.5 text-lg font-semibold text-[var(--yield)] sm:text-xl tabular">
              <NumberFlow
                value={avgDiscount}
                format={{ maximumFractionDigits: 1 }}
                prefix="-"
                suffix="%"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Verified Preprod OTC Proof Strip */}
      <div className="sand-inset-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
        <div className="flex items-center gap-2 text-[var(--ink-secondary)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--yield)]" />
          <span>
            Live Preprod escrow verified at{" "}
            <span className="font-mono text-[var(--ink-primary)]">
              addr_test1wpft...8eh0
            </span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
          <a
            href="https://preprod.cardanoscan.io/transaction/351ef6e93537fbd139c749b47509c50c88bb6147c5d03c673a0fb85b2b3117e8"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
          >
            ListReceipt 351ef6e9
            <ArrowUpRight className="h-3 w-3" />
          </a>
          <span className="text-[var(--ink-muted)]">·</span>
          <a
            href="https://preprod.cardanoscan.io/transaction/f3b7a85a530ddd2ce6c87b6bcc985a9e6cf74dbc84666b7d363b78dca354bdaa"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
          >
            BuyReceipt f3b7a85a
            <ArrowUpRight className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Orderbook Table / Cards */}
      {listings.length === 0 ? (
        <div className="sand-card flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--sand-inset)] text-[var(--ink-secondary)]">
            <ArrowLeftRight className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[var(--ink-primary)]">
            Orderbook is currently clear
          </h2>
          <p className="mt-1 max-w-sm text-sm text-[var(--ink-tertiary)]">
            All listed Receipt NFTs have been settled. List one of your active vesting bonds from Portfolio to open a new OTC offer.
          </p>
        </div>
      ) : (
        <div className="sand-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[var(--hairline)] text-[11px] font-medium text-[var(--ink-tertiary)]">
                  <th className="px-5 py-3.5 font-medium">Receipt Bond</th>
                  <th className="px-4 py-3.5 font-medium">Vesting Maturity</th>
                  <th className="px-4 py-3.5 font-medium">Ask Price</th>
                  <th className="px-4 py-3.5 font-medium">Effective Unit</th>
                  <th className="px-4 py-3.5 font-medium">vs Spot</th>
                  <th className="px-5 py-3.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {listings.map((item) => {
                  const askAda = Number(item.askLovelace) / 1e6;
                  const unitAda =
                    item.remainingVestingQty > 0n
                      ? askAda / Number(item.remainingVestingQty)
                      : 0;
                  const spotValAda =
                    Number(item.remainingVestingQty) * item.spotRefAda;
                  const discountPct =
                    spotValAda > 0
                      ? ((spotValAda - askAda) / spotValAda) * 100
                      : 0;

                  const totalSpan = Math.max(1, item.endTimeMs - item.startTimeMs);
                  const elapsed = Math.min(
                    totalSpan,
                    Math.max(0, nowMs - item.startTimeMs),
                  );
                  const progressPct = (elapsed / totalSpan) * 100;
                  const timeLeftMs = Math.max(0, item.endTimeMs - nowMs);

                  return (
                    <tr
                      key={item.listingId}
                      className="transition-colors hover:bg-[var(--sand-inset)]/50"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <TokenBadge ticker={item.ticker} size="md" />
                          <div>
                            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)] tabular">
                              {item.remainingVestingQty.toLocaleString()}{" "}
                              {item.ticker}
                              {item.isOwnListing && (
                                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                                  Yours
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[var(--ink-tertiary)]">
                              NFT {truncateHash(item.bondId, 8, 6)} · Seller{" "}
                              {item.sellerLabel}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        <div className="w-36">
                          <div className="mb-1 flex items-center justify-between text-[11px]">
                            <span className="inline-flex items-center gap-1 text-[var(--ink-secondary)] tabular">
                              <Clock className="h-3 w-3 text-[var(--ink-tertiary)]" />
                              {timeLeftMs > 0
                                ? formatDuration(timeLeftMs)
                                : "Matured"}
                            </span>
                            <span className="font-mono text-[var(--ink-tertiary)] tabular">
                              {progressPct.toFixed(0)}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--sand-inset)]">
                            <div
                              className="h-full rounded-full bg-[var(--accent)]"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        <div className="font-mono text-sm font-semibold text-[var(--ink-primary)] tabular">
                          {formatAda(item.askLovelace, 2)} ADA
                        </div>
                        <div className="font-mono text-[11px] text-[var(--ink-tertiary)] tabular">
                          Spot {spotValAda.toFixed(1)} ADA
                        </div>
                      </td>

                      <td className="px-4 py-4 font-mono text-xs text-[var(--ink-secondary)] tabular">
                        {unitAda.toFixed(4)} ADA
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-xs font-semibold tabular ${
                            discountPct >= 0
                              ? "bg-[var(--yield-soft)] text-[var(--yield)]"
                              : "bg-[var(--danger-soft)] text-[var(--danger)]"
                          }`}
                        >
                          <TrendingDown className="h-3 w-3" />
                          {discountPct >= 0
                            ? `-${discountPct.toFixed(1)}%`
                            : `+${Math.abs(discountPct).toFixed(1)}%`}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-right">
                        {item.isOwnListing ? (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => onCancelListing(item.listingId)}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </Button>
                        ) : (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => onBuyListing(item.listingId)}
                          >
                            Buy Receipt
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
