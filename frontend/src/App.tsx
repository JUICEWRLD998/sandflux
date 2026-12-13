import { useEffect, useState } from "react";
import { MotionConfig, motion } from "motion/react";
import { Toaster, toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  Briefcase,
  Command as CommandIcon,
  Landmark,
  Layers,
  Moon,
  Sun,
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
import {
  fetchPreprodProtocolState,
  fetchPreprodTip,
  type LivePreprodSnapshot,
  type ProviderStatus,
} from "./lib/preprod";
import {
  feeCeil,
  formatAda,
  quoteAmountCeil,
  sdaBumpedPrice,
  sdaDecayedPrice,
  vestedQuantity,
} from "./lib/sdaMath";
import type { WalletState } from "./lib/wallet";
import { cn } from "./lib/cn";
import { CommandPalette, type AppRoute } from "./components/CommandPalette";
import { InvariantDrawer } from "./components/InvariantDrawer";
import { WalletModal } from "./components/WalletModal";
import { Button } from "./components/ui/Button";
import { MarketsView } from "./views/MarketsView";
import { PortfolioView } from "./views/PortfolioView";
import { SecondaryView } from "./views/SecondaryView";
import { TreasuryView } from "./views/TreasuryView";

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

function randomHex(len: number): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * 16)];
  }
  return out;
}

function toggleThemeInstant(nextDark: boolean) {
  const style = document.createElement("style");
  style.textContent = "*,*::before,*::after{transition:none !important}";
  document.head.appendChild(style);
  document.documentElement.classList.toggle("dark", nextDark);
  // Force synchronous reflow so every token snaps cleanly without smear
  window.getComputedStyle(document.documentElement).color;
  requestAnimationFrame(() => {
    document.head.removeChild(style);
  });
  try {
    localStorage.setItem("sandflux-theme", nextDark ? "dark" : "light");
  } catch {
    // Ignore storage quota errors
  }
}

function getInitialRoute(): AppRoute {
  if (typeof window === "undefined") return "markets";
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab === "portfolio" || tab === "secondary" || tab === "treasury") {
    return tab;
  }
  return "markets";
}

function getInitialDark(): boolean {
  if (typeof document === "undefined") return false;
  const themeParam = new URLSearchParams(window.location.search).get("theme");
  if (themeParam === "dark") {
    document.documentElement.classList.add("dark");
    return true;
  }
  if (themeParam === "light") {
    document.documentElement.classList.remove("dark");
    return false;
  }
  return document.documentElement.classList.contains("dark");
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(getInitialRoute);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dark, setDark] = useState(getInitialDark);

  const [markets, setMarkets] = useState<MarketItem[]>(() =>
    createInitialMarkets(Date.now()),
  );
  const [selectedMarketId, setSelectedMarketId] = useState("sflux-ada-pol");
  const [bonds, setBonds] = useState<ReceiptBond[]>(() =>
    createInitialBonds(Date.now()),
  );
  const [listings, setListings] = useState<SecondaryListing[]>(() =>
    createInitialListings(Date.now()),
  );
  const [feeBps, setFeeBps] = useState(250);

  const [provider, setProvider] = useState<ProviderStatus>({
    mode: "readonly-demo",
    label: "Connecting Preprod...",
    tipSlot: null,
    tipHeight: null,
    tipTimeMs: null,
    healthy: true,
    note: "Checking Cardano Preprod tip...",
  });
  const [liveSnapshot, setLiveSnapshot] = useState<LivePreprodSnapshot | null>(
    null,
  );
  const [wallet, setWallet] = useState<WalletState>(INITIAL_WALLET);

  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [invariantsOpen, setInvariantsOpen] = useState(false);

  // Tick every second so SDA clearing prices and linear vesting streams update smoothly
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Poll live Preprod tip + live deployed contract UTxOs from Blockfrost / Demeter / Koios
  useEffect(() => {
    let active = true;
    let hydratedOnce = false;

    const poll = () => {
      fetchPreprodTip().then((status) => {
        if (active) setProvider(status);
      });
      fetchPreprodProtocolState().then((snap) => {
        if (!active || !snap) return;
        setLiveSnapshot(snap);
        if (!hydratedOnce) {
          hydratedOnce = true;
          if (snap.settings) {
            setFeeBps(snap.settings.feeBps);
          }
          if (snap.market || snap.smartWallet) {
            setMarkets((prev) =>
              prev.map((m) => {
                if (m.id !== "sflux-ada-pol") return m;
                return {
                  ...m,
                  remainingCapacity:
                    snap.market?.remainingCapacity ?? m.remainingCapacity,
                  maxPayoutPerTx:
                    snap.market?.maxPayoutPerTx ?? m.maxPayoutPerTx,
                  minPrice: snap.market?.minPrice ?? m.minPrice,
                  maxPrice: snap.market?.maxPrice ?? m.maxPrice,
                  lastPrice: snap.market?.lastPrice ?? m.lastPrice,
                  decayPerSec: snap.market?.decayPerSec ?? m.decayPerSec,
                  bumpPerUnit: snap.market?.bumpPerUnit ?? m.bumpPerUnit,
                  vestingDurationMs:
                    snap.market?.vestingDurationMs ?? m.vestingDurationMs,
                  recoveryGraceMs:
                    snap.market?.recoveryGraceMs ?? m.recoveryGraceMs,
                  marketCloseTimeMs:
                    snap.market?.marketCloseTimeMs ?? m.marketCloseTimeMs,
                  treasuryTotalRaisedLovelace:
                    snap.smartWallet?.totalRaisedLovelace ??
                    m.treasuryTotalRaisedLovelace,
                  treasuryFillCount:
                    snap.smartWallet?.fillCount ?? m.treasuryFillCount,
                };
              }),
            );
          }
          if (snap.vesting && snap.vesting.lockedSflux > 0n) {
            setBonds((prev) =>
              prev.map((b) =>
                b.bondId ===
                "b4b2d4d5d817a47cf5e5a54657f05ec497ce4b0200e4c00c1d45b620"
                  ? { ...b, totalQty: snap.vesting!.lockedSflux }
                  : b,
              ),
            );
          }
        }
      });
    };
    poll();
    const id = window.setInterval(poll, 30_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  function handleToggleTheme() {
    const next = !dark;
    setDark(next);
    toggleThemeInstant(next);
  }

  function handleBuyBond(marketId: string, payoutQty: bigint) {
    const target = markets.find((m) => m.id === marketId);
    if (!target) return;

    const fillNow = Date.now();
    const decayed = sdaDecayedPrice(
      target.lastPrice,
      target.minPrice,
      target.decayPerSec,
      target.lastFillTimeMs,
      fillNow,
    );
    const gross = quoteAmountCeil(payoutQty, decayed);
    const fee = feeCeil(gross, feeBps);
    const issuerNet = gross - fee;
    const bumped = sdaBumpedPrice(
      decayed,
      target.maxPrice,
      target.bumpPerUnit,
      payoutQty,
    );

    const newTxHash = randomHex(64);
    const newBondId = randomHex(56);
    const fillPriceAda = Number(decayed) / 1e12;

    setMarkets((prev) =>
      prev.map((m) =>
        m.id === marketId
          ? {
              ...m,
              remainingCapacity: m.remainingCapacity - payoutQty,
              lastPrice: bumped,
              lastFillTimeMs: fillNow,
              treasuryTotalRaisedLovelace:
                m.treasuryTotalRaisedLovelace + issuerNet,
              treasuryFillCount: m.treasuryFillCount + 1,
              recentFills: [
                {
                  timeOffsetSec: 0,
                  priceAda: fillPriceAda,
                  payoutQty: Number(payoutQty),
                  txHash: newTxHash,
                  isOnChain: false,
                },
                ...m.recentFills.slice(0, 7),
              ],
            }
          : m,
      ),
    );

    const mintedBond: ReceiptBond = {
      bondId: newBondId,
      ticker: target.payoutTicker,
      protocolName: target.protocolName,
      totalQty: payoutQty,
      claimedQty: 0n,
      startTimeMs: fillNow,
      endTimeMs: fillNow + target.vestingDurationMs,
      recoveryTimeMs: fillNow + target.vestingDurationMs + target.recoveryGraceMs,
      paidAda: Number(gross) / 1e6,
      ownerLabel: wallet.connected ? wallet.walletName ?? "Preprod Wallet" : "Session Wallet",
      listedOnSecondary: false,
      vestingAddress:
        "addr_test1zq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvd5kt2dtkqh5370ted9getlqhkyjl8ykqsqunqqc829kcsq79gw8z",
      isOnChain: false,
    };

    setBonds((prev) => [mintedBond, ...prev]);

    toast.success(
      `Minted ${payoutQty.toLocaleString()} ${target.payoutTicker} Bond`,
      {
        description: `Paid ${formatAda(gross, 2)} ADA · Receipt NFT ${newBondId.slice(0, 8)}... streaming in Portfolio.`,
        action: {
          label: "View Portfolio",
          onClick: () => setRoute("portfolio"),
        },
      },
    );
  }

  function handleClaimBond(bondId: string, burnNft: boolean) {
    const bond = bonds.find((b) => b.bondId === bondId);
    if (!bond) return;

    const vested = vestedQuantity(
      bond.totalQty,
      bond.startTimeMs,
      bond.endTimeMs,
      Date.now(),
    );
    const claimable =
      vested > bond.claimedQty ? vested - bond.claimedQty : 0n;
    if (claimable === 0n) return;

    setBonds((prev) =>
      prev.map((b) =>
        b.bondId === bondId ? { ...b, claimedQty: b.claimedQty + claimable } : b,
      ),
    );

    toast.success(
      `Claimed ${claimable.toLocaleString()} ${bond.ticker}`,
      {
        description: burnNft
          ? "Full vesting settled and bearer Receipt NFT burned cleanly."
          : "Partial linear vesting claim authorized via receipt_auth withdraw-0.",
      },
    );
  }

  function handleListReceipt(bondId: string, askAda: number) {
    const bond = bonds.find((b) => b.bondId === bondId);
    if (!bond) return;
    const remaining =
      bond.totalQty > bond.claimedQty ? bond.totalQty - bond.claimedQty : 0n;
    if (remaining === 0n) return;

    const matchedMarket = markets.find((m) => m.payoutTicker === bond.ticker);
    const spotRef = matchedMarket?.spotRefAda ?? 1.0;

    setBonds((prev) =>
      prev.map((b) =>
        b.bondId === bondId ? { ...b, listedOnSecondary: true } : b,
      ),
    );

    const newListing: SecondaryListing = {
      listingId: `otc-${randomHex(6)}`,
      bondId: bond.bondId,
      ticker: bond.ticker,
      protocolName: bond.protocolName,
      remainingVestingQty: remaining,
      totalQty: bond.totalQty,
      startTimeMs: bond.startTimeMs,
      endTimeMs: bond.endTimeMs,
      askLovelace: BigInt(Math.round(askAda * 1e6)),
      spotRefAda: spotRef,
      sellerLabel: wallet.connected ? "Your Wallet" : "Session Wallet",
      isOwnListing: true,
    };

    setListings((prev) => [newListing, ...prev]);
    toast.success(`Listed ${remaining.toLocaleString()} ${bond.ticker} Receipt`, {
      description: `Locked in receipt_swap OTC escrow for ${askAda.toLocaleString()} ADA.`,
      action: {
        label: "View Orderbook",
        onClick: () => setRoute("secondary"),
      },
    });
  }

  function handleBuyListing(listingId: string) {
    const item = listings.find((l) => l.listingId === listingId);
    if (!item) return;

    setListings((prev) => prev.filter((l) => l.listingId !== listingId));
    setBonds((prev) => [
      {
        bondId: item.bondId,
        ticker: item.ticker,
        protocolName: `${item.protocolName} (OTC Acquired)`,
        totalQty: item.totalQty,
        claimedQty: item.totalQty - item.remainingVestingQty,
        startTimeMs: item.startTimeMs,
        endTimeMs: item.endTimeMs,
        recoveryTimeMs: item.endTimeMs + 86_400_000,
        paidAda: Number(item.askLovelace) / 1e6,
        ownerLabel: wallet.connected ? wallet.walletName ?? "Preprod Wallet" : "Session Wallet",
        listedOnSecondary: false,
        vestingAddress:
          "addr_test1zq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvd5kt2dtkqh5370ted9getlqhkyjl8ykqsqunqqc829kcsq79gw8z",
        isOnChain: false,
      },
      ...prev,
    ]);

    toast.success(
      `Acquired ${item.remainingVestingQty.toLocaleString()} ${item.ticker} Receipt NFT`,
      {
        description: `Settled atomically via receipt_swap for ${formatAda(item.askLovelace, 2)} ADA.`,
        action: {
          label: "Open Portfolio",
          onClick: () => setRoute("portfolio"),
        },
      },
    );
  }

  function handleCancelListing(listingId: string) {
    const item = listings.find((l) => l.listingId === listingId);
    if (!item) return;

    setListings((prev) => prev.filter((l) => l.listingId !== listingId));
    setBonds((prev) =>
      prev.map((b) =>
        b.bondId === item.bondId ? { ...b, listedOnSecondary: false } : b,
      ),
    );
    toast.info("OTC listing cancelled", {
      description: `Receipt NFT ${item.bondId.slice(0, 8)}... returned to Portfolio.`,
    });
  }

  function handleApplyGovernanceFee(newFeeBps: number) {
    setFeeBps(newFeeBps);
    toast.success(`Protocol fee updated to ${(newFeeBps / 100).toFixed(2)}%`, {
      description: `Timelocked ContractsLibrary/settings datum applied (${newFeeBps} bps).`,
    });
  }

  const activeBondsCount = bonds.filter((b) => b.totalQty > b.claimedQty).length;

  const navItems: Array<{
    id: AppRoute;
    label: string;
    icon: typeof Layers;
    badge?: number;
  }> = [
    { id: "markets", label: "Markets", icon: Layers },
    { id: "portfolio", label: "Portfolio", icon: Briefcase, badge: activeBondsCount },
    { id: "secondary", label: "Secondary", icon: ArrowLeftRight, badge: listings.length },
    { id: "treasury", label: "Treasury", icon: Landmark },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col bg-[var(--sand-canvas)] text-[var(--ink-primary)]">
        {/* Sticky Top App Bar */}
        <header className="sticky top-0 z-40 border-b border-[var(--hairline)] bg-[var(--sand-surface)]/88 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-4 px-4 sm:px-6">
            {/* Brand + Desktop Nav */}
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={() => setRoute("markets")}
                className="flex items-center gap-2.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] rounded-lg"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--ink-primary)] text-[var(--sand-surface)]">
                  <svg
                    viewBox="0 0 20 20"
                    className="h-4 w-4"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M4 3.5h12L11.4 10l4.6 6.5H4L8.6 10 4 3.5z" />
                  </svg>
                </span>
                <span className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                  Sandflux
                </span>
              </button>

              <nav
                aria-label="Primary navigation"
                className="hidden items-center gap-1 md:flex"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = route === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRoute(item.id)}
                      className={cn(
                        "relative flex h-9 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-colors duration-150 cursor-pointer",
                        active
                          ? "text-[var(--ink-primary)]"
                          : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]",
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="sandflux-nav-pill"
                          transition={{
                            type: "spring",
                            duration: 0.28,
                            bounce: 0.08,
                          }}
                          className="absolute inset-0 -z-10 rounded-lg bg-[var(--sand-inset)]"
                        />
                      )}
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 && (
                        <span className="rounded-full bg-[var(--sand-surface)] px-1.5 py-0.2 font-mono text-[10px] font-semibold text-[var(--ink-secondary)] ring-1 ring-inset ring-[var(--hairline-strong)] tabular">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Right Utility Cluster */}
            <div className="flex items-center gap-2">
              {/* Command Palette Trigger */}
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className="pressable hidden h-8 items-center gap-2 rounded-lg border border-[var(--hairline-strong)] bg-[var(--sand-inset)] px-2.5 text-xs text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] sm:inline-flex cursor-pointer"
                aria-label="Open command menu"
              >
                <CommandIcon className="h-3.5 w-3.5" />
                <span>Search</span>
                <kbd className="rounded border border-[var(--hairline-strong)] bg-[var(--sand-surface)] px-1 font-mono text-[10px] text-[var(--ink-secondary)]">
                  ⌘K
                </kbd>
              </button>

              {/* Live Preprod Status Pill */}
              <div
                title={provider.note}
                className="hidden h-8 items-center gap-2 rounded-lg border border-[var(--hairline)] bg-[var(--sand-inset)] px-2.5 text-xs lg:inline-flex"
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    provider.healthy ? "bg-[var(--yield)]" : "bg-[var(--vesting)]",
                  )}
                />
                <span className="font-medium text-[var(--ink-secondary)]">
                  {provider.label}
                </span>
                {provider.tipHeight !== null && (
                  <span className="font-mono text-[11px] text-[var(--ink-tertiary)] tabular">
                    #{provider.tipHeight.toLocaleString()}
                  </span>
                )}
              </div>

              {/* Instant Theme Toggle */}
              <Button
                variant="ghost"
                size="icon"
                onClick={handleToggleTheme}
                aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
                className="h-8 w-8"
              >
                {dark ? (
                  <Sun className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <Moon className="h-4 w-4" strokeWidth={1.75} />
                )}
              </Button>

              {/* Wallet Connector Button */}
              <Button
                variant={wallet.connected ? "secondary" : "primary"}
                size="sm"
                onClick={() => setWalletModalOpen(true)}
              >
                <Wallet className="h-3.5 w-3.5" strokeWidth={1.75} />
                {wallet.connected ? (
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--yield)]" />
                    <span className="max-w-[110px] truncate">
                      {wallet.walletName}
                    </span>
                  </span>
                ) : (
                  <>
                    <span className="sm:hidden">Connect</span>
                    <span className="hidden sm:inline">Connect Wallet</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Mobile Navigation Bar */}
          <div className="grid grid-cols-4 gap-1 border-t border-[var(--hairline)] px-2 py-1.5 md:hidden">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={cn(
                    "flex min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-medium cursor-pointer",
                    active
                      ? "bg-[var(--sand-inset)] text-[var(--ink-primary)]"
                      : "text-[var(--ink-secondary)]",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </header>

        {/* P6 Mainnet-Mismatch Safety Guard Banner */}
        {wallet.connected && wallet.isMainnetMismatch && (
          <div className="border-b border-[var(--danger-border)] bg-[var(--danger-soft)]">
            <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-[var(--danger)] sm:px-6">
              <span className="inline-flex items-center gap-2 font-medium">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Mainnet wallet detected ({wallet.walletName}). Switch your CIP-30 extension to Cardano Preprod (networkId 0) before signing.
              </span>
              <a
                href="https://docs.cardano.org/cardano-testnets/tools/faucet"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold underline"
              >
                Preprod Faucet
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        )}

        {/* Main Content Canvas */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-7 sm:px-6 lg:py-8">
          {route === "markets" && (
            <MarketsView
              markets={markets}
              selectedMarketId={selectedMarketId}
              onSelectMarket={setSelectedMarketId}
              nowMs={nowMs}
              feeBps={feeBps}
              onBuyBond={handleBuyBond}
            />
          )}

          {route === "portfolio" && (
            <PortfolioView
              bonds={bonds}
              nowMs={nowMs}
              onClaimBond={handleClaimBond}
              onListReceipt={handleListReceipt}
              onGoToMarkets={() => setRoute("markets")}
            />
          )}

          {route === "secondary" && (
            <SecondaryView
              listings={listings}
              nowMs={nowMs}
              onBuyListing={handleBuyListing}
              onCancelListing={handleCancelListing}
            />
          )}

          {route === "treasury" && (
            <TreasuryView
              markets={markets}
              feeBps={feeBps}
              liveSnapshot={liveSnapshot}
              onApplyGovernanceFee={handleApplyGovernanceFee}
              onOpenInvariants={() => setInvariantsOpen(true)}
            />
          )}
        </main>

        {/* Minimal Grounded Footer with Live Preprod Verification Links */}
        <footer className="border-t border-[var(--hairline)] bg-[var(--sand-surface)]/60">
          <div className="mx-auto flex max-w-[1280px] flex-col gap-3 px-4 py-4 text-xs text-[var(--ink-tertiary)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium text-[var(--ink-secondary)]">
                Sandflux Protocol
              </span>
              <span>·</span>
              <span className="font-mono text-[11px]">
                Plutus V3 · ContractsLibrary v0.2.0
              </span>
              {provider.tipSlot !== null && (
                <>
                  <span>·</span>
                  <span className="font-mono text-[11px] tabular">
                    Preprod Slot {provider.tipSlot.toLocaleString()}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
              <a
                href="https://preprod.cardanoscan.io/address/addr_test1wrsq4tdasextg0rsx2qtmw9ef5kp0kt2saxn2rkj46r7fvc29lnvu"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-[var(--ink-primary)]"
              >
                bond_market
                <ArrowUpRight className="h-3 w-3" />
              </a>
              <a
                href="https://preprod.cardanoscan.io/transaction/de939b62ed9cd691a796bb7524fa24b8a57c73a7e53fea85327b585d6750af0c"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-[var(--ink-primary)]"
              >
                BuyBond Tx
                <ArrowUpRight className="h-3 w-3" />
              </a>
              <a
                href="https://preprod.cardanoscan.io/transaction/f3b7a85a530ddd2ce6c87b6bcc985a9e6cf74dbc84666b7d363b78dca354bdaa"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-[var(--ink-primary)]"
              >
                BuyReceipt Tx
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        </footer>

        {/* Modals, Command Palette, Drawer, Toasts */}
        <WalletModal
          open={walletModalOpen}
          onClose={() => setWalletModalOpen(false)}
          wallet={wallet}
          onConnected={(next) => {
            setWallet(next);
            toast.success(`Connected ${next.walletName}`, {
              description: next.isMainnetMismatch
                ? "Warning: Switch extension to Cardano Preprod."
                : "Ready for Cardano Preprod interactions.",
            });
          }}
          onDisconnect={() => {
            setWallet(INITIAL_WALLET);
            toast.info("Wallet disconnected");
          }}
        />

        <CommandPalette
          open={cmdOpen}
          onOpenChange={setCmdOpen}
          onNavigate={setRoute}
          onSelectMarket={setSelectedMarketId}
          onOpenWallet={() => setWalletModalOpen(true)}
          onToggleTheme={handleToggleTheme}
          onOpenInvariants={() => setInvariantsOpen(true)}
          dark={dark}
          markets={markets}
          bonds={bonds}
        />

        <InvariantDrawer
          open={invariantsOpen}
          onClose={() => setInvariantsOpen(false)}
        />

        <Toaster
          position="bottom-right"
          theme={dark ? "dark" : "light"}
          toastOptions={{
            style: {
              fontFamily: "var(--font-sans)",
            },
          }}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
