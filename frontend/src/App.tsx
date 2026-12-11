import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  Landmark,
  Layers,
  ShieldAlert,
  Wallet,
} from "lucide-react";

import {
  createInitialBonds,
  createInitialListings,
  createInitialMarkets,
  type MarketItem,
  type ReceiptBond,
  type SecondaryListing,
} from "./data/protocolData";
import { fetchPreprodTip, type ProviderStatus } from "./lib/preprod";
import {
  connectCip30Wallet,
  detectInstalledWallets,
  type WalletState,
} from "./lib/wallet";
import { MarketsView } from "./views/MarketsView";
import { BondsView } from "./views/BondsView";
import { SecondaryView } from "./views/SecondaryView";
import { SecurityView } from "./views/SecurityView";
import { ProtocolView } from "./views/ProtocolView";

type TabId = "markets" | "bonds" | "secondary" | "security" | "protocol";

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Activity }> = [
  { id: "markets", label: "POL Bond Markets", icon: Activity },
  { id: "bonds", label: "My Bonds & Vesting", icon: Layers },
  { id: "secondary", label: "Secondary OTC", icon: ArrowLeftRight },
  { id: "security", label: "Security Sandbox", icon: ShieldAlert },
  { id: "protocol", label: "Governance & Contracts", icon: Landmark },
];

const INITIAL_WALLET: WalletState = {
  connected: false,
  walletId: null,
  walletName: null,
  networkId: null,
  isMainnetMismatch: false,
  addressHex: null,
  utxoCount: 0,
  error: null,
};

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Custom geometric Sandflux hourglass/flux SVG monogram in signature amber. */
function SandfluxMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 4H19L13.6 11.4C12.8 12.5 12.8 11.5 13.6 12.6L19 20H5L10.4 12.6C11.2 11.5 11.2 12.5 10.4 11.4L5 4Z"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <line x1="8" y1="7.5" x2="16" y2="7.5" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="12" cy="16.5" r="1.5" fill="currentColor" />
    </svg>
  );
}

export function App() {
  const bootNow = useMemo(() => Date.now(), []);
  const [tab, setTab] = useState<TabId>("markets");
  const [nowMs, setNowMs] = useState<number>(bootNow);
  const [markets, setMarkets] = useState<MarketItem[]>(() =>
    createInitialMarkets(bootNow),
  );
  const [bonds, setBonds] = useState<ReceiptBond[]>(() =>
    createInitialBonds(bootNow),
  );
  const [listings, setListings] = useState<SecondaryListing[]>(() =>
    createInitialListings(bootNow),
  );
  const [paused, setPaused] = useState(false);
  const [feeBps] = useState(250);
  const [secondaryFeeBps] = useState(50);

  const [provider, setProvider] = useState<ProviderStatus>({
    mode: "readonly-demo",
    label: "Connecting Preprod...",
    tipSlot: null,
    tipHeight: null,
    tipTimeMs: null,
    healthy: true,
    note: "",
  });

  const [wallet, setWallet] = useState<WalletState>(INITIAL_WALLET);
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const installedWallets = useMemo(() => detectInstalledWallets(), []);

  // 1-second live clock driving real-time SDA price decay & linear vesting progress
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Fetch live Cardano Preprod tip via configured Blockfrost / Demeter / Koios
  useEffect(() => {
    let active = true;
    const poll = () => {
      fetchPreprodTip().then((status) => {
        if (active) setProvider(status);
      });
    };
    poll();
    const id = window.setInterval(poll, 30_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const handleConnectWallet = async (walletId: string) => {
    setWalletMenuOpen(false);
    try {
      const next = await connectCip30Wallet(walletId);
      setWallet(next);
    } catch (err) {
      setWallet({
        ...INITIAL_WALLET,
        error: err instanceof Error ? err.message : "Failed to connect CIP-30 wallet",
      });
    }
  };

  const handleBuyBond = (
    marketId: string,
    payoutQty: bigint,
    paidLovelace: bigint,
    nextPrice: bigint,
  ) => {
    const target = markets.find((m) => m.id === marketId);
    if (!target) return;
    const txNow = Date.now();
    const fee = (paidLovelace * BigInt(feeBps) + 9_999n) / 10_000n;
    const issuerNet = paidLovelace - fee;
    const newBondId = randomHex(28);
    const fillTxHash = randomHex(32);

    setMarkets((prev) =>
      prev.map((m) =>
        m.id === marketId
          ? {
              ...m,
              remainingCapacity: m.remainingCapacity - payoutQty,
              lastPrice: nextPrice,
              lastFillTimeMs: txNow,
              treasuryTotalRaisedLovelace:
                m.treasuryTotalRaisedLovelace + issuerNet,
              treasuryFillCount: m.treasuryFillCount + 1,
              recentFills: [
                ...m.recentFills,
                {
                  timeOffsetSec: 0,
                  priceAda: Number(paidLovelace) / 1e6 / Number(payoutQty),
                  payoutQty: Number(payoutQty),
                  txHash: fillTxHash,
                },
              ],
            }
          : m,
      ),
    );

    setBonds((prev) => [
      {
        bondId: newBondId,
        ticker: target.payoutTicker,
        protocolName: target.protocolName,
        totalQty: payoutQty,
        claimedQty: 0n,
        startTimeMs: txNow + 10_000,
        endTimeMs: txNow + 10_000 + target.vestingDurationMs,
        recoveryTimeMs:
          txNow + 10_000 + target.vestingDurationMs + target.recoveryGraceMs,
        paidAda: Number(paidLovelace) / 1e6,
        ownerLabel: wallet.walletName ?? "Preprod Session",
        listedOnSecondary: false,
        vestingAddress: `addr_test1zqjduku08k7u960henh234wgm6nx7xglx5xfd9nrva4gh${newBondId.slice(0, 6)}`,
      },
      ...prev,
    ]);
  };

  const handleClaimBond = (bondId: string, claimQty: bigint, burnNft: boolean) => {
    setBonds((prev) =>
      burnNft
        ? prev.filter((b) => b.bondId !== bondId)
        : prev.map((b) =>
            b.bondId === bondId
              ? { ...b, claimedQty: b.claimedQty + claimQty }
              : b,
          ),
    );
  };

  const handleListOnSecondary = (bondId: string, askAda: number) => {
    const target = bonds.find((b) => b.bondId === bondId);
    if (!target) return;
    setBonds((prev) =>
      prev.map((b) =>
        b.bondId === bondId ? { ...b, listedOnSecondary: true } : b,
      ),
    );
    const matchingMarket = markets.find(
      (m) => m.payoutTicker === target.ticker,
    );
    setListings((prev) => [
      {
        listingId: `otc-${randomHex(2)}`,
        bondId: target.bondId,
        ticker: target.ticker,
        protocolName: target.protocolName,
        remainingVestingQty: target.totalQty - target.claimedQty,
        totalQty: target.totalQty,
        startTimeMs: target.startTimeMs,
        endTimeMs: target.endTimeMs,
        askLovelace: BigInt(Math.round(askAda * 1e6)),
        spotRefAda: matchingMarket?.spotRefAda ?? 0.92,
        sellerLabel: "Your Wallet",
        isOwnListing: true,
      },
      ...prev,
    ]);
  };

  const handleWrapVesting = (
    ticker: string,
    totalQty: bigint,
    durationSec: number,
  ) => {
    const t = Date.now();
    const newBondId = randomHex(28);
    setBonds((prev) => [
      {
        bondId: newBondId,
        ticker,
        protocolName: "Standalone Wrapped linear_vesting",
        totalQty,
        claimedQty: 0n,
        startTimeMs: t,
        endTimeMs: t + durationSec * 1000,
        recoveryTimeMs: t + durationSec * 1000 + 86_400_000,
        paidAda: 0,
        ownerLabel: wallet.walletName ?? "Preprod Session",
        listedOnSecondary: false,
        vestingAddress: `addr_test1zqjduku08k7u960henh234wgm6nx7xglx5xfd9nrva4gh${newBondId.slice(0, 6)}`,
      },
      ...prev,
    ]);
  };

  const handleBuyReceipt = (listingId: string) => {
    const item = listings.find((l) => l.listingId === listingId);
    if (!item) return;
    setListings((prev) => prev.filter((l) => l.listingId !== listingId));
    setBonds((prev) => [
      {
        bondId: item.bondId,
        ticker: item.ticker,
        protocolName: `${item.protocolName} (Secondary OTC)`,
        totalQty: item.totalQty,
        claimedQty: item.totalQty - item.remainingVestingQty,
        startTimeMs: item.startTimeMs,
        endTimeMs: item.endTimeMs,
        recoveryTimeMs: item.endTimeMs + 86_400_000,
        paidAda: Number(item.askLovelace) / 1e6,
        ownerLabel: wallet.walletName ?? "Preprod Session",
        listedOnSecondary: false,
        vestingAddress: `addr_test1zqjduku08k7u960henh234wgm6nx7xglx5xfd9nrva4gh${item.bondId.slice(0, 6)}`,
      },
      ...prev,
    ]);
  };

  const handleCancelListing = (listingId: string) => {
    const item = listings.find((l) => l.listingId === listingId);
    if (!item) return;
    setListings((prev) => prev.filter((l) => l.listingId !== listingId));
    setBonds((prev) =>
      prev.map((b) =>
        b.bondId === item.bondId ? { ...b, listedOnSecondary: false } : b,
      ),
    );
  };

  return (
    <div className="sf-shell">
      {/* 56px Data-Terminal Icon Rail */}
      <aside className="sf-rail" aria-label="Primary navigation">
        <div className="sf-brand" title="Sandflux">
          <SandfluxMark />
        </div>

        <nav className="sf-rail-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className="sf-rail-btn"
                data-active={tab === item.id}
                onClick={() => setTab(item.id)}
                title={item.label}
                aria-label={item.label}
              >
                <Icon size={17} strokeWidth={1.6} />
              </button>
            );
          })}
        </nav>

        <div className="sf-rail-footer">
          <div className="sf-rail-divider" />
          <span
            className="sf-dot"
            data-state={
              wallet.isMainnetMismatch
                ? "error"
                : !provider.healthy
                  ? "warn"
                  : undefined
            }
            title={provider.label}
          />
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="sf-main">
        <header className="sf-topbar">
          <div className="sf-topbar-left">
            <span className="sf-product-name">Sandflux</span>
            <span className="sf-sep">/</span>
            <span className="sf-scope-label">
              {NAV_ITEMS.find((i) => i.id === tab)?.label}
            </span>
          </div>

          <div className="sf-topbar-right">
            <span className="sf-pill mono">
              {provider.label}
              {provider.tipHeight !== null ? ` · #${provider.tipHeight.toLocaleString()}` : ""}
            </span>

            <div style={{ position: "relative" }}>
              {wallet.connected ? (
                <button
                  type="button"
                  className="sf-btn mono"
                  onClick={() => setWallet(INITIAL_WALLET)}
                  title="Disconnect wallet"
                >
                  <Wallet size={13} />
                  {wallet.walletName} ({wallet.networkId === 0 ? "Preprod" : "Mainnet"})
                </button>
              ) : (
                <button
                  type="button"
                  className="sf-btn"
                  onClick={() => setWalletMenuOpen((v) => !v)}
                >
                  <Wallet size={13} /> Connect Preprod Wallet
                </button>
              )}

              {walletMenuOpen && !wallet.connected && (
                <div
                  className="sf-card"
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "calc(100% + 6px)",
                    width: 240,
                    zIndex: 50,
                    padding: 8,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  {installedWallets.length > 0 ? (
                    installedWallets.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        className="sf-btn"
                        style={{ justifyContent: "flex-start" }}
                        onClick={() => handleConnectWallet(w.id)}
                      >
                        {w.name}
                      </button>
                    ))
                  ) : (
                    <div style={{ padding: "8px 10px", fontSize: 12, color: "var(--muted)" }}>
                      No CIP-30 wallet detected (Eternl / Lace / Nami / Vespr). You can inspect and simulate every flow without a wallet, or install Lace/Eternl on Preprod.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Edge-case banners: Mainnet mismatch / Wallet error / Provider hint */}
        {wallet.isMainnetMismatch && (
          <div className="sf-banner" data-tone="error">
            <span>
              Mainnet wallet detected — switch your CIP-30 wallet network to{" "}
              <strong>Cardano Preprod</strong> before signing transactions.
            </span>
            <a
              href="https://docs.cardano.org/cardano-testnets/tools/faucet"
              target="_blank"
              rel="noreferrer"
              style={{ color: "inherit" }}
            >
              Preprod Faucet
            </a>
          </div>
        )}

        {wallet.error && (
          <div className="sf-banner" data-tone="error">
            <span>{wallet.error}</span>
            <button
              type="button"
              className="sf-btn"
              onClick={() => setWallet(INITIAL_WALLET)}
            >
              Dismiss
            </button>
          </div>
        )}

        {!wallet.isMainnetMismatch && provider.mode === "readonly-demo" && provider.note && (
          <div className="sf-banner" data-tone="info">
            <span>{provider.note}</span>
            <span className="mono" style={{ color: "var(--muted)" }}>
              frontend/.env.example
            </span>
          </div>
        )}

        <main className="sf-canvas">
          {tab === "markets" && (
            <MarketsView
              markets={markets}
              nowMs={nowMs}
              feeBps={feeBps}
              paused={paused}
              wallet={wallet}
              onExecuteBuyBond={handleBuyBond}
            />
          )}
          {tab === "bonds" && (
            <BondsView
              bonds={bonds}
              nowMs={nowMs}
              onClaimBond={handleClaimBond}
              onListOnSecondary={handleListOnSecondary}
              onWrapVesting={handleWrapVesting}
            />
          )}
          {tab === "secondary" && (
            <SecondaryView
              listings={listings}
              nowMs={nowMs}
              secondaryFeeBps={secondaryFeeBps}
              paused={paused}
              onBuyReceipt={handleBuyReceipt}
              onCancelListing={handleCancelListing}
            />
          )}
          {tab === "security" && <SecurityView />}
          {tab === "protocol" && (
            <ProtocolView
              feeBps={feeBps}
              secondaryFeeBps={secondaryFeeBps}
              paused={paused}
              onTogglePause={() => setPaused((p) => !p)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
