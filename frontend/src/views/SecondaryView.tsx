/**
 * Secondary Liquid Vesting OTC Orderbook (`/secondary`).
 * One question: "Which unvested Receipt NFTs are trading at a discount right now?"
 */

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { SecondaryListing } from "../data/protocolData";
import { feeCeil, formatAda, formatDuration, truncateHash } from "../lib/sdaMath";

type Props = {
  listings: SecondaryListing[];
  nowMs: number;
  secondaryFeeBps: number;
  paused: boolean;
  onBuyReceipt: (listingId: string) => void;
  onCancelListing: (listingId: string) => void;
};

export function SecondaryView({
  listings,
  nowMs,
  secondaryFeeBps,
  paused,
  onBuyReceipt,
  onCancelListing,
}: Props) {
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <>
      <div className="sf-page-head">
        <div>
          <h1 className="sf-h1">Secondary Liquid Vesting OTC</h1>
          <p className="sf-finding">
            <strong>{listings.length} active Receipt NFT listings</strong> · buyers exit locked vesting streams peer-to-peer with{" "}
            <strong>zero spot DEX dump</strong> ({(secondaryFeeBps / 100).toFixed(2)}% protocol fee, OutputReference-tagged anti-double-satisfaction S10).
          </p>
        </div>
      </div>

      {notice && (
        <div
          className="sf-card"
          style={{
            borderColor: "rgba(68,162,130,0.45)",
            background: "var(--pill-positive-bg)",
            padding: "11px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ color: "var(--pill-positive-ink)", display: "inline-flex", gap: 8, alignItems: "center" }}>
            <CheckCircle2 size={15} />
            {notice}
          </span>
          <button type="button" className="sf-btn" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="sf-card">
        <div className="sf-card-head">
          <h2 className="sf-card-title">Orderbook — receipt_swap.spend</h2>
          <span className="sf-card-sub">Instant ownership transfer of unmodified linear_vesting claim rights</span>
        </div>

        {listings.length === 0 ? (
          <div className="sf-card-body" style={{ color: "var(--muted)", padding: "28px 18px" }}>
            No active secondary listings. List a Receipt NFT from the My Bonds screen to create an OTC order.
          </div>
        ) : (
          <div className="sf-table-wrap">
            <table className="sf-table">
              <thead>
                <tr>
                  <th>Receipt NFT / Underlying</th>
                  <th className="num">Locked Remainder</th>
                  <th className="num">Time to Maturity</th>
                  <th className="num">Ask Price</th>
                  <th className="num">Implied Unit Price</th>
                  <th className="num">Protocol Fee ({(secondaryFeeBps / 100).toFixed(1)}%)</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {listings.map((item) => {
                  const askAda = Number(item.askLovelace) / 1e6;
                  const unitAda = askAda / Number(item.remainingVestingQty);
                  const discount = ((item.spotRefAda - unitAda) / item.spotRefAda) * 100;
                  const fee = feeCeil(item.askLovelace, secondaryFeeBps);
                  const remainingMs = Math.max(0, item.endTimeMs - nowMs);

                  return (
                    <tr key={item.listingId}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {item.ticker}{" "}
                          <span style={{ color: "var(--muted)", fontWeight: 400 }}>
                            · {item.sellerLabel}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          bond_id {truncateHash(item.bondId, 10, 8)}
                        </div>
                      </td>
                      <td className="num mono">
                        {item.remainingVestingQty.toLocaleString()} {item.ticker}
                      </td>
                      <td className="num mono">
                        {remainingMs === 0 ? "Matured" : formatDuration(remainingMs)}
                      </td>
                      <td className="num mono">{formatAda(item.askLovelace)} ADA</td>
                      <td className="num mono">
                        {unitAda.toFixed(4)} ADA{" "}
                        <span style={{ color: discount >= 0 ? "var(--positive)" : "var(--negative)" }}>
                          ({discount >= 0 ? `-${discount.toFixed(1)}%` : `+${Math.abs(discount).toFixed(1)}%`})
                        </span>
                      </td>
                      <td className="num mono">{formatAda(fee)} ADA</td>
                      <td className="num">
                        {item.isOwnListing ? (
                          <button
                            type="button"
                            className="sf-btn"
                            onClick={() => {
                              onCancelListing(item.listingId);
                              setNotice(`Cancelled listing ${item.listingId} and returned Receipt NFT to your wallet.`);
                            }}
                          >
                            Cancel Listing
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="sf-btn sf-btn-primary"
                            disabled={paused}
                            onClick={() => {
                              onBuyReceipt(item.listingId);
                              setNotice(
                                `Purchased Receipt NFT ${truncateHash(item.bondId, 8, 6)} for ${formatAda(item.askLovelace)} ADA (${formatAda(fee)} ADA fee). Open My Bonds to claim directly from unmodified linear_vesting.`,
                              );
                            }}
                          >
                            Buy Receipt
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
