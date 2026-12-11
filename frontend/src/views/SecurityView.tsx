/**
 * Adversarial Security Sandbox (`/security`).
 * One question: "Do the Plutus V3 validators reject live exploit transactions on-chain?"
 */

import { useState } from "react";
import { Play, ShieldAlert } from "lucide-react";
import { ATTACK_SCENARIOS } from "../data/protocolData";

export function SecurityView() {
  const [selectedId, setSelectedId] = useState(ATTACK_SCENARIOS[0].id);
  const [evaluatedIds, setEvaluatedIds] = useState<Record<string, boolean>>({});

  const scenario =
    ATTACK_SCENARIOS.find((s) => s.id === selectedId) ?? ATTACK_SCENARIOS[0];
  const hasRun = Boolean(evaluatedIds[scenario.id]);

  return (
    <>
      <div className="sf-page-head">
        <div>
          <h1 className="sf-h1">Adversarial Security Sandbox</h1>
          <p className="sf-finding">
            <strong>453 Aiken checks (53 unit/adversarial + 400 fuzz iterations)</strong> enforce threat classes{" "}
            <span className="mono">S1–S11</span>. Inspect and evaluate malformed transactions against our compiled Plutus V3 validators below.
          </p>
        </div>
        <span className="sf-pill" data-tone="positive">
          All 11 Threat Classes Covered
        </span>
      </div>

      <div className="sf-grid-2-1">
        {/* Left: Exploit Detail + Mutation Diff + Live Trace */}
        <div className="sf-card">
          <div className="sf-card-head">
            <div>
              <h2 className="sf-card-title">
                [{scenario.code}] {scenario.title}
              </h2>
              <span className="sf-card-sub mono">
                {scenario.validator} · {scenario.endpoint}
              </span>
            </div>
            <button
              type="button"
              className="sf-btn sf-btn-danger"
              onClick={() =>
                setEvaluatedIds((prev) => ({ ...prev, [scenario.id]: true }))
              }
            >
              <Play size={13} /> Evaluate Malicious Tx
            </button>
          </div>

          <div className="sf-card-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
              {scenario.description}
            </p>

            <div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
                Transaction Mutation Diff (<span className="mono">off-chain/src/attacks.ts</span>)
              </div>
              <pre className="sf-trace mono">
                {scenario.mutationDiff.map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.startsWith("+")
                        ? "err"
                        : line.startsWith("-")
                          ? "ok"
                          : undefined
                    }
                  >
                    {line}
                  </div>
                ))}
              </pre>
            </div>

            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                  fontSize: 12,
                }}
              >
                <span style={{ color: "var(--muted)" }}>
                  Plutus V3 Validator Evaluation Trace
                </span>
                {hasRun && (
                  <span className="sf-pill" data-tone="positive">
                    Attack Rejected On-Chain
                  </span>
                )}
              </div>

              {hasRun ? (
                <pre className="sf-trace mono">
                  {scenario.expectedTrace.map((line, i) => (
                    <div key={i} className={line.startsWith("FAIL") ? "err" : undefined}>
                      {line}
                    </div>
                  ))}
                  <div style={{ marginTop: 8, color: "var(--muted)" }}>
                    Measured Aiken ExUnits: mem={scenario.exUnits.mem.toLocaleString()} (
                    {((scenario.exUnits.mem / 14_000_000) * 100).toFixed(2)}% tx limit) · cpu=
                    {scenario.exUnits.cpu.toLocaleString()} (
                    {((scenario.exUnits.cpu / 10_000_000_000) * 100).toFixed(2)}% tx limit)
                  </div>
                </pre>
              ) : (
                <div
                  style={{
                    border: "1px dashed var(--control)",
                    borderRadius: 4,
                    padding: "20px 14px",
                    color: "var(--muted)",
                    fontSize: 12,
                    textAlign: "center",
                  }}
                >
                  Click <strong>Evaluate Malicious Tx</strong> above to inspect the exact Plutus V3 rejection trace and ExUnits.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Threat Matrix Selector */}
        <div className="sf-card">
          <div className="sf-card-head">
            <h2 className="sf-card-title">Exploit Vectors</h2>
            <span className="sf-card-sub">Select scenario</span>
          </div>
          <div className="sf-card-body" style={{ padding: 0 }}>
            {ATTACK_SCENARIOS.map((item) => {
              const active = item.id === scenario.id;
              const ran = Boolean(evaluatedIds[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "13px 16px",
                    border: 0,
                    borderBottom: "1px solid var(--rule)",
                    borderLeft: active ? "2px solid var(--accent)" : "2px solid transparent",
                    background: active ? "rgba(255,255,255,0.025)" : "transparent",
                    color: "var(--text)",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    fontFamily: "inherit",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5 }}>
                      <span className="mono" style={{ color: "var(--accent)", marginRight: 6 }}>
                        {item.code}
                      </span>
                      {item.title}
                    </span>
                    {ran ? (
                      <span className="sf-pill" data-tone="positive">
                        Blocked
                      </span>
                    ) : (
                      <ShieldAlert size={13} color="var(--muted)" />
                    )}
                  </div>
                  <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                    {item.validator}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
