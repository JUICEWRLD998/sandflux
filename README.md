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

## Deployed Contracts & Live Transactions (Cardano Preprod)

All validators are deployed live on **Cardano Preprod** with full machine-readable metadata in [`deployments/preprod.json`](deployments/preprod.json).

### Live Preprod Script Addresses & Policy IDs

| Contract | Source | Policy ID / Script Hash | Preprod Script Address |
|---|---|---|---|
| `bond_market` (`mint`, `spend`) | Sandflux | `e00aadbd864cb43c703280bdb8b94d2c17d96a874d350ed2ae87e4b3` | `addr_test1wrsq4tdasextg0rsx2qtmw9ef5kp0kt2saxn2rkj46r7fvc29lnvu` |
| `receipt_auth` (`mint`, `withdraw`, `publish`) | Sandflux | `d26029a7b4bde57ca583c4adcf330a43f529217da9a8d873991aea03` | `stake_test17rfxq2d8kj772l99s0z2mnenpfpl22fp0k563krnnydw5qcytsff8` |
| `receipt_swap` (`spend`) | Sandflux | `52b92fba2a75964bdf892fe9e3d09851865c1c7bf49161ea415ada84` | `addr_test1wpftjta69f6evj7l3yh7nc7snpgcvhqu006fzc02g9dd4pqk88eh0` |
| `bond_proceeds_depositor` (`withdraw`, `publish`) | Sandflux | `579ecabf10aff8ad7e87e46326ac992a54828521fc5c54770bc7b869` | Delegated `smart_wallet` depositor script |
| `linear_vesting` (`spend`) | ContractsLibrary v0.2.0 | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` | Live Bond UTxO: `addr_test1zq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvd5kt2dtkqh5370ted9getlqhkyjl8ykqsqunqqc829kcsq79gw8z` |
| `smart_wallet` (Issuer POL Treasury) | ContractsLibrary v0.2.0 | `f0cd3344ed702991ef9cdae10436970503657e43ee762b0d7a29958f` | `addr_test1wrcv6v6ya4czny00nndwzppkjuzsxet7g0h8v2cd0g5etrcdj5856` |
| `lovelace_spending_period_limit` | ContractsLibrary v0.2.0 | `7d402047d952ffc277a90a23053155cef3da368c2d9f9241ac9c78c4` | Delegated `smart_wallet` spender script |
| `settings` (Protocol Governance) | ContractsLibrary v0.2.0 | `50bd161a4473463ce59b4ac93ad88c2294a22ea2b1cbfd39f31f213e` | `addr_test1wpgt69s6g3e5v089nd9vjwkc3s3ffg3w52cuhlfe7v0jz0seseye0` |
| `sFLUX` Demo Project Token | Native Script | `afbc6832610c3707a019ad2f5538a8d4850e1d2ed561f83c8f995ed6` | Asset name hex `73464c5558` (`sFLUX`) |

### Verifiable Live Preprod Explorer Transactions

| Step | Action | Cardanoscan Preprod Transaction |
|---|---|---|
| 1 | Launch `ContractsLibrary/settings` | [`2836c45f...0fd274a`](https://preprod.cardanoscan.io/transaction/2836c45f35c4078f94c597c1b53bc96d3d30ff077762847f32c215e7d0fd274a) |
| 2 | Register `receipt_auth` withdraw-0 stake script | [`30d5aef1...729d70`](https://preprod.cardanoscan.io/transaction/30d5aef113da27c3a2c60f3cbf0aaa088acef7822982b7b29fd731a560729d70) |
| 3 | Publish CIP-33 `bond_market` reference script | [`05f11da9...fb1e44`](https://preprod.cardanoscan.io/transaction/05f11da9fd4c4cabc8fef30b893f51c644b74f1f94fe80a28e35987133fb1e44) |
| 4 | Publish CIP-33 `receipt_auth` reference script | [`5ebb12b4...4c5995`](https://preprod.cardanoscan.io/transaction/5ebb12b4ab0346e7a3ba2cc6901d9522bacfff409e7c5483dd9cdf58214c5995) |
| 5 | Launch Issuer `smart_wallet` M-of-N config + mint treasury | [`3134fded...ae7b67`](https://preprod.cardanoscan.io/transaction/3134fdedfe078a9f6682dfca60568b2898cc23ba106f5525ba8d021589ae7b67) |
| 6 | Create Live POL Bond Market (`sFLUX` / `ADA`) | [`d1baa6aa...4ca48`](https://preprod.cardanoscan.io/transaction/d1baa6aa70fde3fa0c097c2e2ccbb83af5c1672f04bb491ed77811d042e4ca48) |
| 7 | **Atomic 4-Contract `BuyBond`** (`settings` + `bond_market` + `smart_wallet` + `bond_proceeds_depositor` + `receipt_auth` + `linear_vesting`) | [`de939b62...50af0c`](https://preprod.cardanoscan.io/transaction/de939b62ed9cd691a796bb7524fa24b8a57c73a7e53fea85327b585d6750af0c) |
| 8 | Secondary OTC `ListReceipt` (`receipt_swap`) | [`351ef6e9...3117e8`](https://preprod.cardanoscan.io/transaction/351ef6e93537fbd139c749b47509c50c88bb6147c5d03c673a0fb85b2b3117e8) |
| 9 | Secondary OTC `BuyReceipt` (0.5% fee, OutputRef tags) | [`f3b7a85a...54bdaa`](https://preprod.cardanoscan.io/transaction/f3b7a85a530ddd2ce6c87b6bcc985a9e6cf74dbc84666b7d363b78dca354bdaa) |

---

## Specification, Security & Pitch

- **Protocol Specification & Threat Model (S1–S11):** [`spec/sandflux.md`](spec/sandflux.md)
- **Business Pitch Deck:** [`pitch/sandflux-pitch.pdf`](pitch/sandflux-pitch.pdf)

---

## Team

- **Fadhlullah Mustapha** (`@JUICEWRLD998`) — Protocol Architecture, Aiken Smart Contracts, Off-Chain MeshJS SDK & Frontend
