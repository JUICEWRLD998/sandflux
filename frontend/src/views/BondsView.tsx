/**
 * My Bonds & Liquid Vesting View (`/bonds`).
 * One question: "How much of my vested bonds can I claim or wrap right now?"
 */

import { useState } from "react";
import { CheckCircle2, Plus } from "lucide-react";
import type { ReceiptBond } from "../data/protocolData";
import { formatDuration, truncateHash, vestedQuantity } from "../lib/sdaMath";

type Props = {
  bonds: ReceiptBond[];
  nowMs: number;
  onClaimBond: (bondId: string, claimQty: bigint, burnNft: boolean) => void;
  onListOnSecondary: (bondId: string, askAda: number) => void;
  onWrapVesting: (ticker: string, totalQty: bigint, durationSec: number) => void;
};

export function BondsView({
  bonds,
  nowMs,
  onClaimBond,
  onListOnSecondary,
  onWrapVesting,
}: Props) {
  const [listBondId, setListBondId] = useState<string | null>(null);
  const [askAdaInput, setAskAdaInput] = useState("380");
  const [showWrap, setShowWrap] = useState(false);
  const [wrapTicker, setWrapTicker] = useState("sFLUX");
  const [wrapQty, setWrapQty] = useState("1000");
  const [wrapDurationSec, setWrapDurationSec] = useState("300");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const activeBonds = bonds.filter((b) => !b.listedOnSecondary);
  const totalClaimableCount = activeBonds.filter((b) => {
    const vested = vestedQuantity(b.totalQty, b.startTimeMs, b.endTimeMs, nowMs);
    return vested - b.claimedQty > 0n;
  }).length;

  return (
    <>
      <div className="sf-page-head">
        <div>
          <h1 className="sf-h1">My Bonds &amp; Liquid Vesting</h1>
          <p className="sf-finding">
            <strong>{activeBonds.length} Receipt NFTs</strong> in wallet ·{" "}
            <strong>{totalClaimableCount}</strong> currently have claimable balance via unmodified{" "}
            <span className="mono">linear_vesting</span> + <span className="mono">receipt_auth</span> withdraw-0.
          </p>
        </div>
        <button
          type="button"
          className="sf-btn sf-btn-primary"
          onClick={() => setShowWrap((v) => !v)}
        >
          <Plus size={14} /> Wrap Vesting Stream
        </button>
      </div>

      {statusMsg && (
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
            {statusMsg}
          </span>
          <button type="button" className="sf-btn" onClick={() => setStatusMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Standalone Wrap Vesting Utility */}
      {showWrap && (
        <div className="sf-card">
          <div className="sf-card-head">
            <div>
              <h2 className="sf-card-title">Standalone Wrap Vesting (receipt_auth.mint)</h2>
              <span className="sf-card-sub">
                Locks any ContractsLibrary linear_vesting bundle and mints a transferable Receipt NFT while enforcing full upfront funding on-chain (S7)
              </span>
            </div>
          </div>
          <div
            className="sf-card-body"
            style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 14, alignItems: "end" }}
          >
            <div>
              <label style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
                Asset Ticker
              </label>
              <input
                className="sf-input mono"
                value={wrapTicker}
                onChange={(e) => setWrapTicker(e.target.value)}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
                Total Quantity
              </label>
              <input
                className="sf-input mono"
                type="number"
                min={1}
                value={wrapQty}
                onChange={(e) => setWrapQty(e.target.value)}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
                Vesting Duration (sec)
              </label>
              <input
                className="sf-input mono"
                type="number"
                min={60}
                value={wrapDurationSec}
                onChange={(e) => setWrapDurationSec(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="sf-btn sf-btn-primary"
              onClick={() => {
                const qty = BigInt(Math.max(1, Number.parseInt(wrapQty, 10) || 100));
                const dur = Math.max(60, Number.parseInt(wrapDurationSec, 10) || 300);
                onWrapVesting(wrapTicker.trim() || "TOKEN", qty, dur);
                setShowWrap(false);
                setStatusMsg(
                  `Wrapped ${qty.toString()} ${wrapTicker} into a new Liquid Vesting Receipt NFT (${dur}s linear schedule).`,
                );
              }}
            >
              Mint Receipt NFT
            </button>
          </div>
        </div>
      )}

      {/* Bond Positions Table */}
      <div className="sf-card">
        <div className="sf-card-head">
          <h2 className="sf-card-title">Liquid Vesting Receipt NFTs</h2>
          <span className="sf-card-sub">Zero-contention per-bond UTxOs · stake = Inline(VerificationKey(bond_id))</span>
        </div>

        {activeBonds.length === 0 ? (
          <div className="sf-card-body" style={{ color: "var(--muted)", padding: "28px 18px" }}>
            No Receipt NFTs currently in wallet. Buy a discounted POL bond on the Markets screen or wrap a vesting stream above.
          </div>
        ) : (
          <div className="sf-table-wrap">
            <table className="sf-table">
              <thead>
                <tr>
                  <th>Bond / Receipt NFT</th>
                  <th>Linear Vesting Progress</th>
                  <th className="num">Claimed / Total</th>
                  <th className="num">Claimable Now</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {activeBonds.map((b) => {
                  const vested = vestedQuantity(b.totalQty, b.startTimeMs, b.endTimeMs, nowMs);
                  const claimable = vested > b.claimedQty ? vested - b.claimedQty : 0n;
                  const pct = Number((vested * 1000n) / b.totalQty) / 10;
                  const isFullyVested = nowMs >= b.endTimeMs;
                  const remainingMs = Math.max(0, b.endTimeMs - nowMs);

                  return (
                    <tr key={b.bondId}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {b.ticker} <span style={{ color: "var(--muted)", fontWeight: 400 }}>· {b.protocolName}</span>
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          bond_id {truncateHash(b.bondId, 10, 8)}
                        </div>
                      </td>
                      <td style={{ minWidth: 210 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 5 }}>
                          <span className="mono">{pct.toFixed(1)}% vested</span>
                          <span className="mono" style={{ color: "var(--muted)" }}>
                            {isFullyVested ? "Matured" : `${formatDuration(remainingMs)} left`}
                          </span>
                        </div>
                        <div className="sf-bar-track">
                          <div
                            className="sf-bar-fill"
                            data-tone={isFullyVested ? "positive" : undefined}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </td>
                      <td className="num mono">
                        {b.claimedQty.toLocaleString()} / {b.totalQty.toLocaleString()} {b.ticker}
                      </td>
                      <td className="num mono" style={{ color: claimable > 0n ? "var(--positive)" : "var(--muted)" }}>
                        {claimable.toLocaleString()} {b.ticker}
                      </td>
                      <td className="num">
                        <div style={{ display: "inline-flex", gap: 8 }}>
                          <button
                            type="button"
                            className="sf-btn sf-btn-primary"
                            disabled={claimable <= 0n}
                            onClick={() => {
                              onClaimBond(b.bondId, claimable, isFullyVested);
                              setStatusMsg(
                                isFullyVested
                                  ? `Full ClaimBond executed: claimed ${claimable.toString()} ${b.ticker} and burned Receipt NFT.`
                                  : `Partial ClaimBond executed via receipt_auth withdraw-0: claimed ${claimable.toString()} ${b.ticker}; Receipt NFT preserved.`,
                              );
                            }}
                          >
                            {isFullyVested ? "Claim & Burn" : "Claim Vested"}
                          </button>
                          {!isFullyVested && (
                            <button
                              type="button"
                              className="sf-btn"
                              onClick={() => {
                                setListBondId(listBondId === b.bondId ? null : b.bondId);
                                setAskAdaInput(String(Math.round(b.paidAda * 0.95)));
                              }}
                            >
                              List OTC
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {listBondId && (
        <div className="sf-card">
          <div className="sf-card-head">
            <h2 className="sf-card-title">List Receipt NFT on Secondary OTC (receipt_swap)</h2>
            <span className="sf-card-sub mono">bond_id {truncateHash(listBondId, 10, 8)}</span>
          </div>
          <div className="sf-card-body" style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ width: 220 }}>
              <label style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
                Ask Price (ADA · 0.5% protocol fee on fill)
              </label>
              <input
                className="sf-input mono"
                type="number"
                min={5}
                value={askAdaInput}
                onChange={(e) => setAskAdaInput(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="sf-btn sf-btn-primary"
              onClick={() => {
                const ask = Math.max(5, Number.parseFloat(askAdaInput) || 50);
                onListOnSecondary(listBondId, ask);
                setListBondId(null);
                setStatusMsg(`Listed Receipt NFT on receipt_swap OTC orderbook for ${ask.toFixed(2)} ADA.`);
              }}
            >
              Lock at receipt_swap
            </button>
            <button type="button" className="sf-btn" onClick={() => setListBondId(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
