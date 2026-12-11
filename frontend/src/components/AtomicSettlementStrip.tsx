import { motion } from "motion/react";
import { CheckCircle2, Cpu, Layers, Lock, ShieldCheck, Vault } from "lucide-react";
import { cn } from "../lib/cn";

export type SettlementStage = "idle" | "validating" | "confirmed";

type Props = {
  stage: SettlementStage;
  activeStepIndex: number;
  lastTxHash?: string;
};

const STEPS = [
  {
    step: "01",
    id: "bond_market",
    title: "bond_market",
    subtitle: "Enforces SDA ceiling quote & post-fill price bump",
    tag: "Custom V3",
    icon: Layers,
    hash: "e00aadbd",
  },
  {
    step: "02",
    id: "receipt_auth",
    title: "receipt_auth",
    subtitle: "Mints 1-of-1 bearer Receipt NFT for the bond ID",
    tag: "Custom V3",
    icon: ShieldCheck,
    hash: "d26029a7",
  },
  {
    step: "03",
    id: "linear_vesting",
    title: "linear_vesting",
    subtitle: "Locks payout tokens on a per-second linear schedule",
    tag: "ContractsLibrary",
    icon: Lock,
    hash: "22de5b9b",
  },
  {
    step: "04",
    id: "smart_wallet",
    title: "smart_wallet",
    subtitle: "Deposits net ADA POL & updates proceeds datum",
    tag: "ContractsLibrary",
    icon: Vault,
    hash: "f0cd3344",
  },
];

export function AtomicSettlementStrip({
  stage,
  activeStepIndex,
  lastTxHash,
}: Props) {
  return (
    <div className="sand-card p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-[var(--ink-primary)]">
            Single-Transaction Atomic Settlement
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-tertiary)]">
            Four Plutus V3 validators compose in one atomic Cardano transaction via CIP-33 reference scripts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--sand-inset)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink-secondary)] tabular">
            <Cpu className="h-3 w-3 text-[var(--ink-tertiary)]" />
            1.20M Mem · 8.5% budget
          </span>
          {lastTxHash && (
            <a
              href={`https://preprod.cardanoscan.io/transaction/${lastTxHash}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--yield-soft)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--yield)] hover:underline"
            >
              <CheckCircle2 className="h-3 w-3" />
              Preprod {lastTxHash.slice(0, 8)}
            </a>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {STEPS.map((step, idx) => {
          const Icon = step.icon;
          const isCompleted =
            stage === "confirmed" ||
            (stage === "validating" && idx < activeStepIndex);
          const isActive = stage === "validating" && idx === activeStepIndex;

          return (
            <motion.div
              key={step.id}
              animate={{
                opacity: stage === "validating" && idx > activeStepIndex ? 0.55 : 1,
              }}
              transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              className={cn(
                "flex min-w-0 items-start gap-3 rounded-xl border p-3.5 transition-colors duration-150",
                isActive
                  ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                  : isCompleted
                    ? "border-[var(--yield-border)] bg-[var(--yield-soft)]"
                    : "border-[var(--hairline)] bg-[var(--sand-inset)]",
              )}
            >
              <div
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                  isActive
                    ? "border-[var(--accent-border)] bg-[var(--accent)] text-white"
                    : isCompleted
                      ? "border-[var(--yield-border)] bg-[var(--yield)] text-white"
                      : "border-[var(--hairline)] bg-[var(--sand-surface)] text-[var(--ink-secondary)]",
                )}
              >
                {isCompleted ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[var(--ink-primary)]">
                    {step.title}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] font-medium text-[var(--ink-muted)] tabular">
                    {step.step}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-secondary)]">
                  {step.subtitle}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[10px] font-medium",
                      step.tag === "ContractsLibrary"
                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "bg-[var(--sand-surface)] text-[var(--ink-secondary)] ring-1 ring-inset ring-[var(--hairline)]",
                    )}
                  >
                    {step.tag}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--ink-tertiary)]">
                    {step.hash}
                  </span>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
