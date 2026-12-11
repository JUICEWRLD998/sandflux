import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, CheckCircle2, Eye, ShieldCheck, Wallet, X } from "lucide-react";
import {
  connectCip30Wallet,
  detectInstalledWallets,
  type WalletState,
} from "../lib/wallet";
import { Button } from "./ui/Button";

type Props = {
  open: boolean;
  onClose: () => void;
  wallet: WalletState;
  onConnected: (state: WalletState) => void;
  onDisconnect: () => void;
};

export function WalletModal({
  open,
  onClose,
  wallet,
  onConnected,
  onDisconnect,
}: Props) {
  const [installed, setInstalled] = useState<Array<{ id: string; name: string }>>([]);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setInstalled(detectInstalledWallets());
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  async function handleConnect(id: string) {
    setConnectingId(id);
    setError(null);
    try {
      const next = await connectCip30Wallet(id);
      onConnected(next);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect wallet.");
    } finally {
      setConnectingId(null);
    }
  }

  function handleInspectSession() {
    onConnected({
      connected: true,
      walletId: "preprod-readonly",
      walletName: "Preprod Inspect",
      networkId: 0,
      isMainnetMismatch: false,
      addressHex: "addr_test1qqccp7lnk8esugauu8ffn2hk69665m25gvkes8q7g9p9d0mq8729m3z6rlqk34lrnzh6dgctthpvtyu3xwtkrurefk7shlrvgs",
      utxoCount: 6,
      error: null,
    });
    onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, transform: "scale(0.96) translateY(6px)" }}
            animate={{ opacity: 1, transform: "scale(1) translateY(0px)" }}
            exit={{ opacity: 0, transform: "scale(0.97) translateY(4px)" }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
            className="sand-card-elevated w-full max-w-[420px] p-5"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-modal-title"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="wallet-modal-title"
                  className="text-base font-semibold text-[var(--ink-primary)]"
                >
                  {wallet.connected ? "Connected Preprod Wallet" : "Connect Cardano Wallet"}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-tertiary)]">
                  CIP-30 browser connectors for Cardano Preprod (networkId 0).
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
                <X className="h-4 w-4" />
              </Button>
            </div>

            {wallet.connected ? (
              <div className="mt-4 space-y-3">
                <div className="sand-inset-panel p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
                      <CheckCircle2 className="h-4 w-4 text-[var(--yield)]" />
                      {wallet.walletName}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ${
                        wallet.isMainnetMismatch
                          ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                          : "bg-[var(--yield-soft)] text-[var(--yield)]"
                      }`}
                    >
                      {wallet.isMainnetMismatch ? "Mainnet (Switch to Preprod)" : "Preprod"}
                    </span>
                  </div>
                  {wallet.addressHex && (
                    <p className="mt-2 break-all font-mono text-[11px] text-[var(--ink-tertiary)]">
                      {wallet.addressHex.slice(0, 32)}...{wallet.addressHex.slice(-14)}
                    </p>
                  )}
                  <div className="mt-2 text-xs text-[var(--ink-secondary)] tabular">
                    {wallet.utxoCount} available UTxOs
                  </div>
                </div>

                {wallet.isMainnetMismatch && (
                  <div className="flex items-start gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Mainnet detected. Switch your wallet extension to Cardano Preprod before signing transactions.
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button variant="secondary" onClick={onClose}>
                    Done
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => {
                      onDisconnect();
                      onClose();
                    }}
                  >
                    Disconnect
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {error && (
                  <div className="flex items-start gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {installed.length > 0 ? (
                  <div className="space-y-1.5">
                    {installed.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        disabled={connectingId !== null}
                        onClick={() => handleConnect(w.id)}
                        className="pressable flex w-full items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--sand-inset)] px-3.5 py-2.5 text-left hover:border-[var(--hairline-strong)] hover:bg-[var(--sand-inset-hover)] cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 text-sm font-medium text-[var(--ink-primary)]">
                          <Wallet className="h-4 w-4 text-[var(--accent)]" />
                          {w.name}
                        </span>
                        <span className="text-xs text-[var(--ink-tertiary)]">
                          {connectingId === w.id ? "Connecting..." : "Detected"}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="sand-inset-panel p-3.5 text-xs text-[var(--ink-secondary)]">
                    <div className="flex items-center gap-2 font-medium text-[var(--ink-primary)]">
                      <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                      No CIP-30 extension detected in this browser
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[var(--ink-tertiary)]">
                      Install Eternl, Lace, Vespr, or Nami on Preprod — or connect with the live deployed Preprod treasury address below to test every bonding, vesting, and secondary OTC flow.
                    </p>
                  </div>
                )}

                <div className="border-t border-[var(--hairline)] pt-3">
                  <Button
                    variant="secondary"
                    className="w-full justify-center"
                    onClick={handleInspectSession}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Use Live Preprod Inspection Session
                  </Button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
