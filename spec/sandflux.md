# Sandflux Protocol Specification

> **Protocol:** Sandflux — Oracle-Free POL Bonding & Liquid Vesting Exchange for Cardano  
> **Target Plutus Version:** Plutus V3 (Aiken `v1.1.24`, `aiken-lang/stdlib` `v4.0.0`, `input-output-hk/contracts-library-aiken` `v0.1.0`)

---

## 1. Overview

Sandflux enables Cardano protocols and DAOs to raise permanent treasury assets (ADA, stablecoins, or Protocol-Owned Liquidity LP tokens) at zero DEX slippage by selling **oracle-free Sequential Dutch Auction (SDA) vested bonds**.

Every bond purchase executes **atomically in a single Cardano transaction** that composes three unmodified `ContractsLibrary` contracts (`settings`, `smart_wallet`, `linear_vesting`) with Sandflux's custom validators:

1. Reads protocol fee, timing, and pause parameters from a `ContractsLibrary/settings` reference input.
2. Computes the conservative Dutch auction price from the transaction's validity lower bound and updates the `bond_market` state (decay + linear anti-splitting bump).
3. Routes net proceeds into the issuer's `ContractsLibrary/smart_wallet` via `Deposit`, invoking Sandflux's stateful `bond_proceeds_depositor` withdraw-0 hook to record on-chain fundraising provenance and totals.
4. Locks the buyer's discounted payout tokens in an **unmodified `ContractsLibrary/linear_vesting`** UTxO whose `beneficiary` is `Script(receipt_auth)` and whose stake credential is `Inline(VerificationKey(bond_id))`.
5. Mints a one-shot **Liquid Vesting Receipt NFT** `(receipt_auth_hash, bond_id)` to the buyer.

Because `linear_vesting` checks `authorization.is_authorized(datum.beneficiary)` via withdraw-0 and preserves the full address `(payment_credential, stake_credential)` across partial claims (`same_instance`), whoever holds the Receipt NFT can:
- Claim linearly vested tokens at any time directly from `linear_vesting` (zero contention per bond).
- Transfer or sell their unvested position atomically on Sandflux's trustless secondary OTC market (`receipt_swap`) without dumping spot tokens on a DEX.

Additionally, `receipt_auth` works standalone via `MintReceipt` ("Wrap Vesting"), allowing any user or protocol to wrap any well-formed, fully funded `ContractsLibrary/linear_vesting` stream into a transferable Receipt NFT while closing `linear_vesting`'s unvalidated-lock footgun on-chain.

---

## 2. Actors & Roles

| Actor | Role | Authorization Mechanism |
|---|---|---|
| **Protocol Admin** | Launches and governs the `ContractsLibrary/settings` UTxO (`fee_bps`, `secondary_fee_bps`, `fee_treasury`, `max_tx_window_ms`, `min_vesting_ms`, `paused`) via timelocked `Propose` → `Apply`. | Pluggable `Credential` (`settings` params) |
| **Issuer (Protocol / DAO)** | Launches a `smart_wallet` POL treasury, funds and creates a `bond_market`, and may close the market or recover expired unclaimed vesting after `recovery_time`. | Pluggable `Credential` (`MarketDatum.issuer`, `VestingDatum.locker`) |
| **Buyer** | Buys discounted vested bonds via `BuyBond`, receives a Receipt NFT `(receipt_auth_hash, bond_id)`, and claims vested tokens or lists the Receipt NFT for secondary sale. | Permissionless |
| **Secondary Buyer** | Purchases a listed Receipt NFT on `receipt_swap` (paying `ask_amount` split into seller net + protocol secondary fee) and immediately gains full claim rights over the underlying `linear_vesting` UTxO. | Permissionless |
| **Fee Treasury** | Receives `fee_bps` primary bonding fees and `secondary_fee_bps` secondary swap fees. | Address governed in `ProtocolSettings` |

---

## 3. Composed Contracts & Assets

### 3.1 `ContractsLibrary` Contracts (Unmodified)

| Contract | Role |
|---|---|
| `settings` | Holds timelocked `SettingsDatum { current: ProtocolSettings, next, next_apply }` identified by authentic `(settings_policy, settings_token_name)` NFT. Read via reference input. |
| `smart_wallet` | Issuer's governed POL treasury with M-of-N floor (via its own `settings`), delegated `lovelace_spending_period_limit` spender, and Sandflux's stateful `bond_proceeds_depositor` depositor hook. |
| `linear_vesting` | Holds each bond's payout tokens on a linear schedule `[start_time, end_time]` with `beneficiary = Script(receipt_auth_hash)` and `stake_credential = Some(Inline(VerificationKey(bond_id)))`. |

### 3.2 Custom Sandflux Validators

| Validator | Endpoints | Parameters |
|---|---|---|
| `receipt_auth` | `mint`, `withdraw`, `publish` | `linear_vesting_hash: ScriptHash` |
| `bond_market` | `mint`, `spend` | `settings_policy: PolicyId`, `settings_token_name: AssetName`, `linear_vesting_hash: ScriptHash`, `receipt_auth_hash: ScriptHash` |
| `receipt_swap` | `spend` | `settings_policy: PolicyId`, `settings_token_name: AssetName`, `receipt_auth_hash: ScriptHash` |
| `bond_proceeds_depositor` | `withdraw`, `publish` | `wallet: Credential`, `wallet_token_name: AssetName`, `bond_market_hash: ScriptHash`, `quote_policy: PolicyId`, `quote_name: AssetName` |

### 3.3 Deterministic One-Shot Identifiers

Both `market_id` (in `bond_market`) and `bond_id` (in `receipt_auth`) are derived deterministically as a 28-byte digest from a spent seed `OutputReference`:

```text
derive_unique_id(OutputReference { transaction_id, output_index })
  = blake2b_224(transaction_id || big_endian_uint16(output_index))
```

where `0 <= output_index < 65536`. Because `seed_ref` must be spent in `tx.inputs` and a UTxO can only be spent once on Cardano, every `market_id` and `bond_id` is globally unique and exactly 28 bytes (valid as a Cardano `VerificationKeyHash` for `Inline(VerificationKey(bond_id))`).

---

## 4. On-Chain Data Types

### 4.1 `ProtocolSettings` (stored in `SettingsDatum.current`)

```aiken
pub type ProtocolSettings {
  fee_bps: Int,            // Primary bond fee in bps; enforced 0 <= fee_bps <= 1000 (max 10%)
  secondary_fee_bps: Int,  // Secondary OTC fee in bps; enforced 0 <= secondary_fee_bps <= 500 (max 5%)
  fee_treasury: Address,   // Fee collector address
  max_tx_window_ms: Int,   // Maximum allowed (valid_until - valid_from) on BuyBond (> 0)
  min_vesting_ms: Int,     // Minimum vesting duration on CreateMarket (> 0)
  paused: Bool,            // Emergency pause for CreateMarket, BuyBond, BuyReceipt (never blocks Close/Cancel/Claim)
}
```

### 4.2 `MarketDatum` (inline datum on `bond_market` UTxO)

```aiken
pub type AssetClass {
  policy: PolicyId,
  name: AssetName,
}

pub type TreasuryTarget {
  SmartWalletTarget { policy: PolicyId, name: AssetName }
  AddressTarget { address: Address }
}

pub type MarketDatum {
  market_id: AssetName,
  issuer: Credential,
  treasury: TreasuryTarget,
  payout_asset: AssetClass,
  quote_asset: AssetClass,
  remaining_capacity: Int,
  max_payout_per_tx: Int,
  min_price: Int,          // Scaled by PRICE_SCALE = 1_000_000
  max_price: Int,          // Scaled by PRICE_SCALE = 1_000_000
  last_price: Int,         // Scaled by PRICE_SCALE = 1_000_000
  decay_per_sec: Int,      // Scaled by PRICE_SCALE = 1_000_000
  bump_per_unit: Int,      // Scaled by PRICE_SCALE = 1_000_000
  last_fill_time: Int,     // POSIX ms
  vesting_duration_ms: Int,
  recovery_grace_ms: Int,
  market_close_time: Int,  // POSIX ms
}
```

### 4.3 `ListingDatum` (inline datum on `receipt_swap` UTxO)

```aiken
pub type ListingDatum {
  seller: Credential,
  seller_address: Address,
  bond_id: AssetName,
  ask_asset: AssetClass,
  ask_amount: Int,
}
```

### 4.4 `ProceedsState` (mutable `Data` in `smart_wallet` `depositors` map)

```aiken
pub type ProceedsState {
  total_raised: Int,
  fill_count: Int,
}
```

---

## 5. Sequential Dutch Auction (SDA) Math

Let `PRICE_SCALE = 1_000_000` and `BPS_DENOM = 10_000`. All arithmetic is exact integer math.

Given a transaction with finite validity bounds `[valid_from, valid_until]` satisfying:
- `valid_from <= valid_until`
- `valid_until - valid_from <= settings.max_tx_window_ms`
- `valid_from >= datum.last_fill_time`
- `valid_until <= datum.market_close_time`

1. **Elapsed seconds (conservative floor on `valid_from`):**
   `elapsed_sec = (valid_from - datum.last_fill_time) / 1000`
2. **Decayed price (clamped at floor):**
   `decayed_price = max(datum.min_price, datum.last_price - datum.decay_per_sec * elapsed_sec)`
3. **Required gross quote payment (ceiling-rounded, strictly positive):**
   `required_quote = (payout_qty * decayed_price + PRICE_SCALE - 1) / PRICE_SCALE`
   Invariant: `required_quote > 0`.
4. **Protocol fee (ceiling-rounded when `fee_bps > 0`):**
   `protocol_fee = if fee_bps == 0 { 0 } else { (required_quote * fee_bps + 9_999) / 10_000 }`
   `issuer_net = required_quote - protocol_fee`
5. **Post-fill price bump (linear anti-splitting, clamped at ceiling):**
   `next_price = min(datum.max_price, decayed_price + datum.bump_per_unit * payout_qty)`
   Because the bump is strictly linear in `payout_qty`, splitting one purchase of `Q` units into `k` sequential purchases of `Q/k` units at the same timestamp produces a strictly higher or equal total cost.
6. **Conservative vesting window (anchored on `valid_until`):**
   - `start_time = valid_until`
   - `end_time = valid_until + datum.vesting_duration_ms`
   - `recovery_time = end_time + datum.recovery_grace_ms`

---

## 6. Actions & Validation Rules

### 6.1 `receipt_auth`
- **`MintReceipt { seed_ref }`** (`mint`):
  1. `seed_ref` is spent in `tx.inputs`.
  2. `bond_id = derive_unique_id(seed_ref)`.
  3. Under `own_policy`, `tx.mint` mints strictly `[Pair(bond_id, 1)]`.
  4. Exactly one output in `tx.outputs` sits at `Address(Script(linear_vesting_hash), Some(Inline(VerificationKey(bond_id))))`.
  5. That output has `reference_script == None`, an inline `VestingDatum` with `beneficiary == Script(own_policy)`, `start_time < end_time < recovery_time`, a non-empty well-formed ascending `vesting` bundle with every `total > 0`, actual locked value `>= total` for every listed asset, and contains no unlisted non-ADA tokens.
- **`BurnReceipt`** (`mint`):
  1. Under `own_policy`, `tx.mint` contains at least one entry and every entry has `quantity < 0`.
- **`withdraw`** (`withdraw-0` beneficiary authorization for `linear_vesting.Claim`):
  1. Inspects every input in `tx.inputs` sitting at `Script(linear_vesting_hash)` whose inline `VestingDatum` has `beneficiary == Script(own_hash)`.
  2. Requires at least one such input.
  3. For each such input, extracts `bond_id` from `Some(Inline(VerificationKey(bond_id)))`.
  4. Requires the matching Receipt NFT `(own_hash, bond_id)` is present in `tx.inputs`.
  5. If any output in `tx.outputs` continues at `input.output.address` (partial claim), requires `(own_hash, bond_id)` is NOT burned (`quantity_of(tx.mint, own_hash, bond_id) == 0`).
- **`publish`**:
  1. Delegates directly to `contracts_library/withdraw_zero.accept_registration(certificate)` — allows `RegisterCredential` and permanently rejects `UnregisterCredential` and all other certificates.

### 6.2 `bond_market`
- **`CreateMarket { seed_ref, market_out_ix }`** (`mint`):
  1. Reads `ProtocolSettings`; requires `!settings.paused`.
  2. Requires `seed_ref` spent in `tx.inputs`, derives `market_id`, mints strictly `[Pair(market_id, 1)]`.
  3. Validates output at `market_out_ix`: at `Script(own_policy)`, no reference script, carries market NFT, inline `MarketDatum` with valid bounds, issuer authorized via `authorization.is_authorized`, `payout_asset != quote_asset`, `vesting_duration_ms >= settings.min_vesting_ms`, `recovery_grace_ms > 0`, `market_close_time > valid_until`, `last_fill_time <= valid_until`, and `quantity_of(payout_asset) >= remaining_capacity`.
- **`BurnMarket { market_id }`** (`mint`):
  1. Mints strictly `[Pair(market_id, -1)]`.
  2. Requires a `bond_market` input carrying `(own_policy, market_id)` is spent in `tx.inputs`.
- **`BuyBond { payout_qty, seed_ref, market_out_ix, vesting_out_ix, fee_out_ix, treasury_out_ix }`** (`spend`):
  1. Reads `ProtocolSettings`; requires `!settings.paused`, `0 <= fee_bps <= 1000`, `max_tx_window_ms > 0`.
  2. Requires exactly 1 `bond_market` input in `tx.inputs` and that `own_input` holds `(own_policy, datum.market_id)`.
  3. Enforces time bounds, quantity bounds, and SDA pricing (§5).
  4. Enforces continuing market UTxO (with updated `remaining_capacity`, `last_price`, `last_fill_time`, preserved market NFT, preserved payout remainder, and non-decreasing min-ADA) OR market NFT burn `-1` on exact sellout (`remaining_capacity == payout_qty`).
  5. Enforces protocol fee output at `fee_out_ix` to `settings.fee_treasury` tagged with `InlineDatum(own_ref)` whenever `protocol_fee > 0`.
  6. Enforces issuer net quote delivery at `treasury_out_ix`:
     - `SmartWalletTarget { policy, name }`: locates the authentic `smart_wallet` input carrying NFT `(policy, name)`, checks `t_out` keeps the exact address and NFT, and checks `out_quote - in_quote >= issuer_net`.
     - `AddressTarget { address }`: checks `t_out.address == address`, `quantity_of(quote) >= issuer_net`, and `t_out.datum == InlineDatum(own_ref)`.
  7. Enforces `receipt_auth` minted `+1` of `(receipt_auth_hash, bond_id)` and checks `vesting_out_ix` holds the exact `VestingDatum` and locked `payout_qty` at `Address(Script(linear_vesting_hash), Some(Inline(VerificationKey(bond_id))))`.
- **`CloseMarket`** (`spend`):
  1. Requires `authorization.is_authorized(datum.issuer, tx.extra_signatories, tx.withdrawals)`.
  2. Requires `tx.mint` burns `-1` of `(own_policy, datum.market_id)`.
  3. Intentionally exempt from `settings.paused` so issuers can always exit.

### 6.3 `receipt_swap`
- **`BuyReceipt { seller_out_ix, fee_out_ix }`** (`spend`):
  1. Reads `ProtocolSettings`; requires `!settings.paused`, `0 <= secondary_fee_bps <= 500`.
  2. Requires `datum.ask_amount > 0` and `own_input` holds Receipt NFT `(receipt_auth_hash, datum.bond_id)`.
  3. Computes `fee = fee_ceil(ask_amount, secondary_fee_bps)` and `seller_net = ask_amount - fee`.
  4. Checks `seller_out_ix` pays `>= seller_net` of `ask_asset` to `datum.seller_address` with `InlineDatum(own_ref)`.
  5. If `fee > 0`, checks `fee_out_ix` pays `>= fee` of `ask_asset` to `settings.fee_treasury` with `InlineDatum(own_ref)`.
- **`CancelListing`** (`spend`):
  1. Requires `authorization.is_authorized(datum.seller, tx.extra_signatories, tx.withdrawals)`.
  2. Intentionally exempt from `settings.paused` so sellers can always cancel.

### 6.4 `bond_proceeds_depositor`
- **`publish`**:
  1. Uses `contracts_library/smart_wallet/withdrawal.reference_publish` with `Depositor` role, requiring initial `ProceedsState { total_raised: 0, fill_count: 0 }`.
- **`withdraw`**:
  1. Reads `old_state` and `new_state` via `own_depositor_data_in` / `own_depositor_data`.
  2. Requires at least one input from `Script(bond_market_hash)` in `tx.inputs` (on-chain provenance).
  3. Computes `added = out_quote - in_quote` across authentic NFT-bearing wallet inputs/outputs using `checks.sum_at_credential`.
  4. Requires `added > 0`, `new_state.total_raised == old_state.total_raised + added`, and `new_state.fill_count == old_state.fill_count + 1`.

---

## 7. Security Invariants & Threat Model

| ID | Threat | Mitigation |
|---|---|---|
| **S1** | Validity-range price gaming (wide tx window to exploit future decay) | Decay uses `valid_from` (floored seconds) + strict `valid_until - valid_from <= settings.max_tx_window_ms`. |
| **S2** | Vesting backdating or beneficiary spoofing | `bond_market` pins `start_time == valid_until`, `end_time == valid_until + vesting_duration_ms`, and `beneficiary == Script(receipt_auth_hash)`. |
| **S3** | Price floor, fee bypass, or fee redirection | Ceiling-rounded quote and fee math; fee output verified against authentic `settings` NFT and tagged with `InlineDatum(own_ref)`; blocked when `paused == True`. |
| **S4** | Decoy `settings` or decoy `smart_wallet` UTxO | Both authenticated strictly by NFT `(policy, name)` in `reference_inputs` / `inputs` & `outputs`. |
| **S5** | Cross-NFT vesting claim theft (double satisfaction) | `receipt_auth.withdraw` loops over **every** `linear_vesting` input with `beneficiary == Script(receipt_auth)` and requires its **own** matching `(receipt_auth_hash, bond_id)` NFT in `tx.inputs`. |
| **S6** | Premature Receipt NFT burn during partial claim | If any continuing `linear_vesting` output exists for `bond_id`, `receipt_auth.withdraw` rejects burning `(receipt_auth_hash, bond_id)`. |
| **S7** | Fake / underfunded Receipt NFT (`linear_vesting` unvalidated-lock footgun) | `receipt_auth.mint` enforces `start < end < recovery`, inline datum, strictly ascending non-empty positive bundle, clean output value, and `locked >= total` for every asset. |
| **S8** | Staking deregistration DoS on `receipt_auth` | `receipt_auth.publish` uses `withdraw_zero.accept_registration` (rejects unregistration permanently). |
| **S9** | Dust zero-cost fill, whale drain, or market capacity theft | `0 < payout_qty <= min(remaining_capacity, max_payout_per_tx)`, `required_quote > 0`, exact remainder preservation or NFT burn on sellout. |
| **S10** | Secondary OTC double satisfaction (`receipt_swap`) | Both seller payout and protocol fee outputs carry `InlineDatum(own_ref)` bound to the exact spent listing `OutputReference`. |
| **S11** | Unauthorized market close or listing cancel | Both require `authorization.is_authorized(issuer / seller)` and remain available during pause. |

### 7.1 Operational Invariants & Mainnet Audit Hardening

- **Treasury vs. Fee Output Distinctness:** On the primary `SmartWalletTarget` path in `bond_market`, `treasury_out` carries a `WalletDatum` inline datum and the `smart_wallet` NFT while `fee_out` carries `InlineDatum(own_ref)`, making output-index aliasing impossible. On the fallback `AddressTarget` path and on `receipt_swap`, `settings.fee_treasury` must be a dedicated protocol fee collector address distinct from issuer/seller payout addresses; explicit on-chain `f_ix != treasury_out_ix` and `f_ix != seller_out_ix` assertions are scheduled for the Phase-1 pre-mainnet audit release.
- **CIP-33 Reference Script Deployment:** Because composing four Plutus V3 validators (`bond_market`, `receipt_auth`, `smart_wallet`, `bond_proceeds_depositor`) with inline witnesses exceeds Cardano's 16,384-byte transaction size ceiling (`18,813 B`), production deployments publish `bond_market` and `receipt_auth` as immutable CIP-33 reference scripts.
