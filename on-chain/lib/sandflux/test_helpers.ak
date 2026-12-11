//// Shared mock fixtures and transaction builders for Sandflux Aiken tests.

use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{Assets, add, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use contracts_library/smart_wallet/types.{WalletDatum} as sw_types
use sandflux/types.{
  AssetClass, MarketDatum, ProceedsState, ProtocolSettings, SmartWalletTarget,
}

pub const settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

pub const settings_token_name = "settings"

pub const linear_vesting_hash =
  #"22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1"

pub const receipt_auth_hash =
  #"33333333333333333333333333333333333333333333333333333333"

pub const bond_market_hash =
  #"44444444444444444444444444444444444444444444444444444444"

pub const smart_wallet_hash =
  #"55555555555555555555555555555555555555555555555555555555"

pub const smart_wallet_token_name = "wallet"

pub const depositor_hash =
  #"66666666666666666666666666666666666666666666666666666666"

pub const receipt_swap_hash =
  #"77777777777777777777777777777777777777777777777777777777"

pub const payout_policy =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

pub const payout_name = "ACME"

pub const issuer_pkh =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

pub const buyer_pkh =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

pub const fee_pkh =
  #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

pub const attacker_pkh =
  #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

pub fn ada_class() -> AssetClass {
  AssetClass { policy: assets.ada_policy_id, name: assets.ada_asset_name }
}

pub fn acme_class() -> AssetClass {
  AssetClass { policy: payout_policy, name: payout_name }
}

pub fn ref_at(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20",
    output_index: index,
  }
}

pub fn wallet_input(index: Int, pkh: ByteArray, value: Assets) -> Input {
  Input {
    output_reference: ref_at(index),
    output: Output {
      address: address.from_verification_key(pkh),
      value,
      datum: NoDatum,
      reference_script: None,
    },
  }
}

pub fn default_settings(paused: Bool) -> ProtocolSettings {
  ProtocolSettings {
    fee_bps: 250,
    secondary_fee_bps: 50,
    fee_treasury: address.from_verification_key(fee_pkh),
    max_tx_window_ms: 300_000,
    min_vesting_ms: 60_000,
    paused,
  }
}

pub fn settings_ref_input(settings: ProtocolSettings) -> Input {
  let current: Data = settings
  Input {
    output_reference: ref_at(90),
    output: Output {
      address: address.from_script(settings_policy),
      value: from_lovelace(2_000_000)
        |> add(settings_policy, settings_token_name, 1),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

pub fn smart_wallet_output(
  lovelace: Int,
  proceeds: ProceedsState,
) -> Output {
  let proceeds_data: Data = proceeds
  let datum =
    WalletDatum { spenders: [], depositors: [Pair(depositor_hash, proceeds_data)] }
  Output {
    address: address.from_script(smart_wallet_hash),
    value: from_lovelace(lovelace)
      |> add(smart_wallet_hash, smart_wallet_token_name, 1),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

pub fn smart_wallet_input(
  index: Int,
  lovelace: Int,
  proceeds: ProceedsState,
) -> Input {
  Input {
    output_reference: ref_at(index),
    output: smart_wallet_output(lovelace, proceeds),
  }
}

pub fn base_market_datum(market_id: ByteArray) -> MarketDatum {
  MarketDatum {
    market_id,
    issuer: VerificationKey(issuer_pkh),
    treasury: SmartWalletTarget {
      policy: smart_wallet_hash,
      name: smart_wallet_token_name,
    },
    payout_asset: acme_class(),
    quote_asset: ada_class(),
    remaining_capacity: 1_000,
    max_payout_per_tx: 500,
    // 1_000_000_000 = 1,000 lovelace per ACME; 100 ACME = 100,000 lovelace?
    // Use 1_000_000 * 1_000_000 = 1 ADA per ACME so realistic lovelace values!
    min_price: 500_000_000_000,
    max_price: 2_000_000_000_000,
    last_price: 1_000_000_000_000,
    decay_per_sec: 1_000_000_000,
    bump_per_unit: 2_000_000_000,
    last_fill_time: 1_000_000,
    vesting_duration_ms: 600_000,
    recovery_grace_ms: 300_000,
    market_close_time: 5_000_000,
  }
}

pub fn with_settings(tx: Transaction, paused: Bool) -> Transaction {
  Transaction {
    ..tx,
    reference_inputs: [settings_ref_input(default_settings(paused))],
  }
}

pub fn address_with_key(pkh: ByteArray) -> Address {
  address.from_verification_key(pkh)
}

pub fn address_with_script(hash: ByteArray) -> Address {
  Address { payment_credential: Script(hash), stake_credential: None }
}
