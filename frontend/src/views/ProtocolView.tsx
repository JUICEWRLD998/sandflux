/**
 * Governance, Timelocked Settings & Contract Registry (`/protocol`).
 * One question: "What are the active ContractsLibrary/settings parameters and deployed validator hashes?"
 */

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { CONTRACTS_MANIFEST } from "../data/protocolData";
import { truncateHash } from "../lib/sdaMath";

type Props = {
  feeBps: number;
  secondaryFeeBps: number;
  paused: boolean;
  onTogglePause: () => void;
};

export function ProtocolView({
  feeBps,
  secondaryFeeBps,
  paused,
  onTogglePause,
}: Props) {
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const copyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedHash(val);
      setTimeout(() => setCopiedHash(null), 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <>
      <div className="sf-page-head">
        <div>
          <h1 className="sf-h1">Governance &amp; Deployed Contracts</h1>
          <p className="sf-finding">
            Live <span className="mono">ContractsLibrary/settings</span> parameters read at <strong>0 ExUnits</strong> via reference input ·{" "}
            <strong>4 custom Aiken V3 validators</strong> composed with <strong>3 unmodified ContractsLibrary contracts</strong>.
          </p>
        </div>
        <button
          type="button"
          className={paused ? "sf-btn sf-btn-primary" : "sf-btn sf-btn-danger"}
          onClick={onTogglePause}
        >
          {paused ? "Apply Unpause (Resume Protocol)" : "Simulate Timelocked Pause"}
        </button>
      </div>

      {/* Settings + Economics 2-column row */}
      <div className="sf-grid-2">
        <div className="sf-card">
          <div className="sf-card-head">
            <h2 className="sf-card-title">ProtocolSettings (ContractsLibrary/settings)</h2>
            <span className="sf-pill" data-tone={paused ? "negative" : "positive"}>
              {paused ? "paused = True" : "paused = False"}
            </span>
          </div>
          <div className="sf-card-body">
            <div className="sf-kv-list">
              <div className="sf-kv-row">
                <span className="sf-kv-key">Primary Bonding Fee (fee_bps)</span>
                <span className="sf-kv-val mono">{feeBps} bps ({(feeBps / 100).toFixed(2)}%)</span>
              </div>
              <div className="sf-kv-row">
                <span className="sf-kv-key">Secondary OTC Fee (secondary_fee_bps)</span>
                <span className="sf-kv-val mono">
                  {secondaryFeeBps} bps ({(secondaryFeeBps / 100).toFixed(2)}%)
                </span>
              </div>
              <div className="sf-kv-row">
                <span className="sf-kv-key">Max Tx Window (max_tx_window_ms)</span>
                <span className="sf-kv-val mono">300,000 ms (5m)</span>
              </div>
              <div className="sf-kv-row">
                <span className="sf-kv-key">Min Vesting Floor (min_vesting_ms)</span>
                <span className="sf-kv-val mono">60,000 ms (1m Preprod)</span>
              </div>
              <div className="sf-kv-row">
                <span className="sf-kv-key">Exit Safety During Pause</span>
                <span className="sf-kv-val">CloseMarket, CancelListing &amp; Claim always open</span>
              </div>
            </div>
          </div>
        </div>

        <div className="sf-card">
          <div className="sf-card-head">
            <h2 className="sf-card-title">Protocol Unit Economics &amp; Break-Even</h2>
            <span className="sf-card-sub">Non-custodial fee capture</span>
          </div>
          <div className="sf-card-body">
            <div className="sf-kv-list">
              <div className="sf-kv-row">
                <span className="sf-kv-key">Paying Customer</span>
                <span className="sf-kv-val">Cardano DAOs &amp; DeFi issuers raising POL</span>
              </div>
              <div className="sf-kv-row">
                <span className="sf-kv-key">Revenue Split</span>
                <span className="sf-kv-val mono">2.5% primary + 0.5% secondary OTC</span>
              </div>
              <div className="sf-kv-row">
                <span className="sf-kv-key">Monthly Hosting Infra</span>
                <span className="sf-kv-val mono">~$200 / mo (Demeter + Vercel)</span>
              </div>
              <div className="sf-kv-row">
                <span className="sf-kv-key">Annual Break-Even Bond Volume</span>
                <span className="sf-kv-val mono">$96,000 / yr ($8,000 / mo)</span>
              </div>
              <div className="sf-kv-row">
                <span className="sf-kv-key">Toolchain</span>
                <span className="sf-kv-val mono">{CONTRACTS_MANIFEST.compiler}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full Validator & Blueprint Hash Table */}
      <div className="sf-card">
        <div className="sf-card-head">
          <h2 className="sf-card-title">Compiled Blueprint &amp; ContractsLibrary Registry</h2>
          <span className="sf-card-sub mono">{CONTRACTS_MANIFEST.contractsLibraryVersion}</span>
        </div>
        <div className="sf-table-wrap">
          <table className="sf-table">
            <thead>
              <tr>
                <th>Validator</th>
                <th>Source</th>
                <th>Endpoints</th>
                <th className="num">Size</th>
                <th>Blueprint Script Hash</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {CONTRACTS_MANIFEST.validators.map((v) => (
                <tr key={v.name}>
                  <td className="mono" style={{ fontWeight: 600 }}>
                    {v.name}
                  </td>
                  <td>
                    <span
                      className="sf-pill"
                      data-tone={v.source.startsWith("ContractsLibrary") ? "positive" : undefined}
                    >
                      {v.source}
                    </span>
                  </td>
                  <td className="mono" style={{ color: "var(--muted)" }}>
                    {v.endpoints}
                  </td>
                  <td className="num mono">{v.sizeBytes.toLocaleString()} B</td>
                  <td className="mono">
                    <button
                      type="button"
                      onClick={() => copyText(v.blueprintHash)}
                      style={{
                        border: 0,
                        background: "transparent",
                        color: "var(--text)",
                        fontFamily: "inherit",
                        fontSize: "inherit",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: 0,
                      }}
                      title="Copy full script hash"
                    >
                      {truncateHash(v.blueprintHash, 10, 8)}
                      {copiedHash === v.blueprintHash ? (
                        <Check size={12} color="var(--positive)" />
                      ) : (
                        <Copy size={12} color="var(--muted)" />
                      )}
                    </button>
                  </td>
                  <td style={{ color: "var(--muted)" }}>{v.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
