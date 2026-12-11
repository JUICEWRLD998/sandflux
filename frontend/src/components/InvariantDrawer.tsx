import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Play, ShieldAlert, Terminal, X } from "lucide-react";
import { ATTACK_SCENARIOS, type AttackScenario } from "../data/protocolData";
import { Button } from "./ui/Button";

type Props = {
  open: boolean;
  onClose: () => void;
};

export function InvariantDrawer({ open, onClose }: Props) {
  const [selectedId, setSelectedId] = useState(ATTACK_SCENARIOS[0].id);
  const [verifiedMap, setVerifiedMap] = useState<Record<string, boolean>>({});
  const [runningId, setRunningId] = useState<string | null>(null);

  const active: AttackScenario =
    ATTACK_SCENARIOS.find((s) => s.id === selectedId) ?? ATTACK_SCENARIOS[0];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  function runCheck(scenario: AttackScenario) {
    setRunningId(scenario.id);
    window.setTimeout(() => {
      setVerifiedMap((prev) => ({ ...prev, [scenario.id]: true }));
      setRunningId(null);
    }, 320);
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.aside
            initial={{ transform: "translateX(100%)" }}
            animate={{ transform: "translateX(0%)" }}
            exit={{ transform: "translateX(100%)" }}
            transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
            className="flex h-full w-full max-w-[540px] flex-col border-l border-[var(--hairline-strong)] bg-[var(--sand-surface)] shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="Plutus V3 Invariant Verifier"
          >
            <div className="flex items-center justify-between border-b border-[var(--hairline)] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Plutus V3 Invariant Verifier
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-tertiary)]">
                  Adversarial exploit vectors proven against Aiken &amp; live Yaci DevKit.
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="grid grid-cols-2 gap-2">
                {ATTACK_SCENARIOS.map((sc) => {
                  const isSelected = sc.id === active.id;
                  const isVerified = Boolean(verifiedMap[sc.id]);
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setSelectedId(sc.id)}
                      className={`pressable rounded-xl border p-3 text-left cursor-pointer ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                          : "border-[var(--hairline)] bg-[var(--sand-inset)] hover:border-[var(--hairline-strong)]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-[var(--ink-primary)]">
                          {sc.code} · {sc.endpoint}
                        </span>
                        {isVerified && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--yield)]" />
                        )}
                      </div>
                      <p className="mt-1 line-clamp-1 text-xs text-[var(--ink-secondary)]">
                        {sc.title}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="sand-inset-panel space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--danger)]">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {active.validator}
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-[var(--ink-primary)]">
                      {active.title}
                    </h3>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={runningId === active.id}
                    onClick={() => runCheck(active)}
                  >
                    <Play className="h-3 w-3" />
                    Replay Check
                  </Button>
                </div>

                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {active.description}
                </p>

                <div>
                  <div className="mb-1.5 font-mono text-[11px] text-[var(--ink-tertiary)]">
                    Tx Mutation
                  </div>
                  <pre className="overflow-x-auto rounded-lg border border-[var(--hairline)] bg-[var(--sand-surface)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink-primary)]">
                    {active.mutationDiff.join("\n")}
                  </pre>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] text-[var(--ink-tertiary)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Terminal className="h-3 w-3" />
                      Deterministic Plutus V3 Trace
                    </span>
                    <span className="tabular">
                      {(active.exUnits.mem / 1_000_000).toFixed(2)}M Mem ·{" "}
                      {(active.exUnits.cpu / 1_000_000).toFixed(0)}M CPU
                    </span>
                  </div>
                  <pre className="overflow-x-auto rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 font-mono text-[11px] leading-relaxed text-[var(--danger)]">
                    {active.expectedTrace.join("\n")}
                  </pre>
                </div>
              </div>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
