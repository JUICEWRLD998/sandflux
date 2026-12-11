# Sandflux

**Oracle-Free Protocol-Owned Liquidity (POL) Bonding & Liquid Vesting Exchange for Cardano.**

Sandflux enables Cardano protocols and DAOs to raise permanent treasury assets (ADA, stablecoins, or DEX LP tokens) at zero DEX slippage by selling oracle-free Sequential Dutch Auction (SDA) vested bonds — while buyers receive transferable **Liquid Vesting Receipt NFTs** backed by unmodified `ContractsLibrary/linear_vesting` UTxOs that can be claimed incrementally or traded peer-to-peer on a trustless secondary OTC market without dumping spot tokens.

---

## Architecture & `ContractsLibrary` Composition

Sandflux is built on the `cardano-init --contracts-library -d yaci` scaffold and composes **three unmodified `ContractsLibrary` v0.2.0 contracts** (`settings`, `smart_wallet`, `linear_vesting`) with **four custom Aiken Plutus V3 validators** in a single atomic `BuyBond` transaction:

```text
  Buyer pays quote_asset (ADA / USDM / LP tokens)
       │
       ▼  ONE ATOMIC TX (~1.20M Mem / ~405M CPU for bond_market.spend)
  ┌──────────────────────────────────────────────────────────────────────────────┐
  │ Ref Input : ContractsLibrary `settings` (0 ExUnits)                          │
  │             -> ProtocolSettings { fee_bps, secondary_fee_bps, fee_treasury,  │
  │                max_tx_window_ms, min_vesting_ms, paused }                    │
  │                                                                              │
  │ Spend #1  : `bond_market` (custom) — SDA decay on `valid_from`, ceiling      │
  │             quote & fee math, linear anti-splitting demand bump              │
  │                                                                              │
  │ Spend #2  : ContractsLibrary `smart_wallet` (`Deposit`) — issuer's governed  │
  │             M-of-N POL treasury + `lovelace_spending_period_limit` spender   │
  │                                                                              │
  │ Withdraw  : `bond_proceeds_depositor` (custom smart_wallet depositor hook)   │
  │             — enforces bond_market provenance & updates {total_raised, fills}│
  │                                                                              │
  │ Mint #1   : `receipt_auth` (custom) — one-shot Receipt NFT (`bond_id`)       │
  │             + closes `linear_vesting`'s unvalidated-lock footgun on-chain    │
  │                                                                              │
  │ Output    : UNMODIFIED ContractsLibrary `linear_vesting` UTxO (0 ExUnits!)   │
  │             • Address: Script(linear_vesting) + Inline(VerificationKey(id))  │
  │             • Datum:   beneficiary = Script(receipt_auth), locker = issuer   │
  └──────────────────────────────────────────────────────────────────────────────┘
```

### Clear Separation: Open-Source Reuse vs. Custom Sandflux Code

| Component | Origin | Purpose |
|---|---|---|
| `linear_vesting` | **Unmodified** [`ContractsLibrary`](https://github.com/input-output-hk/contracts-library) v0.2.0 | Zero-contention per-bond linear release; preserves `stake_credential = Inline(VerificationKey(bond_id))` across partial claims via `same_instance` and delegates claim authorization via `beneficiary = Script(receipt_auth)`. |
| `smart_wallet` + `lovelace_spending_period_limit` | **Unmodified** `ContractsLibrary` v0.2.0 | Issuer's governed POL treasury (M-of-N floor + periodic spend cap). |
| `settings` | **Unmodified** `ContractsLibrary` v0.2.0 | Timelocked (`Propose` → `Apply`) governance for `ProtocolSettings` and `WalletConfig`. |
| `on-chain/validators/bond_market.ak` | **New (Sandflux)** | Multi-validator (`mint` + `spend`) implementing oracle-free SDA POL bond markets (`CreateMarket`, `BuyBond`, `CloseMarket`). |
| `on-chain/validators/receipt_auth.ak` | **New (Sandflux)** | Multi-validator (`mint` + `withdraw` + `publish`) issuing Liquid Vesting Receipt NFTs, enforcing upfront vesting funding (S7), authorizing `linear_vesting.Claim` via withdraw-0 (S5/S6), and blocking deregistration DoS (S8). |
| `on-chain/validators/receipt_swap.ak` | **New (Sandflux)** | Trustless fixed-price secondary OTC orderbook (`BuyReceipt`, `CancelListing`) with OutputReference-tagged anti-double-satisfaction payouts (S10) and `settings`-governed secondary fee. |
| `on-chain/validators/bond_proceeds_depositor.ak` | **New (Sandflux)** | Stateful `smart_wallet` `depositors` withdraw-0 hook tracking verified bond fundraising provenance and cumulative `{ total_raised, fill_count }`. |
| `off-chain/src/*` | **New (Sandflux)** | Browser-safe MeshJS v2 TypeScript SDK composing `@contracts-library/meshjs` v0.2.0 parts + 8-scenario Yaci DevKit E2E suite + live adversarial tx builders. |
| `frontend/*` | **New (Sandflux)** | Preprod trading terminal (live SDA curve, atomic Buy Bond, My Bonds & Wrap Vesting, Secondary OTC orderbook, Adversarial Security Sandbox, Governance & Treasury Inspector). |

---

## Quick Start

### Prerequisites
- [Aiken](https://aiken-lang.org) `v1.1.24`
- [Node.js](https://nodejs.org) `>= 22`
- [just](https://just.systems)
- [Yaci DevKit](https://devkit.yaci.xyz) (`npm install -g @bloxbean/yaci-devkit`) for local devnet integration tests

### Build & Test Everything

```bash
# 1. Compile all Aiken validators into blueprint/plutus.json & build the MeshJS SDK
just build

# 2. Run all on-chain tests (453 checks: 53 unit/adversarial + 400 fuzz iterations),
#    off-chain unit tests, and the 8-scenario ephemeral Yaci DevKit E2E suite
just test
```

### Run the Preprod Frontend (One Command)

```bash
cp frontend/.env.example frontend/.env.local
# Add VITE_BLOCKFROST_API_KEY (or VITE_DEMETER_API_KEY, or use public Koios Preprod)
just frontend
```

---

## Deployed Contracts & Blueprint Hashes (Cardano Preprod)

> Blueprint compiled with Aiken `v1.1.24` (Plutus V3) into [`blueprint/plutus.json`](blueprint/plutus.json).  
> Deploy to Preprod with `just -f off-chain/Justfile deploy-preprod` (outputs full manifest to `deployments/preprod.json`).

| Validator | Source | Size | Blueprint Script Hash |
|---|---|---:|---|
| `bond_market` (`mint`, `spend`) | Sandflux | 6,179 B | `7654c20ff07d2b338b84198ebd82487d90178e7307e7c75dc1717a86` |
| `receipt_auth` (`mint`, `withdraw`, `publish`) | Sandflux | 2,332 B | `d8f98066c4b8d8f1cc9662ec21dc7122e5cc672da83211fdbadd3392` |
| `receipt_swap` (`spend`) | Sandflux | 2,337 B | `36bc0378daedf2b7eedd800d0868c886f4249566faa12efc543bb64a` |
| `bond_proceeds_depositor` (`withdraw`, `publish`) | Sandflux | 2,319 B | `92731461c177ca487cbfea396a7a563b5d6ce5b3fae20ac78ed417df` |
| `linear_vesting` (`spend`) | ContractsLibrary v0.2.0 | 1,883 B | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| `smart_wallet` (`mint`, `spend`) | ContractsLibrary v0.2.0 | 4,120 B | `7e9de60c16a77d08242052266ce1b71c3a2a6187a2f2841fc6d800d9` |
| `settings` (`mint`, `spend`) | ContractsLibrary v0.2.0 | 2,890 B | `53144f7ba6c636513744648c13e9b737dba21c7b9a1045bbbeb9e12b` |

*(Preprod parameterized script addresses, policy IDs, and live explorer transaction hashes are recorded in `deployments/preprod.json` once `deploy-preprod` is executed against a funded Preprod wallet.)*

---

## Specification, Security & Pitch

- **Protocol Specification & Threat Model (S1–S11):** [`spec/sandflux.md`](spec/sandflux.md)
- **Business Pitch Deck:** [`pitch/sandflux-pitch.pdf`](pitch/sandflux-pitch.pdf)

---

## Team

- **Fadhlullah Mustapha** (`@JUICEWRLD998`) — Protocol Architecture, Aiken Smart Contracts, Off-Chain MeshJS SDK & Frontend
