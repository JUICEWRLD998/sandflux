//// Core on-chain types and deterministic ID helpers for Sandflux.

use aiken/crypto.{ScriptHash, blake2b_224}
use aiken/primitive/bytearray
use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use contracts_library/settings/utils.{get_settings_datum}

/// Identifies a native token or ADA (`policy == #""`, `name == #""`).
pub type AssetClass {
  policy: PolicyId,
  name: AssetName,
}

/// Protocol-wide governance parameters stored in `ContractsLibrary/settings`
/// (`SettingsDatum.current`).
pub type ProtocolSettings {
  /// Primary bond purchase fee in basis points (0..=1000, e.g. 250 = 2.5%).
  fee_bps: Int,
  /// Secondary Receipt OTC swap fee in basis points (0..=500, e.g. 50 = 0.5%).
  secondary_fee_bps: Int,
  /// Address receiving protocol fees.
  fee_treasury: Address,
  /// Maximum allowed validity window (valid_until - valid_from) in POSIX ms.
  max_tx_window_ms: Int,
  /// Minimum allowed vesting duration on newly created markets in POSIX ms.
  min_vesting_ms: Int,
  /// Emergency pause switch for CreateMarket, BuyBond, and BuyReceipt.
  /// Never blocks CloseMarket, CancelListing, or linear_vesting Claim/Cancel.
  paused: Bool,
}

/// Destination for issuer net bond proceeds.
pub type TreasuryTarget {
  /// Primary path: ContractsLibrary `smart_wallet` identified by its unique NFT.
  SmartWalletTarget { policy: PolicyId, name: AssetName }
  /// Fallback / direct path: any Cardano address (tagged with spent market ref).
  AddressTarget { address: Address }
}

/// On-chain state of a Sequential Dutch Auction (SDA) bond market.
pub type MarketDatum {
  /// Unique 28-byte market identifier (also the market NFT asset name).
  market_id: AssetName,
  /// Issuer credential (pluggable key or script) allowed to close or recover.
  issuer: Credential,
  /// Where net quote proceeds are delivered on every BuyBond.
  treasury: TreasuryTarget,
  /// Discounted project token locked in the market and vested to buyers.
  payout_asset: AssetClass,
  /// Quote asset raised by the issuer (ADA, stablecoin, or DEX LP token).
  quote_asset: AssetClass,
  /// Remaining payout_asset units available to bond.
  remaining_capacity: Int,
  /// Maximum payout_asset units purchasable in a single BuyBond tx.
  max_payout_per_tx: Int,
  /// Floor price per payout unit, scaled by PRICE_SCALE (1_000_000).
  min_price: Int,
  /// Ceiling price per payout unit, scaled by PRICE_SCALE (1_000_000).
  max_price: Int,
  /// Current anchor price at `last_fill_time`, scaled by PRICE_SCALE.
  last_price: Int,
  /// Linear price decay per elapsed second, scaled by PRICE_SCALE.
  decay_per_sec: Int,
  /// Linear price increase per purchased payout unit, scaled by PRICE_SCALE.
  bump_per_unit: Int,
  /// POSIX ms timestamp of market creation or the most recent fill.
  last_fill_time: Int,
  /// Linear vesting duration (POSIX ms) for every bond minted from this market.
  vesting_duration_ms: Int,
  /// Grace period (POSIX ms) after vesting end_time before issuer recovery.
  recovery_grace_ms: Int,
  /// POSIX ms expiry after which no new BuyBond fills are accepted.
  market_close_time: Int,
}

/// Minting redeemer for `bond_market`.
pub type MarketMintRedeemer {
  CreateMarket { seed_ref: OutputReference, market_out_ix: Int }
  BurnMarket { market_id: AssetName }
}

/// Spending redeemer for `bond_market`.
pub type MarketSpendRedeemer {
  BuyBond {
    payout_qty: Int,
    seed_ref: OutputReference,
    market_out_ix: Option<Int>,
    vesting_out_ix: Int,
    fee_out_ix: Option<Int>,
    treasury_out_ix: Int,
  }
  CloseMarket
}

/// Minting redeemer for `receipt_auth`.
pub type ReceiptMintRedeemer {
  MintReceipt { seed_ref: OutputReference }
  BurnReceipt
}

/// Fixed-price OTC listing datum for `receipt_swap`.
pub type ListingDatum {
  /// Pluggable credential authorized to cancel the listing.
  seller: Credential,
  /// Full address where net ask_asset proceeds are sent on fill.
  seller_address: Address,
  /// Receipt NFT asset name under `receipt_auth_hash`.
  bond_id: AssetName,
  /// Asset demanded by the seller (ADA or native token).
  ask_asset: AssetClass,
  /// Gross ask amount (> 0). Secondary fee is deducted from this amount.
  ask_amount: Int,
}

/// Spending redeemer for `receipt_swap`.
pub type SwapRedeemer {
  BuyReceipt { seller_out_ix: Int, fee_out_ix: Option<Int> }
  CancelListing
}

/// Mutable state stored by `bond_proceeds_depositor` inside the issuer's
/// `ContractsLibrary/smart_wallet` `depositors` map.
pub type ProceedsState {
  total_raised: Int,
  fill_count: Int,
}

/// Read Sandflux `ProtocolSettings` from the authentic `ContractsLibrary/settings`
/// reference input carrying `(settings_policy, settings_token_name)`.
pub fn read_protocol_settings(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> ProtocolSettings {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: ProtocolSettings = datum.current
  settings
}

/// Derive a deterministic 28-byte unique identifier from a spent OutputReference:
///   `blake2b_224(tx_id_32_bytes || big_endian_uint16(output_index))`
///
/// The 28-byte length matches Cardano's `VerificationKeyHash` so `bond_id` can
/// be embedded directly as `Inline(VerificationKey(bond_id))` in the
/// `linear_vesting` stake credential, and avoids any CBOR encoding ambiguity
/// between Aiken and off-chain TypeScript builders.
pub fn derive_unique_id(seed_ref: OutputReference) -> ByteArray {
  expect seed_ref.output_index >= 0 && seed_ref.output_index < 65_536
  let idx_bytes = bytearray.from_int_big_endian(seed_ref.output_index, 2)
  blake2b_224(bytearray.concat(seed_ref.transaction_id, idx_bytes))
}

/// Helper alias so callers clearly distinguish script hashes.
pub type ValidatorHash =
  ScriptHash
