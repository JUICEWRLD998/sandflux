# Sandflux

**Oracle-free Protocol-Owned Liquidity (POL) bonding and liquid vesting exchange for Cardano.**

Sandflux lets Cardano protocols and DAOs acquire permanent treasury liquidity (ADA, stablecoins, or DEX LP tokens) by selling oracle-free Sequential Dutch Auction (SDA) vested bonds at zero DEX slippage. Buyers receive transferable **Liquid Vesting Receipt NFTs** backed by unmodified `ContractsLibrary/linear_vesting` UTxOs that unlock per second and trade peer-to-peer on a trustless secondary OTC orderbook without creating spot sell pressure.

- **Live Preprod Web App:** [https://sandflux.vercel.app](https://sandflux.vercel.app/)
- **Live Preprod Atomic 4-Contract `BuyBond` Tx:** [`de939b62...50af0c`](https://preprod.cardanoscan.io/transaction/de939b62ed9cd691a796bb7524fa24b8a57c73a7e53fea85327b585d6750af0c)
- **Live Preprod Secondary OTC `BuyReceipt` Tx:** [`f3b7a85a...54bdaa`](https://preprod.cardanoscan.io/transaction/f3b7a85a530ddd2ce6c87b6bcc985a9e6cf74dbc84666b7d363b78dca354bdaa)
- **Formal Protocol Spec & Threat Model (S1–S11):** [`spec/sandflux.md`](spec/sandflux.md)
- **Business Model & Profitability Deck (PDF):** [`pitch/sandflux-pitch.pdf`](pitch/sandflux-pitch.pdf)
- **Preprod Deployment Manifest:** [`deployments/preprod.json`](deployments/preprod.json)

![Sandflux Bond Markets — Light Institutional Interface](docs/screenshots/markets-light.png)

---

## Quick Start (3 Commands)

### Prerequisites

- [Aiken](https://aiken-lang.org) `v1.1.24`
- [Node.js](https://nodejs.org) `>= 22`
- [just](https://just.systems)
- [Yaci DevKit](https://devkit.yaci.xyz) (`npm install -g @bloxbean/yaci-devkit`) for ephemeral local devnet integration tests

```bash
# 1. Compile all Aiken Plutus V3 validators into blueprint/plutus.json and build the MeshJS SDK
just build

# 2. Run all on-chain tests (453 checks), off-chain unit tests (6 tests),
#    and the 8-scenario live Yaci DevKit integration suite (7 tests)
just test

# 3. Start the Preprod frontend (copy .env.example first and optionally set a Demeter/Blockfrost key;
#    defaults to public Koios Preprod when blank)
cp frontend/.env.example frontend/.env.local
just frontend
```

The frontend serves on `http://localhost:5173`. Press `Cmd+K` / `Ctrl+K` to open the command menu, or toggle between Light and Dark themes in the top bar.

---

## Why Sandflux: The Cardano POL & Vesting Gap

### The Ecosystem Problem

Cardano DeFi protocols currently rely on inflationary liquidity-mining emissions to rent TVL on DEXs. Mercenary LPs farm rewards, sell immediately into thin pools, and exit as soon as emissions slow. Meanwhile, treasury vesting positions are locked in non-transferable scripts — forcing early-exit holders to dump spot supply or hedge inefficiently.

Measured across Cardano ecosystem benchmarks (AlphaGrowth):
- **Incentives & Points:** `28.8 / 100` — no native oracle-free POL bonding primitive exists on Cardano.
- **RWA & Tokenization:** `42.5 / 100` — locked vesting schedules lack standardized transferable bearer instruments.
- **Multisig & Treasury:** `43.8 / 100` — token sales rarely route proceeds directly into policy-guarded smart treasuries.

### How Sandflux Solves It

1. **Oracle-Free Sequential Dutch Auction (SDA) Bonding:** Market prices decay deterministically per second down to `min_price` until a buyer fills, then bump linearly by `bump_per_unit * payout_qty` up to `max_price`. No external oracle feeds, no keeper bots, and no oracle manipulation surface.
2. **Zero-Contention Liquid Vesting Receipt NFTs:** Each fill mints a unique 1-of-1 `receipt_auth` NFT (`bond_id = blake2b_224(seed_tx_hash || seed_out_ix)`) and locks payout tokens into an **unmodified `ContractsLibrary/linear_vesting` UTxO** keyed by `stake_credential = Inline(VerificationKey(bond_id))` and `beneficiary = Script(receipt_auth)`. Every bond lives on its own independent UTxO (zero global concurrency contention) and can be claimed incrementally or sold on the secondary OTC desk without touching the vesting UTxO.
3. **Governed Treasury Routing:** Net bond proceeds deposit atomically into the issuer's **unmodified `ContractsLibrary/smart_wallet`** guarded by M-of-N signers, `lovelace_spending_period_limit`, and Sandflux's stateful `bond_proceeds_depositor` hook tracking `{ total_raised, fill_count }`.

### Customer, Revenue Model & Path to Profitability

- **Paying Customers:** Cardano DeFi protocols, DAOs, and token-launching teams seeking permanent ADA / stablecoin / LP liquidity without paying DEX price impact or renting mercenary TVL; secondary-market bond buyers purchasing vested tokens at a discount to spot.
- **On-Chain Revenue Model:** Protocol-enforced ceiling fees governed by timelocked `ContractsLibrary/settings`:
  - **2.50% (`250 bps`)** on every primary `BuyBond` fill (`on-chain/lib/sandflux/pricing.ak:47`, `on-chain/validators/bond_market.ak:230`).
  - **0.50% (`50 bps`)** on every secondary OTC `BuyReceipt` settlement (`on-chain/validators/receipt_swap.ak:43`).
- **Unit Economics & Breakeven:** At ~$200/month operating overhead (Demeter RPC + static frontend hosting), Sandflux breaks even at **$96,000/year in primary bond volume** (~$8,000/month — a single small DAO liquidity campaign). At $5M/year in Cardano POL bonding volume (a fraction of Bond Protocol / Olympus Pro's $500M+ EVM benchmark), protocol revenue reaches **$125,000/year** at >95% gross margin. See [`pitch/sandflux-pitch.pdf`](pitch/sandflux-pitch.pdf) for full financial projections.

---

## Architecture & `ContractsLibrary` v0.2.0 Composition

Sandflux starts from the untouched `cardano-init --contracts-library -d yaci` scaffold (root commit `6ead77b`) and composes **three unmodified `ContractsLibrary` v0.2.0 contracts** (`settings`, `smart_wallet`, `linear_vesting`) plus `lovelace_spending_period_limit` alongside **four new Aiken Plutus V3 validators** inside one atomic `BuyBond` transaction.

```mermaid
flowchart LR
  Buyer["Buyer (Quote Asset: ADA / USDM / LP)"] --> Tx["Single Atomic BuyBond Tx\n(~1.20M Mem · 8.5% tx budget · CIP-33 ref scripts)"]

  Settings["ContractsLibrary/settings\n(Ref Input · 0 ExUnits)\nfee_bps · max_tx_window · paused"] -.-> Tx

  Tx --> BM["bond_market (Custom V3)\nSDA decay · ceiling math · bump"]
  Tx --> RA["receipt_auth (Custom V3)\nMint 1-of-1 Receipt NFT (bond_id)"]
  Tx --> LV["ContractsLibrary/linear_vesting\n(Unmodified · 0 ExUnits on lock)\nbeneficiary = Script(receipt_auth)"]
  Tx --> SW["ContractsLibrary/smart_wallet\n(Unmodified · Deposit)\nM-of-N + period spend cap"]
  SW --- BPD["bond_proceeds_depositor (Custom Hook)\nVerify provenance · { total_raised, fill_count }"]

  RA -->|"Transferable Bearer NFT"| Holder["Holder or Secondary OTC\n(receipt_swap · 0.5% fee)"]
  Holder -->|"withdraw-0 proof"| LV
```

### Pluggable Authorization Finding (`ContractsLibrary` `ARCHITECTURE.md` §3)

`ContractsLibrary`'s `ARCHITECTURE.md` §3 poses an open question on whether pluggable `Credential` authorization is worth its on-chain cost in real dApps. Sandflux provides a concrete empirical answer:

1. **Zero Library Forks Required:** By passing `beneficiary = Script(receipt_auth)` into unmodified `linear_vesting` and pairing it with `stake_credential = Inline(VerificationKey(bond_id))`, `linear_vesting`'s built-in `same_instance` invariant automatically preserves the `bond_id` tag across every partial claim (`on-chain/lib/sandflux/vesting_check.ak:20`). Transferable liquid vesting requires **zero changes** to `linear_vesting.ak`.
2. **Closing the Unvalidated-Lock Footgun:** Because `linear_vesting` does not run on initial lock, `receipt_auth.mint` validates the exact vesting output address, inline `VestingDatum`, and initial token funding atomically at mint time (`on-chain/validators/receipt_auth.ak:41-68`), closing threat `S7` on-chain.
3. **Budget & Size Feasibility:** Inlining all four Plutus V3 scripts in `BuyBond` exceeded Cardano's 16,384-byte transaction size limit (`18,813 B`). Publishing `bond_market` and `receipt_auth` as **CIP-33 reference scripts** (`off-chain/src/protocol.ts:535`) cut ~8.6 KB off transaction size while keeping `bond_market.spend` execution at **`1.20M Mem / 405M CPU`** (~8.5% of Cardano's 14M Mem per-tx ceiling).

### Explicit Separation: Open-Source Reuse vs. New Sandflux Code

| Component | Origin | File / Package | Role |
|---|---|---|---|
| `linear_vesting` | **Unmodified** [`ContractsLibrary`](https://github.com/input-output-hk/contracts-library) v0.2.0 | `@contracts-library/meshjs` / `contracts-library-aiken` | Per-bond zero-contention linear token vesting with `same_instance` stake-credential preservation. |
| `smart_wallet` + `lovelace_spending_period_limit` | **Unmodified** `ContractsLibrary` v0.2.0 | `@contracts-library/meshjs` / `contracts-library-aiken` | Governed issuer POL treasury with M-of-N signer floor and periodic lovelace spend caps. |
| `settings` | **Unmodified** `ContractsLibrary` v0.2.0 | `@contracts-library/meshjs` / `contracts-library-aiken` | Timelocked (`Propose` -> `Apply`) governance for `ProtocolSettings` and `WalletConfig`. |
| `bond_market.ak` | **New (Sandflux)** | [`on-chain/validators/bond_market.ak`](on-chain/validators/bond_market.ak) (367 lines) | Multi-validator (`mint`, `spend`) for oracle-free SDA POL markets (`CreateMarket`, `BuyBond`, `CloseMarket`). |
| `receipt_auth.ak` | **New (Sandflux)** | [`on-chain/validators/receipt_auth.ak`](on-chain/validators/receipt_auth.ak) (142 lines) | Multi-validator (`mint`, `withdraw`, `publish`) minting Receipt NFTs, validating vesting locks, authorizing `linear_vesting.Claim` via withdraw-0, and blocking deregistration DoS. |
| `receipt_swap.ak` | **New (Sandflux)** | [`on-chain/validators/receipt_swap.ak`](on-chain/validators/receipt_swap.ak) (92 lines) | Trustless fixed-price OTC escrow (`BuyReceipt`, `CancelListing`) with OutputReference-tagged anti-double-satisfaction payouts. |
| `bond_proceeds_depositor.ak` | **New (Sandflux)** | [`on-chain/validators/bond_proceeds_depositor.ak`](on-chain/validators/bond_proceeds_depositor.ak) (90 lines) | Stateful `smart_wallet` `depositors` withdraw-0 hook verifying bond provenance and maintaining `{ total_raised, fill_count }`. |
| `pricing.ak`, `vesting_check.ak`, `types.ak` | **New (Sandflux)** | [`on-chain/lib/sandflux/`](on-chain/lib/sandflux/) (320 lines) | Exact integer SDA decay, ceiling quote/fee math, deterministic 28-byte `blake2b_224` IDs, and vesting output validation. |
| Off-Chain MeshJS v2 SDK & E2E | **New (Sandflux)** | [`off-chain/src/`](off-chain/src/) | Browser-safe TypeScript SDK (`protocol.ts`, `market.ts`, `vesting.ts`, `secondary.ts`, `attacks.ts`), CIP-33 reference script publisher, Preprod deploy script, and 8-scenario Yaci DevKit test suite. |
| Preprod Frontend | **New (Sandflux)** | [`frontend/src/`](frontend/src/) | Institutional Light/Dark trading & portfolio web app (Vite 6, React 19, Tailwind v4, Recharts, Motion, NumberFlow, cmdk, Sonner) with live Blockfrost/Demeter/Koios tip polling and CIP-30 Preprod wallet connector. |

---

## Product Interface Walkthrough

### 1. Bond Markets & Live SDA Order Desk (Light & Dark Modes)

Live Recharts Sequential Dutch Auction decay curve with spot/floor reference lines, sticky Bonding Order Ticket with rolling `NumberFlow` quotes, 2x2 single-transaction Atomic Settlement strip, and confirmed Preprod fills table.

![Sandflux Bond Markets — Dark Mode](docs/screenshots/markets-dark.png)

### 2. Liquid Vesting Portfolio

Live per-second streaming progress bars (`Claimed`, `Claimable`, `Streaming`) per Receipt NFT, one-click `Claim Unlocked` / `Claim All & Burn NFT`, clickable Cardanoscan vesting UTxO links, and inline `Sell Receipt OTC` listing.

![Sandflux Liquid Vesting Portfolio](docs/screenshots/portfolio.png)

### 3. Secondary OTC Escrow Desk (`receipt_swap`)

Discount orderbook for active vesting Receipt NFTs comparing Ask Price vs. Spot Reference and remaining maturity, with verified Preprod escrow explorer links (`ListReceipt` and `BuyReceipt`).

![Sandflux Secondary OTC Orderbook](docs/screenshots/secondary-otc.png)

### 4. POL Treasury, Governance & Contract Registry

Live `ContractsLibrary/smart_wallet` balances, period spend guard utilization meters, interactive `ContractsLibrary/settings` timelock proposal workflow, all 8 deployed Preprod Plutus V3 validator hashes, live Preprod L1 UTxO sync status, and a slide-over Plutus V3 Invariant Verifier drawer (`S1`–`S5`).

![Sandflux POL Treasury & Governance](docs/screenshots/treasury-governance.png)

---

## Live Cardano Preprod Deployment & Verification

Every validator, CIP-33 reference script, issuer treasury, bond market, atomic `BuyBond`, and secondary OTC `ListReceipt` -> `BuyReceipt` flow is deployed and confirmed on **Cardano Preprod** (`networkId = 0`). Machine-readable manifest: [`deployments/preprod.json`](deployments/preprod.json).

### Deployed Script Addresses & Policy IDs

| Contract | Origin | Policy ID / Script Hash | Preprod Address / Stake Credential |
|---|---|---|---|
| `bond_market` (`mint`, `spend`) | Sandflux | `e00aadbd864cb43c703280bdb8b94d2c17d96a874d350ed2ae87e4b3` | [`addr_test1wrsq4tdasextg0rsx2qtmw9ef5kp0kt2saxn2rkj46r7fvc29lnvu`](https://preprod.cardanoscan.io/address/addr_test1wrsq4tdasextg0rsx2qtmw9ef5kp0kt2saxn2rkj46r7fvc29lnvu) |
| `receipt_auth` (`mint`, `withdraw`, `publish`) | Sandflux | `d26029a7b4bde57ca583c4adcf330a43f529217da9a8d873991aea03` | [`stake_test17rfxq2d8kj772l99s0z2mnenpfpl22fp0k563krnnydw5qcytsff8`](https://preprod.cardanoscan.io/tokenPolicy/d26029a7b4bde57ca583c4adcf330a43f529217da9a8d873991aea03) |
| `receipt_swap` (`spend`) | Sandflux | `52b92fba2a75964bdf892fe9e3d09851865c1c7bf49161ea415ada84` | [`addr_test1wpftjta69f6evj7l3yh7nc7snpgcvhqu006fzc02g9dd4pqk88eh0`](https://preprod.cardanoscan.io/address/addr_test1wpftjta69f6evj7l3yh7nc7snpgcvhqu006fzc02g9dd4pqk88eh0) |
| `bond_proceeds_depositor` (`withdraw`, `publish`) | Sandflux | `579ecabf10aff8ad7e87e46326ac992a54828521fc5c54770bc7b869` | Registered `smart_wallet` depositor script |
| `linear_vesting` (`spend`) | ContractsLibrary v0.2.0 | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` | Live Bond UTxO: [`addr_test1zq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvd5kt2dtkqh5370ted9getlqhkyjl8ykqsqunqqc829kcsq79gw8z`](https://preprod.cardanoscan.io/address/addr_test1zq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvd5kt2dtkqh5370ted9getlqhkyjl8ykqsqunqqc829kcsq79gw8z) |
| `smart_wallet` (Issuer POL Treasury) | ContractsLibrary v0.2.0 | `f0cd3344ed702991ef9cdae10436970503657e43ee762b0d7a29958f` | [`addr_test1wrcv6v6ya4czny00nndwzppkjuzsxet7g0h8v2cd0g5etrcdj5856`](https://preprod.cardanoscan.io/address/addr_test1wrcv6v6ya4czny00nndwzppkjuzsxet7g0h8v2cd0g5etrcdj5856) |
| `lovelace_spending_period_limit` | ContractsLibrary v0.2.0 | `7d402047d952ffc277a90a23053155cef3da368c2d9f9241ac9c78c4` | Registered `smart_wallet` spender script |
| `settings` (Protocol Governance) | ContractsLibrary v0.2.0 | `50bd161a4473463ce59b4ac93ad88c2294a22ea2b1cbfd39f31f213e` | [`addr_test1wpgt69s6g3e5v089nd9vjwkc3s3ffg3w52cuhlfe7v0jz0seseye0`](https://preprod.cardanoscan.io/address/addr_test1wpgt69s6g3e5v089nd9vjwkc3s3ffg3w52cuhlfe7v0jz0seseye0) |
| `sFLUX` Demo Project Token | Native Script | `afbc6832610c3707a019ad2f5538a8d4850e1d2ed561f83c8f995ed6` | Asset name hex `73464c5558` (`sFLUX`) |

### Confirmed Live Preprod Transactions (Read-Only Verification Without Keys)

| # | On-Chain Action | Cardanoscan Preprod Transaction |
|---|---|---|
| 1 | Launch `ContractsLibrary/settings` governance UTxO | [`2836c45f35c4078f94c597c1b53bc96d3d30ff077762847f32c215e7d0fd274a`](https://preprod.cardanoscan.io/transaction/2836c45f35c4078f94c597c1b53bc96d3d30ff077762847f32c215e7d0fd274a) |
| 2 | Register `receipt_auth` withdraw-0 stake script | [`30d5aef113da27c3a2c60f3cbf0aaa088acef7822982b7b29fd731a560729d70`](https://preprod.cardanoscan.io/transaction/30d5aef113da27c3a2c60f3cbf0aaa088acef7822982b7b29fd731a560729d70) |
| 3 | Publish CIP-33 `bond_market` reference script (`#0`) | [`05f11da9fd4c4cabc8fef30b893f51c644b74f1f94fe80a28e35987133fb1e44`](https://preprod.cardanoscan.io/transaction/05f11da9fd4c4cabc8fef30b893f51c644b74f1f94fe80a28e35987133fb1e44) |
| 4 | Publish CIP-33 `receipt_auth` reference script (`#0`) | [`5ebb12b4ab0346e7a3ba2cc6901d9522bacfff409e7c5483dd9cdf58214c5995`](https://preprod.cardanoscan.io/transaction/5ebb12b4ab0346e7a3ba2cc6901d9522bacfff409e7c5483dd9cdf58214c5995) |
| 5 | Mint Issuer `smart_wallet` treasury + register spender & depositor | [`3134fdedfe078a9f6682dfca60568b2898cc23ba106f5525ba8d021589ae7b67`](https://preprod.cardanoscan.io/transaction/3134fdedfe078a9f6682dfca60568b2898cc23ba106f5525ba8d021589ae7b67) |
| 6 | Create Live POL Bond Market (`sFLUX` / `ADA`) | [`d1baa6aa70fde3fa0c097c2e2ccbb83af5c1672f04bb491ed77811d042e4ca48`](https://preprod.cardanoscan.io/transaction/d1baa6aa70fde3fa0c097c2e2ccbb83af5c1672f04bb491ed77811d042e4ca48) |
| 7 | **Atomic 4-Contract `BuyBond`** (`settings` + `bond_market` + `smart_wallet` + `bond_proceeds_depositor` + `receipt_auth` + `linear_vesting`) | [`de939b62ed9cd691a796bb7524fa24b8a57c73a7e53fea85327b585d6750af0c`](https://preprod.cardanoscan.io/transaction/de939b62ed9cd691a796bb7524fa24b8a57c73a7e53fea85327b585d6750af0c) |
| 8 | Secondary OTC `ListReceipt` in `receipt_swap` escrow | [`351ef6e93537fbd139c749b47509c50c88bb6147c5d03c673a0fb85b2b3117e8`](https://preprod.cardanoscan.io/transaction/351ef6e93537fbd139c749b47509c50c88bb6147c5d03c673a0fb85b2b3117e8) |
| 9 | Secondary OTC `BuyReceipt` (0.5% fee, OutputRef tags) | [`f3b7a85a530ddd2ce6c87b6bcc985a9e6cf74dbc84666b7d363b78dca354bdaa`](https://preprod.cardanoscan.io/transaction/f3b7a85a530ddd2ce6c87b6bcc985a9e6cf74dbc84666b7d363b78dca354bdaa) |

---

## Security Model (`S1`–`S11`) & Test Verification

Full formal specification and mathematical invariants live in [`spec/sandflux.md`](spec/sandflux.md). Every threat class has dedicated negative ("must-reject") Aiken tests and/or live on-chain Yaci DevKit rejection tests.

### Threat Coverage Matrix

| ID | Attack Vector | On-Chain Enforcement Pointer | Verification |
|---|---|---|---|
| **S1** | Validity-range price gaming / expired market fill | `on-chain/validators/bond_market.ak:210` (`valid_until - valid_from <= settings.max_tx_window_ms`) | Aiken must-reject tests (`s1_fail_wide_validity_window`, `s1_fail_expired_market`) |
| **S2** | Vesting backdate or beneficiary spoofing | `on-chain/lib/sandflux/vesting_check.ak:20` + `bond_market.ak` exact `VestingDatum` match | Aiken must-reject (`s2_fail_*`) + live Yaci DevKit rejection (`off-chain/src/attacks.ts`) |
| **S3** | Quote or protocol fee underpayment (even by 1 lovelace) | `on-chain/lib/sandflux/pricing.ak:40-47` (`quote_amount_ceil`, `fee_ceil`) | Aiken must-reject (`s3_fail_*`) + 400 fuzz checks + live Yaci DevKit rejection |
| **S4** | Decoy `settings` or decoy `smart_wallet` substitution | Token-authenticated `settings` ref input + `smart_wallet` NFT check in `bond_market.ak` | Aiken must-reject tests (`s4_fail_*`) |
| **S5** | Cross-NFT vesting claim theft (double satisfaction) | `on-chain/validators/receipt_auth.ak:23,115` (`inputs_hold_nft` matched to `bond_id` stake credential) | Aiken must-reject (`s5_fail_*`) + live Yaci DevKit rejection (`off-chain/src/attacks.ts:313`) |
| **S6** | Premature Receipt NFT burn while vesting still locked | `on-chain/validators/receipt_auth.ak` burn guard requiring zero locked vesting output | Aiken must-reject tests (`s6_fail_*`) |
| **S7** | Underfunded standalone vesting wrap | `on-chain/validators/receipt_auth.ak` upfront token funding check on `MintReceipt` | Aiken must-reject tests (`s7_fail_*`) |
| **S8** | `receipt_auth` stake-credential deregistration DoS | `on-chain/validators/receipt_auth.ak` `publish` handler rejects `DeregisterCredential` | Aiken must-reject tests (`s8_fail_*`) |
| **S9** | Order-splitting price arbitrage | `on-chain/lib/sandflux/pricing.ak:40,61` (ceiling math + linear `bump_per_unit * qty`) | 100-iteration fuzz proof `prop_anti_splitting_universal` (`pricing.test.ak`) |
| **S10** | Secondary OTC double-satisfaction payout reuse | `on-chain/validators/receipt_swap.ak:55,70` (`OutputReference`-tagged seller & fee datums) | Aiken must-reject tests (`s10_fail_*`) + live Preprod `BuyReceipt` |
| **S11** | Unauthorized market close or pause bypass | Issuer signature check in `bond_market.ak` (close allowed when paused; buy blocked) | Aiken unit & must-reject tests (`s11_fail_*`) |

### Latest Verified Test Run Results

| Suite | Command | Result |
|---|---|---|
| On-Chain Aiken (`aiken check`) | `just test-on-chain` | **453 checks passed** (53 unit & adversarial S1–S11 + 400 fuzz iterations across 4 properties), `0 errors, 0 warnings` |
| Off-Chain Pricing Unit Tests | `just test-off-chain` | **6 / 6 passed** (`off-chain/src/pricing.test.ts` exact parity with `pricing.ak`) |
| Yaci DevKit Live E2E Suite | `CARDANO_INIT_REQUIRE_DEVNET=1 just test-integration` | **7 / 7 Vitest tests passed** across all 8 live scenarios (setup, market creation, 4-contract atomic `BuyBond`, partial `ClaimBond`, secondary OTC `ListReceipt` + `BuyReceipt`, post-transfer full `ClaimBond` + NFT burn, live S2/S3/S5 rejections, timelocked `settings` `Propose` -> `Apply` + `smart_wallet` spend) |
| Frontend Production Build | `cd frontend && npm run build` | **0 errors** (`tsc -b && vite build`) |

---

## Live On-Chain vs. Interactive Frontend Scope

To keep documentation transparent and unambiguous:

| Layer | Status | Details |
|---|---|---|
| On-chain Plutus V3 validators (`on-chain/`) | **Live on Preprod & Yaci DevKit** | All 4 custom validators + 3 unmodified `ContractsLibrary` contracts compiled, tested, and executed on-chain (`deployments/preprod.json`, 11 confirmed Preprod transactions). |
| Off-chain MeshJS v2 SDK (`off-chain/`) | **Live on Preprod & Yaci DevKit** | Real tx builders (`protocol.ts`, `market.ts`, `vesting.ts`, `secondary.ts`, `attacks.ts`) executed by `deploy-preprod.ts` and `sandflux.integration.test.ts`. |
| Frontend chain & contract reader (`frontend/src/lib/preprod.ts`) | **Live Preprod L1 HTTP** | Queries real Cardano Preprod slot/block height AND fetches live deployed UTxOs + Plutus inline datums (`bond_market`, `smart_wallet` depositor ledger, `settings`, `linear_vesting`, `receipt_swap`) via `VITE_DEMETER_API_KEY`, `VITE_BLOCKFROST_API_KEY`, or public Koios Preprod. |
| Frontend CIP-30 connector (`frontend/src/lib/wallet.ts`) | **Live Browser Detection** | Detects installed CIP-30 extensions (Eternl, Lace, Nami, Vespr, Flint, Yoroi), reads network ID, and surfaces a persistent warning banner if connected to Mainnet. |
| Frontend interactive order & vesting desk (`frontend/src/views/`) | **Live-Hydrated Preprod State + Local Simulator** | Hydrates the live Preprod `sFLUX` market, `smart_wallet` raised totals, `settings` parameters, and `linear_vesting` lock straight from Preprod L1, and runs an exact BigInt mirror of `pricing.ak` (`sdaMath.ts`) so reviewers can test every bonding, streaming, OTC, and governance flow without needing preprod tADA or a wallet extension (simulated fills are explicitly badged and never generate dead explorer links). |

---

## What's Next: Mainnet & Post-Hackathon Roadmap

1. **Phase 1 — Mainnet Security Audit & Pilot Launch (Weeks 1–4):**
   - Complete an external Plutus V3 audit review of `bond_market.ak`, `receipt_auth.ak`, `receipt_swap.ak`, and `bond_proceeds_depositor.ak`.
   - Publish immutable CIP-33 reference scripts on Cardano Mainnet and onboard the first 3 Cardano DAO / DeFi POL pilot markets.
2. **Phase 2 — Direct Browser CIP-30 Transaction Submission & Multi-Asset Markets (Months 2–3):**
   - Wire `off-chain/src/{market,vesting,secondary}.ts` directly into browser CIP-30 wallet signing so buyers submit real Preprod/Mainnet transactions straight from `frontend/`.
   - Enable stablecoin (`USDM`, `DJED`) and DEX LP-token quote assets alongside ADA in `bond_market`.
3. **Phase 3 — Receipt NFT Composability & Indexer Scaling (Months 4–6):**
   - Add a dedicated Kupo / Dolos / Tx3 indexer sync layer for sub-second multi-market orderbooks and live secondary OTC discovery.
   - Integrate Liquid Vesting Receipt NFTs as recognized collateral in Cardano lending protocols and treasury analytics tools.
4. **Phase 4 — Upstream `ContractsLibrary` Contributions (Ongoing):**
   - Contribute the transferable-vesting `receipt_auth` pattern and stateful `bond_proceeds_depositor` hook back to `ContractsLibrary` as reusable reference compositions.

---

## Repository Structure

```text
sandflux/
├── AGENTS.md                         # cardano-init build instructions (untouched from Commit #1)
├── Justfile                          # Top-level orchestration: just build | just test | just frontend
├── LICENSE                           # MIT License
├── README.md                         # Project overview, architecture, live Preprod proofs, roadmap
├── deployments/
│   └── preprod.json                  # Live Cardano Preprod addresses, policy IDs, and tx hashes
├── docs/screenshots/                 # Production UI screenshots (Light/Dark Markets, Portfolio, OTC, Treasury)
├── spec/
│   ├── README.md                     # Spec index
│   └── sandflux.md                   # Formal specification, math invariants, threat model S1-S11
├── on-chain/
│   ├── aiken.toml                    # Aiken v1.1.24 + contracts-library-aiken v0.1.0 + fuzz v3.0.0
│   ├── lib/sandflux/                 # types.ak, pricing.ak, vesting_check.ak, test_helpers.ak, pricing.test.ak
│   └── validators/                   # bond_market.ak, receipt_auth.ak, receipt_swap.ak, bond_proceeds_depositor.ak (+ *.test.ak)
├── off-chain/
│   ├── scripts/deploy-preprod.ts     # Idempotent Cardano Preprod deployment & live tx runner
│   └── src/                          # MeshJS v2 SDK, adversarial tx builders, pricing.test.ts, sandflux.integration.test.ts
├── devnet/                           # Yaci DevKit ephemeral devnet harness (cardano-init)
├── frontend/
│   ├── .env.example                  # Preprod provider key template (Blockfrost / Demeter / Koios)
│   └── src/                          # Vite 6 + React 19 + Tailwind v4 institutional Preprod web app
└── pitch/
    ├── sandflux-pitch.html           # Pitch deck source
    └── sandflux-pitch.pdf            # Rendered investor & profitability pitch deck PDF
```

---

## Team

- **Fadhlullah Mustapha (`@JUICEWRLD998`)** — Protocol Architecture, Aiken Plutus V3 Smart Contracts, MeshJS v2 Off-Chain SDK, Preprod Deployment, and Frontend Engineering.

Built for the **Cardano DevX Hackathon 2026** using `cardano-init` and `ContractsLibrary` v0.2.0. Released under the [MIT License](LICENSE).
