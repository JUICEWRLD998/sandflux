import { useEffect } from "react";
import { Command } from "cmdk";
import {
  ArrowLeftRight,
  ExternalLink,
  Landmark,
  Layers,
  Moon,
  Search,
  ShieldAlert,
  Sun,
  Wallet,
  Briefcase,
} from "lucide-react";
import type { MarketItem, ReceiptBond } from "../data/protocolData";

export type AppRoute = "markets" | "portfolio" | "secondary" | "treasury";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (route: AppRoute) => void;
  onSelectMarket: (marketId: string) => void;
  onOpenWallet: () => void;
  onToggleTheme: () => void;
  onOpenInvariants: () => void;
  dark: boolean;
  markets: MarketItem[];
  bonds: ReceiptBond[];
};

export function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
  onSelectMarket,
  onOpenWallet,
  onToggleTheme,
  onOpenInvariants,
  dark,
  markets,
  bonds,
}: Props) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
      if (e.key === "Escape" && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const run = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[14vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      <div className="w-full max-w-[540px]">
        <Command label="Sandflux Command Menu">
          <div className="flex items-center border-b border-[var(--hairline)] px-3.5">
            <Search className="h-4 w-4 shrink-0 text-[var(--ink-tertiary)]" />
            <Command.Input
              autoFocus
              placeholder="Jump to market, bond, Preprod tx, or action..."
            />
            <kbd className="rounded border border-[var(--hairline-strong)] bg-[var(--sand-inset)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-tertiary)]">
              ESC
            </kbd>
          </div>

          <Command.List>
            <Command.Empty>No matching market, bond, or command.</Command.Empty>

            <Command.Group heading="Navigation">
              <Command.Item onSelect={() => run(() => onNavigate("markets"))}>
                <span className="flex items-center gap-2.5">
                  <Layers className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  Bond Markets
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                  SDA Exchange
                </span>
              </Command.Item>
              <Command.Item onSelect={() => run(() => onNavigate("portfolio"))}>
                <span className="flex items-center gap-2.5">
                  <Briefcase className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  Liquid Vesting Portfolio
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                  {bonds.length} bonds
                </span>
              </Command.Item>
              <Command.Item onSelect={() => run(() => onNavigate("secondary"))}>
                <span className="flex items-center gap-2.5">
                  <ArrowLeftRight className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  Secondary OTC Orderbook
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                  receipt_swap
                </span>
              </Command.Item>
              <Command.Item onSelect={() => run(() => onNavigate("treasury"))}>
                <span className="flex items-center gap-2.5">
                  <Landmark className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  POL Treasury &amp; Contracts
                </span>
                <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                  smart_wallet
                </span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Bond Markets">
              {markets.map((m) => (
                <Command.Item
                  key={m.id}
                  onSelect={() =>
                    run(() => {
                      onSelectMarket(m.id);
                      onNavigate("markets");
                    })
                  }
                >
                  <span className="flex items-center gap-2">
                    <span className="font-semibold">{m.payoutTicker}/{m.quoteTicker}</span>
                    <span className="text-xs text-[var(--ink-tertiary)]">
                      {m.protocolName}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-[var(--ink-tertiary)] tabular">
                    {m.remainingCapacity.toLocaleString()} left
                  </span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Quick Actions">
              <Command.Item onSelect={() => run(onOpenWallet)}>
                <span className="flex items-center gap-2.5">
                  <Wallet className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  Connect Cardano Preprod Wallet (CIP-30)
                </span>
              </Command.Item>
              <Command.Item onSelect={() => run(onToggleTheme)}>
                <span className="flex items-center gap-2.5">
                  {dark ? (
                    <Sun className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  ) : (
                    <Moon className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  )}
                  Switch to {dark ? "Light" : "Dark"} Appearance
                </span>
              </Command.Item>
              <Command.Item onSelect={() => run(onOpenInvariants)}>
                <span className="flex items-center gap-2.5">
                  <ShieldAlert className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  Open Plutus V3 Invariant Verifier (S1–S5)
                </span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Live Preprod Explorer">
              <Command.Item
                onSelect={() =>
                  run(() =>
                    window.open(
                      "https://preprod.cardanoscan.io/transaction/de939b62ed9cd691a796bb7524fa24b8a57c73a7e53fea85327b585d6750af0c",
                      "_blank",
                    ),
                  )
                }
              >
                <span className="flex items-center gap-2.5">
                  <ExternalLink className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  Inspect Live Atomic BuyBond Tx (de939b62...)
                </span>
              </Command.Item>
              <Command.Item
                onSelect={() =>
                  run(() =>
                    window.open(
                      "https://preprod.cardanoscan.io/transaction/f3b7a85a530ddd2ce6c87b6bcc985a9e6cf74dbc84666b7d363b78dca354bdaa",
                      "_blank",
                    ),
                  )
                }
              >
                <span className="flex items-center gap-2.5">
                  <ExternalLink className="h-4 w-4 text-[var(--ink-tertiary)]" />
                  Inspect Live OTC BuyReceipt Tx (f3b7a85a...)
                </span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
