import { useState } from "react";
import NumberFlow from "@number-flow/react";
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Vault,
} from "lucide-react";
import { toast } from "sonner";
import { CONTRACTS_MANIFEST, type MarketItem } from "../data/protocolData";
import type { LivePreprodSnapshot } from "../lib/preprod";
import { truncateHash } from "../lib/sdaMath";
import { Button } from "../components/ui/Button";

type Props = {
  markets: MarketItem[];
  feeBps: number;
  liveSnapshot: LivePreprodSnapshot | null;
  onApplyGovernanceFee: (newFeeBps: number) => void;
  onOpenInvariants: () => void;
};

const PREPROD_EXPLORER_LINKS: Record<string, string> = {
  bond_market:
    "https://preprod.cardanoscan.io/address/addr_test1wrsq4tdasextg0rsx2qtmw9ef5kp0kt2saxn2rkj46r7fvc29lnvu",
  receipt_auth:
    "https://preprod.cardanoscan.io/tokenPolicy/d26029a7b4bde57ca583c4adcf330a43f529217da9a8d873991aea03",
  receipt_swap:
    "https://preprod.cardanoscan.io/address/addr_test1wpftjta69f6evj7l3yh7nc7snpgcvhqu006fzc02g9dd4pqk88eh0",
  smart_wallet:
    "https://preprod.cardanoscan.io/address/addr_test1wrcv6v6ya4czny00nndwzppkjuzsxet7g0h8v2cd0g5etrcdj5856",
  settings:
    "https://preprod.cardanoscan.io/address/addr_test1wpgt69s6g3e5v089nd9vjwkc3s3ffg3w52cuhlfe7v0jz0seseye0",
  linear_vesting:
    "https://preprod.cardanoscan.io/address/addr_test1zq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvd5kt2dtkqh5370ted9getlqhkyjl8ykqsqunqqc829kcsq79gw8z",
};

export function TreasuryView({
  markets,
  feeBps,
  liveSnapshot,
  onApplyGovernanceFee,
  onOpenInvariants,
}: Props) {
  const [proposedFee, setProposedFee] = useState(300);
  const [proposalPending, setProposalPending] = useState(false);

  const primaryTreasury = markets[0];
  const totalRaisedAda = markets.reduce(
    (sum, m) => sum + Number(m.treasuryTotalRaisedLovelace) / 1e6,
    0,
  );
  const totalFills = markets.reduce((sum, m) => sum + m.treasuryFillCount, 0);

  function copyHash(hash: string, name: string) {
    navigator.clipboard?.writeText(hash);
    toast.success(`${name} hash copied`, {
      description: truncateHash(hash, 14, 10),
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--ink-primary)] sm:text-[30px]">
            POL Treasury &amp; Governance
          </h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--ink-secondary)]">
            Bond proceeds flow atomically into issuer{" "}
            <span className="font-mono text-xs text-[var(--ink-primary)]">
              ContractsLibrary/smart_wallet
            </span>{" "}
            vaults protected by M-of-N signers, period spend limits, and timelocked{" "}
            <span className="font-mono text-xs text-[var(--ink-primary)]">
              settings
            </span>
            .
          </p>
        </div>

        <Button variant="secondary" onClick={onOpenInvariants}>
          <ShieldAlert className="h-4 w-4 text-[var(--accent)]" />
          Open Plutus V3 Invariant Verifier
        </Button>
      </div>

      {/* Top 2-Column Asymmetric Split: Vaults (7 cols) + Timelocked Governance (5 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Issuer Smart Wallets */}
        <div className="space-y-4 lg:col-span-7">
          <div className="sand-card p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Vault className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                    Protocol-Owned Liquidity Vaults
                  </h2>
                  <p className="text-xs text-[var(--ink-tertiary)]">
                    Stateful{" "}
                    <span className="font-mono">bond_proceeds_depositor</span>{" "}
                    datum accounting
                  </p>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-[var(--ink-tertiary)]">
                  Aggregate POL Raised
                </div>
                <div className="font-mono text-xl font-semibold text-[var(--ink-primary)] tabular">
                  <NumberFlow
                    value={totalRaisedAda}
                    format={{ maximumFractionDigits: 2 }}
                  />{" "}
                  <span className="text-xs font-normal text-[var(--ink-tertiary)]">
                    ADA
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              {markets.map((m) => {
                const raisedAda = Number(m.treasuryTotalRaisedLovelace) / 1e6;
                const capRatio = Math.min(
                  100,
                  (m.treasuryPeriodSpentAda / Math.max(1, m.treasuryPeriodCapAda)) *
                    100,
                );
                return (
                  <div
                    key={m.id}
                    className="sand-inset-panel space-y-3 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--ink-primary)]">
                            {m.treasuryWalletName}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--sand-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-secondary)]">
                            <KeyRound className="h-2.5 w-2.5" />
                            {m.treasuryMofN}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-[var(--ink-tertiary)]">
                          Policy {truncateHash(m.treasuryPolicyId, 10, 8)} ·{" "}
                          {m.treasuryFillCount} fills recorded
                        </p>
                      </div>

                      <div className="text-right font-mono tabular">
                        <div className="text-sm font-semibold text-[var(--ink-primary)]">
                          {raisedAda.toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}
                          ADA
                        </div>
                        <div className="text-[11px] text-[var(--yield)]">
                          Active POL balance
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--ink-secondary)]">
                        <span>Period spend guard utilization</span>
                        <span className="font-mono tabular">
                          {m.treasuryPeriodSpentAda.toLocaleString()} /{" "}
                          {m.treasuryPeriodCapAda.toLocaleString()} ADA cap
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--sand-surface)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.max(2, capRatio)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between text-xs text-[var(--ink-tertiary)]">
              <span>
                Total atomic bond fills deposited:{" "}
                <strong className="font-mono text-[var(--ink-primary)] tabular">
                  {totalFills}
                </strong>
              </span>
              <a
                href={PREPROD_EXPLORER_LINKS.smart_wallet}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                Inspect {primaryTreasury.payoutTicker} Vault on Preprod
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>

        {/* Timelocked Governance Panel */}
        <div className="lg:col-span-5">
          <div className="sand-card p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vesting-soft)] text-[var(--vesting)]">
                <Sliders className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Timelocked Protocol Settings
                </h2>
                <p className="text-xs text-[var(--ink-tertiary)]">
                  <span className="font-mono">ContractsLibrary/settings</span>{" "}
                  Propose → Delay → Apply
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
              <div className="sand-inset-panel p-3">
                <div className="text-[11px] text-[var(--ink-tertiary)]">
                  Active Fee BPS
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-[var(--ink-primary)] tabular">
                  {feeBps} bps ({(feeBps / 100).toFixed(2)}%)
                </div>
              </div>
              <div className="sand-inset-panel p-3">
                <div className="text-[11px] text-[var(--ink-tertiary)]">
                  Max Tx Window
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-[var(--ink-primary)] tabular">
                  {(liveSnapshot?.settings?.maxTxWindowMs ?? 300_000).toLocaleString()} ms
                </div>
              </div>
              <div className="sand-inset-panel p-3">
                <div className="text-[11px] text-[var(--ink-tertiary)]">
                  Min Vesting Floor
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-[var(--ink-primary)] tabular">
                  {(liveSnapshot?.settings?.minVestingMs ?? 60_000).toLocaleString()} ms
                </div>
              </div>
              <div className="sand-inset-panel p-3">
                <div className="text-[11px] text-[var(--ink-tertiary)]">
                  Emergency Pause
                </div>
                <div className="mt-1 inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-[var(--yield)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {liveSnapshot?.settings?.paused ? "Paused" : "Active (Unpaused)"}
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-[var(--hairline)] p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--ink-primary)]">
                  Simulate Timelock Proposal
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--ink-tertiary)]">
                  <Clock className="h-3 w-3" />
                  Delay enforced on-chain
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {[150, 250, 300, 400].map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    onClick={() => setProposedFee(bps)}
                    className={`pressable rounded-md px-2.5 py-1 font-mono text-xs font-medium cursor-pointer ${
                      proposedFee === bps
                        ? "bg-[var(--ink-primary)] text-[var(--sand-surface)]"
                        : "border border-[var(--hairline)] bg-[var(--sand-inset)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    {bps} bps ({(bps / 100).toFixed(2)}%)
                  </button>
                ))}
              </div>

              <div className="mt-3 flex items-center gap-2">
                {!proposalPending ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    disabled={proposedFee === feeBps}
                    onClick={() => {
                      setProposalPending(true);
                      toast.info("Settings proposal queued", {
                        description: `Propose fee_bps = ${proposedFee} queued behind timelock.`,
                      });
                    }}
                  >
                    1. Propose {proposedFee} bps
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      onApplyGovernanceFee(proposedFee);
                      setProposalPending(false);
                    }}
                  >
                    2. Apply Timelocked Proposal ({proposedFee} bps)
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Verified Preprod Contract Registry */}
      <div className="sand-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
              Verified Cardano Preprod Contract Registry
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-tertiary)]">
              {CONTRACTS_MANIFEST.compiler} · {CONTRACTS_MANIFEST.contractsLibraryVersion}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {liveSnapshot && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--sand-inset)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink-secondary)] tabular">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--yield)]" />
                L1 Synced · {liveSnapshot.verifiedUtxoCount} Live UTxOs ({liveSnapshot.providerLabel})
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--yield-soft)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--yield)]">
              <ShieldCheck className="h-3.5 w-3.5" />8 Validators Deployed
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--hairline)] text-[11px] font-medium text-[var(--ink-tertiary)]">
                <th className="px-5 py-3 font-medium">Validator</th>
                <th className="px-4 py-3 font-medium">Origin</th>
                <th className="px-4 py-3 font-medium">Size</th>
                <th className="px-4 py-3 font-medium">Script / Policy Hash</th>
                <th className="px-5 py-3 text-right font-medium">Explorer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hairline)]">
              {CONTRACTS_MANIFEST.validators.map((v) => {
                const explorerUrl = PREPROD_EXPLORER_LINKS[v.name];
                return (
                  <tr
                    key={v.name}
                    className="transition-colors hover:bg-[var(--sand-inset)]/50"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-mono font-semibold text-[var(--ink-primary)]">
                        {v.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--ink-tertiary)]">
                        {v.role}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          v.source.includes("ContractsLibrary")
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "bg-[var(--sand-inset)] text-[var(--ink-secondary)]"
                        }`}
                      >
                        {v.source.includes("ContractsLibrary")
                          ? "ContractsLibrary v0.2.0"
                          : "Sandflux Custom"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[var(--ink-secondary)] tabular whitespace-nowrap">
                      {v.sizeBytes.toLocaleString()} B
                    </td>
                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => copyHash(v.blueprintHash, v.name)}
                        className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        {truncateHash(v.blueprintHash, 10, 8)}
                        <Copy className="h-3 w-3 text-[var(--ink-muted)]" />
                      </button>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      {explorerUrl ? (
                        <a
                          href={explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--accent)] hover:underline"
                        >
                          Cardanoscan
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                          Withdraw-0 Hook
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
