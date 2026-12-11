/**
 * Primary POL Bond Markets View (`/`).
 * One question: "What is the live Dutch-auction discount on active POL bond markets?"
 */

import { useState } from "react";
import { ArrowUpRight, CheckCircle2, ShieldCheck } from "lucide-react";
import type { MarketItem } from "../data/protocolData";
import { SdaChart } from "../components/SdaChart";
import {
  feeCeil,
  formatAda,
  formatDuration,
  formatUnitPriceAda,
  quoteAmountCeil,
  sdaBumpedPrice,
  sdaDecayedPrice,
  truncateHash,
} from "../lib/sdaMath";
import type { WalletState } from "../lib/wallet";

type Props = {
  markets: MarketItem[];
  nowMs: number;
  feeBps: number;
  paused: boolean;
  wallet: WalletState;
  onExecuteBuyBond: (
    marketId: string,
    payoutQty: bigint,
    paidLovelace: bigint,
    nextPrice: bigint,
  ) => void;
};

export function MarketsView({
  markets,
  nowMs,
  feeBps,
  paused,
  wallet,
  onExecuteBuyBond,
}: Props) {
  const [selectedId, setSelectedId] = useState(markets[0]?.id ?? "");
  const [qtyInput, setQtyInput] = useState("250");
  const [lastTxMsg, setLastTxMsg] = useState<string | null>(null);

  const market = markets.find((m) => m.id === selectedId) ?? markets[0];
  const parsedQty = (() => {
    const n = Number.parseInt(qtyInput, 10);
    if (!Number.isFinite(n) || n <= 0) return 0n;
    return BigInt(n);
  })();

  const decayedPrice = sdaDecayedPrice(
    market.lastPrice,
    market.minPrice,
    market.decayPerSec,
    market.lastFillTimeMs,
    nowMs,
  );
  const currentPriceAda = Number(decayedPrice) / 1e12;
  const discountPct = ((market.spotRefAda - currentPriceAda) / market.spotRefAda) * 100;

  const maxAllowed =
    market.remainingCapacity < market.maxPayoutPerTx
      ? market.remainingCapacity
      : market.maxPayoutPerTx;
  const effectiveQty = parsedQty > maxAllowed ? maxAllowed : parsedQty;

  const grossQuote = quoteAmountCeil(effectiveQty, decayedPrice);
  const protocolFee = feeCeil(grossQuote, feeBps);
  const issuerNet = grossQuote - protocolFee;
  const nextPrice = sdaBumpedPrice(
    decayedPrice,
    market.maxPrice,
    market.bumpPerUnit,
    effectiveQty,
  );

  const qtyError =
    parsedQty <= 0n
      ? "Enter a positive bond quantity."
      : parsedQty > maxAllowed
        ? `Exceeds max per tx (${maxAllowed.toLocaleString()} ${market.payoutTicker}).`
        : null;

  const canBuy = !paused && !wallet.isMainnetMismatch && qtyError === null;

  const handleBuy = () => {
    if (!canBuy) return;
    onExecuteBuyBond(market.id, effectiveQty, grossQuote, nextPrice);
    setLastTxMsg(
      `Atomic 4-contract BuyBond confirmed: minted Receipt NFT for ${effectiveQty.toString()} ${market.payoutTicker} (${formatAda(issuerNet)} ADA -> ${market.treasuryWalletName}, ${formatAda(protocolFee)} ADA -> Fee Treasury).`,
    );
  };

  const capacitySoldPct =
    Number(((market.totalCapacity - market.remainingCapacity) * 1000n) / market.totalCapacity) /
    10;
  const periodUtilPct = Math.min(
    100,
    (market.treasuryPeriodSpentAda / market.treasuryPeriodCapAda) * 100,
  );

  return (
    <>
      <div className="sf-page-head">
        <div>
          <h1 className="sf-h1">POL Bond Markets</h1>
          <p className="sf-finding">
            <strong>
              {market.payoutTicker} trading at {formatUnitPriceAda(decayedPrice)} {market.quoteTicker}
            </strong>{" "}
            ({discountPct >= 0 ? `-${discountPct.toFixed(1)}% vs spot` : `+${Math.abs(discountPct).toFixed(1)}% vs spot`})
            {" · "}linearly vests over {formatDuration(market.vestingDurationMs)} as a transferable Receipt NFT.
          </p>
        </div>

        {/* Market selector tabs using 1px accent underline */}
        <div style={{ display: "flex", gap: 16 }}>
          {markets.map((m) => (
            <button
              key={m.id}
              type="button"
              className="sf-tab"
              data-active={m.id === market.id}
              onClick={() => {
                setSelectedId(m.id);
                setLastTxMsg(null);
              }}
            >
              {m.payoutTicker} / {m.quoteTicker}
            </button>
          ))}
        </div>
      </div>

      {/* Type-first KPI Strip */}
      <div className="sf-kpi-strip">
        <div className="sf-kpi">
          <span className="sf-kpi-label">Live SDA Bond Price</span>
          <span className="sf-kpi-val mono">
            {formatUnitPriceAda(decayedPrice)} <span style={{ fontSize: 12, color: "var(--muted)" }}>ADA</span>
          </span>
          <span className="sf-kpi-sub mono">
            {discountPct >= 0 ? `-${discountPct.toFixed(2)}% vs ${market.spotRefAda.toFixed(2)} spot` : `+${Math.abs(discountPct).toFixed(2)}% vs spot`}
          </span>
        </div>

        <div className="sf-kpi">
          <span className="sf-kpi-label">Remaining Capacity</span>
          <span className="sf-kpi-val mono">
            {market.remainingCapacity.toLocaleString()}{" "}
            <span style={{ fontSize: 12, color: "var(--muted)" }}>{market.payoutTicker}</span>
          </span>
          <span className="sf-kpi-sub mono">
            {capacitySoldPct.toFixed(1)}% bonded of {market.totalCapacity.toLocaleString()} locked upfront
          </span>
        </div>

        <div className="sf-kpi">
          <span className="sf-kpi-label">Smart Wallet POL Raised</span>
          <span className="sf-kpi-val mono">
            {formatAda(market.treasuryTotalRaisedLovelace)}{" "}
            <span style={{ fontSize: 12, color: "var(--muted)" }}>ADA</span>
          </span>
          <span className="sf-kpi-sub mono">
            {market.treasuryFillCount} fills verified by bond_proceeds_depositor
          </span>
        </div>

        <div className="sf-kpi">
          <span className="sf-kpi-label">Vesting Term</span>
          <span className="sf-kpi-val mono">{formatDuration(market.vestingDurationMs)}</span>
          <span className="sf-kpi-sub">
            Unmodified ContractsLibrary linear_vesting
          </span>
        </div>
      </div>

      {lastTxMsg && (
        <div
          className="sf-card"
          style={{
            borderColor: "rgba(68,162,130,0.45)",
            background: "var(--pill-positive-bg)",
            padding: "12px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "var(--pill-positive-ink)" }}>
            <CheckCircle2 size={15} />
            {lastTxMsg}
          </span>
          <button type="button" className="sf-btn" onClick={() => setLastTxMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Primary 2:1 Workspace Grid */}
      <div className="sf-grid-2-1">
        {/* Left: Live SDA Chart + Recent Fills */}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)" }}>
          <div className="sf-card">
            <div className="sf-card-head">
              <div>
                <h2 className="sf-card-title">
                  Sequential Dutch Auction Curve — {market.payoutTicker} / {market.quoteTicker}
                </h2>
                <span className="sf-card-sub">
                  Decay anchored on tx valid_from (conservative floor) · linear anti-splitting bump
                </span>
              </div>
              <span className="sf-pill" data-tone={paused ? "negative" : "positive"}>
                {paused ? "Protocol Paused" : "Oracle-Free Live"}
              </span>
            </div>
            <div className="sf-card-body">
              <SdaChart
                market={market}
                nowMs={nowMs}
                selectedPayoutQty={effectiveQty}
              />
            </div>
          </div>

          <div className="sf-card">
            <div className="sf-card-head">
              <h2 className="sf-card-title">Recent Atomic Bond Fills</h2>
              <span className="sf-card-sub mono">Market NFT {truncateHash(market.marketIdHex, 10, 8)}</span>
            </div>
            <div className="sf-table-wrap">
              <table className="sf-table">
                <thead>
                  <tr>
                    <th>Tx Hash</th>
                    <th className="num">Bond Size</th>
                    <th className="num">Fill Price</th>
                    <th className="num">Proceeds (Net)</th>
                  </tr>
                </thead>
                <tbody>
                  {market.recentFills.map((f, idx) => (
                    <tr key={idx}>
                      <td className="mono">
                        <a
                          href={`https://preprod.cardanoscan.io/transaction/${f.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: "var(--text)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}
                        >
                          {truncateHash(f.txHash, 10, 6)}
                          <ArrowUpRight size={12} color="var(--muted)" />
                        </a>
                      </td>
                      <td className="num mono">
                        {f.payoutQty.toLocaleString()} {market.payoutTicker}
                      </td>
                      <td className="num mono">{f.priceAda.toFixed(4)} ADA</td>
                      <td className="num mono">
                        {(f.payoutQty * f.priceAda * (1 - feeBps / 10000)).toFixed(2)} ADA
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: 1-Click Atomic Buy Bond Panel + Issuer Smart Wallet Card */}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)" }}>
          <div className="sf-card">
            <div className="sf-card-head">
              <h2 className="sf-card-title">Buy Vested Bond</h2>
              <span className="sf-card-sub">1 Atomic Transaction</span>
            </div>
            <div className="sf-card-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: 6,
                    fontSize: 12,
                  }}
                >
                  <label htmlFor="bond-qty" style={{ color: "var(--muted)" }}>
                    Payout Amount ({market.payoutTicker})
                  </label>
                  <span className="mono" style={{ color: "var(--muted)" }}>
                    Cap {maxAllowed.toLocaleString()} / tx
                  </span>
                </div>
                <input
                  id="bond-qty"
                  className="sf-input mono"
                  type="number"
                  min={1}
                  max={Number(maxAllowed)}
                  value={qtyInput}
                  onChange={(e) => setQtyInput(e.target.value)}
                />
                {qtyError && (
                  <div style={{ color: "var(--negative)", fontSize: 11.5, marginTop: 5 }}>
                    {qtyError}
                  </div>
                )}
              </div>

              <div className="sf-kv-list">
                <div className="sf-kv-row">
                  <span className="sf-kv-key">Gross Quote (ceil)</span>
                  <span className="sf-kv-val mono">{formatAda(grossQuote)} ADA</span>
                </div>
                <div className="sf-kv-row">
                  <span className="sf-kv-key">Issuer Smart Wallet (97.5%)</span>
                  <span className="sf-kv-val mono">{formatAda(issuerNet)} ADA</span>
                </div>
                <div className="sf-kv-row">
                  <span className="sf-kv-key">Protocol Fee ({(feeBps / 100).toFixed(1)}%)</span>
                  <span className="sf-kv-val mono">{formatAda(protocolFee)} ADA</span>
                </div>
                <div className="sf-kv-row">
                  <span className="sf-kv-key">Post-Fill Auction Price</span>
                  <span className="sf-kv-val mono">{formatUnitPriceAda(nextPrice)} ADA</span>
                </div>
                <div className="sf-kv-row">
                  <span className="sf-kv-key">Receipt Deliverable</span>
                  <span className="sf-kv-val mono">1 Receipt NFT + linear_vesting</span>
                </div>
              </div>

              <div
                style={{
                  border: "1px solid var(--rule)",
                  borderRadius: 4,
                  padding: "10px 12px",
                  background: "var(--ground)",
                  fontSize: 11.5,
                  color: "var(--muted)",
                }}
              >
                <div style={{ color: "var(--text)", fontWeight: 500, marginBottom: 4 }}>
                  4-Contract Atomic Composition
                </div>
                <div>1. Ref Input: ContractsLibrary/settings (0 ExUnits)</div>
                <div>2. Spend: bond_market + ContractsLibrary/smart_wallet</div>
                <div>3. Withdraw-0: bond_proceeds_depositor hook</div>
                <div>4. Mint: receipt_auth NFT + lock unmodified linear_vesting</div>
              </div>

              <button
                type="button"
                className="sf-btn sf-btn-primary"
                disabled={!canBuy}
                onClick={handleBuy}
                style={{ width: "100%", height: 38 }}
              >
                {paused
                  ? "Protocol Paused"
                  : wallet.isMainnetMismatch
                    ? "Switch Wallet to Preprod"
                    : `Buy ${effectiveQty.toLocaleString()} ${market.payoutTicker} Bond`}
              </button>

              {!wallet.connected && (
                <div style={{ fontSize: 11.5, color: "var(--muted)", textAlign: "center" }}>
                  No CIP-30 wallet connected — executes live local state simulation; connect Eternl/Lace on Preprod to sign on-chain.
                </div>
              )}
            </div>
          </div>

          {/* Issuer Governed POL Smart Wallet Transparency Card */}
          <div className="sf-card">
            <div className="sf-card-head">
              <h2 className="sf-card-title">Issuer POL Smart Wallet</h2>
              <span className="sf-pill" data-tone="positive">
                <ShieldCheck size={12} /> ContractsLibrary
              </span>
            </div>
            <div className="sf-card-body">
              <div className="sf-kv-list">
                <div className="sf-kv-row">
                  <span className="sf-kv-key">Treasury Policy</span>
                  <span className="sf-kv-val mono">{truncateHash(market.treasuryPolicyId, 8, 6)}</span>
                </div>
                <div className="sf-kv-row">
                  <span className="sf-kv-key">Governance Floor</span>
                  <span className="sf-kv-val">{market.treasuryMofN}</span>
                </div>
                <div className="sf-kv-row">
                  <span className="sf-kv-key">Depositor Hook</span>
                  <span className="sf-kv-val mono">bond_proceeds_depositor</span>
                </div>
                <div className="sf-kv-row">
                  <span className="sf-kv-key">On-Chain Counter</span>
                  <span className="sf-kv-val mono">
                    {formatAda(market.treasuryTotalRaisedLovelace)} ADA ({market.treasuryFillCount} fills)
                  </span>
                </div>
              </div>
              <div style={{ marginTop: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 5 }}>
                  <span style={{ color: "var(--muted)" }}>24h Spender Period Cap</span>
                  <span className="mono">
                    {market.treasuryPeriodSpentAda} / {market.treasuryPeriodCapAda} ADA
                  </span>
                </div>
                <div className="sf-bar-track">
                  <div
                    className="sf-bar-fill"
                    data-tone="positive"
                    style={{ width: `${periodUtilPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
