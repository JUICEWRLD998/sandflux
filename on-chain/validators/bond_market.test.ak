//// Unit & adversarial tests for `bond_market` (covers threats S1, S2, S3, S4, S9, S11).

use aiken/interval
use cardano/address.{Script, VerificationKey}
use cardano/assets.{add, from_asset, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/vesting/types.{VestedAsset, VestingDatum} as vesting_types
use bond_market
use sandflux/pricing.{fee_ceil, quote_amount_ceil, sda_bumped_price, sda_decayed_price}
use sandflux/test_helpers.{
  address_with_key, address_with_script, attacker_pkh, base_market_datum,
  bond_market_hash, buyer_pkh, default_settings, fee_pkh, issuer_pkh,
  linear_vesting_hash, payout_name, payout_policy, receipt_auth_hash, ref_at,
  settings_policy, settings_ref_input, settings_token_name, smart_wallet_input,
  smart_wallet_output, wallet_input, with_settings,
}
use sandflux/types.{
  AddressTarget, BurnMarket, BuyBond, CloseMarket, CreateMarket, MarketDatum,
  ProceedsState, derive_unique_id,
}
use sandflux/vesting_check.{bond_vesting_address}

fn market_output(datum: MarketDatum, payout_qty: Int, ada: Int) -> Output {
  Output {
    address: address_with_script(bond_market_hash),
    value: from_lovelace(ada)
      |> add(bond_market_hash, datum.market_id, 1)
      |> add(payout_policy, payout_name, payout_qty),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn build_buy_tx(
  payout_qty: Int,
  valid_from: Int,
  valid_until: Int,
  paused: Bool,
) -> (Transaction, MarketDatum, OutputReference, OutputReference) {
  let market_ref = ref_at(10)
  let seed_ref = ref_at(11)
  let market_id = derive_unique_id(ref_at(0))
  let bond_id = derive_unique_id(seed_ref)
  let datum = base_market_datum(market_id)

  let decayed =
    sda_decayed_price(
      datum.last_price,
      datum.min_price,
      datum.decay_per_sec,
      datum.last_fill_time,
      valid_from,
    )
  let required_quote = quote_amount_ceil(payout_qty, decayed)
  let protocol_fee = fee_ceil(required_quote, 250)
  let issuer_net = required_quote - protocol_fee
  let next_price =
    sda_bumped_price(decayed, datum.max_price, datum.bump_per_unit, payout_qty)

  let new_datum =
    MarketDatum {
      ..datum,
      remaining_capacity: datum.remaining_capacity - payout_qty,
      last_price: next_price,
      last_fill_time: valid_from,
    }

  let market_in =
    Input {
      output_reference: market_ref,
      output: market_output(datum, datum.remaining_capacity, 2_000_000),
    }
  let sw_in =
    smart_wallet_input(
      12,
      5_000_000,
      ProceedsState { total_raised: 0, fill_count: 0 },
    )
  let buyer_seed_in = wallet_input(11, buyer_pkh, from_lovelace(500_000_000))

  // Output 0: continuing bond_market
  let out_market = market_output(new_datum, new_datum.remaining_capacity, 2_000_000)
  // Output 1: continuing smart_wallet (+issuer_net)
  let out_sw =
    smart_wallet_output(
      5_000_000 + issuer_net,
      ProceedsState { total_raised: issuer_net, fill_count: 1 },
    )
  // Output 2: protocol fee treasury tagged with market_ref
  let out_fee =
    Output {
      address: address_with_key(fee_pkh),
      value: from_lovelace(protocol_fee),
      datum: InlineDatum(market_ref),
      reference_script: None,
    }
  // Output 3: unmodified linear_vesting output
  let expected_end = valid_until + datum.vesting_duration_ms
  let vest_datum =
    VestingDatum {
      beneficiary: Script(receipt_auth_hash),
      locker: datum.issuer,
      vesting: [
        VestedAsset {
          policy: payout_policy,
          name: payout_name,
          total: payout_qty,
        },
      ],
      start_time: valid_until,
      end_time: expected_end,
      recovery_time: expected_end + datum.recovery_grace_ms,
    }
  let out_vesting =
    Output {
      address: bond_vesting_address(linear_vesting_hash, bond_id),
      value: from_lovelace(2_000_000) |> add(payout_policy, payout_name, payout_qty),
      datum: InlineDatum(vest_datum),
      reference_script: None,
    }

  let tx =
    Transaction {
      ..placeholder,
      inputs: [market_in, sw_in, buyer_seed_in],
      outputs: [out_market, out_sw, out_fee, out_vesting],
      mint: from_asset(receipt_auth_hash, bond_id, 1),
      validity_range: interval.between(valid_from, valid_until),
    }
      |> with_settings(paused)

  (tx, datum, market_ref, seed_ref)
}

fn run_buy(
  tx: Transaction,
  datum: MarketDatum,
  market_ref: OutputReference,
  seed_ref: OutputReference,
  payout_qty: Int,
) -> Bool {
  bond_market.bond_market.spend(
    settings_policy,
    settings_token_name,
    linear_vesting_hash,
    receipt_auth_hash,
    Some(datum),
    BuyBond {
      payout_qty,
      seed_ref,
      market_out_ix: Some(0),
      vesting_out_ix: 3,
      fee_out_ix: Some(2),
      treasury_out_ix: 1,
    },
    market_ref,
    tx,
  )
}

// --------------------------- HAPPY PATHS -------------------------------------

test market_create_valid() {
  let seed = ref_at(0)
  let market_id = derive_unique_id(seed)
  let datum = base_market_datum(market_id)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [wallet_input(0, issuer_pkh, from_lovelace(10_000_000))],
      outputs: [market_output(datum, datum.remaining_capacity, 2_000_000)],
      mint: from_asset(bond_market_hash, market_id, 1),
      extra_signatories: [issuer_pkh],
      validity_range: interval.between(900_000, 1_100_000),
    }
      |> with_settings(False)
  bond_market.bond_market.mint(
    settings_policy,
    settings_token_name,
    linear_vesting_hash,
    receipt_auth_hash,
    CreateMarket { seed_ref: seed, market_out_ix: 0 },
    bond_market_hash,
    tx,
  )
}

test market_buy_bond_atomic_smart_wallet_ok() {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  run_buy(tx, datum, market_ref, seed_ref, 100)
}

test market_buy_bond_exact_sellout_burns_nft_ok() {
  let market_ref = ref_at(10)
  let seed_ref = ref_at(11)
  let market_id = derive_unique_id(ref_at(0))
  let bond_id = derive_unique_id(seed_ref)
  let datum =
    MarketDatum {
      ..base_market_datum(market_id),
      remaining_capacity: 100,
      max_payout_per_tx: 100,
    }
  let valid_from = 1_050_000
  let valid_until = 1_150_000
  let decayed =
    sda_decayed_price(
      datum.last_price,
      datum.min_price,
      datum.decay_per_sec,
      datum.last_fill_time,
      valid_from,
    )
  let required_quote = quote_amount_ceil(100, decayed)
  let protocol_fee = fee_ceil(required_quote, 250)
  let issuer_net = required_quote - protocol_fee

  let market_in =
    Input {
      output_reference: market_ref,
      output: market_output(datum, 100, 2_000_000),
    }
  let sw_in =
    smart_wallet_input(
      12,
      5_000_000,
      ProceedsState { total_raised: 0, fill_count: 0 },
    )
  let out_sw =
    smart_wallet_output(
      5_000_000 + issuer_net,
      ProceedsState { total_raised: issuer_net, fill_count: 1 },
    )
  let out_fee =
    Output {
      address: address_with_key(fee_pkh),
      value: from_lovelace(protocol_fee),
      datum: InlineDatum(market_ref),
      reference_script: None,
    }
  let expected_end = valid_until + datum.vesting_duration_ms
  let out_vesting =
    Output {
      address: bond_vesting_address(linear_vesting_hash, bond_id),
      value: from_lovelace(2_000_000) |> add(payout_policy, payout_name, 100),
      datum: InlineDatum(
        VestingDatum {
          beneficiary: Script(receipt_auth_hash),
          locker: datum.issuer,
          vesting: [
            VestedAsset { policy: payout_policy, name: payout_name, total: 100 },
          ],
          start_time: valid_until,
          end_time: expected_end,
          recovery_time: expected_end + datum.recovery_grace_ms,
        },
      ),
      reference_script: None,
    }

  let tx =
    Transaction {
      ..placeholder,
      inputs: [market_in, sw_in, wallet_input(11, buyer_pkh, from_lovelace(500_000_000))],
      outputs: [out_sw, out_fee, out_vesting],
      mint: from_asset(receipt_auth_hash, bond_id, 1)
        |> add(bond_market_hash, market_id, -1),
      validity_range: interval.between(valid_from, valid_until),
    }
      |> with_settings(False)

  bond_market.bond_market.spend(
    settings_policy,
    settings_token_name,
    linear_vesting_hash,
    receipt_auth_hash,
    Some(datum),
    BuyBond {
      payout_qty: 100,
      seed_ref,
      market_out_ix: None,
      vesting_out_ix: 2,
      fee_out_ix: Some(1),
      treasury_out_ix: 0,
    },
    market_ref,
    tx,
  ) && bond_market.bond_market.mint(
    settings_policy,
    settings_token_name,
    linear_vesting_hash,
    receipt_auth_hash,
    BurnMarket { market_id },
    bond_market_hash,
    tx,
  )
}

test market_close_by_issuer_even_when_paused_ok() {
  let market_ref = ref_at(10)
  let market_id = derive_unique_id(ref_at(0))
  let datum = base_market_datum(market_id)
  let market_in =
    Input {
      output_reference: market_ref,
      output: market_output(datum, datum.remaining_capacity, 2_000_000),
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [market_in],
      mint: from_asset(bond_market_hash, market_id, -1),
      extra_signatories: [issuer_pkh],
    }
      |> with_settings(True)

  bond_market.bond_market.spend(
    settings_policy,
    settings_token_name,
    linear_vesting_hash,
    receipt_auth_hash,
    Some(datum),
    CloseMarket,
    market_ref,
    tx,
  )
}

test market_buy_address_target_ok() {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  let addr_datum =
    MarketDatum {
      ..datum,
      treasury: AddressTarget { address: address_with_key(issuer_pkh) },
    }
  let decayed =
    sda_decayed_price(
      addr_datum.last_price,
      addr_datum.min_price,
      addr_datum.decay_per_sec,
      addr_datum.last_fill_time,
      1_050_000,
    )
  let required_quote = quote_amount_ceil(100, decayed)
  let protocol_fee = fee_ceil(required_quote, 250)
  let issuer_net = required_quote - protocol_fee
  let next_price =
    sda_bumped_price(decayed, addr_datum.max_price, addr_datum.bump_per_unit, 100)
  let cont_datum =
    MarketDatum {
      ..addr_datum,
      remaining_capacity: 900,
      last_price: next_price,
      last_fill_time: 1_050_000,
    }
  let market_in =
    Input {
      output_reference: market_ref,
      output: market_output(addr_datum, 1_000, 2_000_000),
    }
  expect [_, _, out_fee, out_vest] = tx.outputs
  let out_treasury =
    Output {
      address: address_with_key(issuer_pkh),
      value: from_lovelace(issuer_net),
      datum: InlineDatum(market_ref),
      reference_script: None,
    }
  let tx2 =
    Transaction {
      ..tx,
      inputs: [market_in, wallet_input(11, buyer_pkh, from_lovelace(500_000_000))],
      outputs: [market_output(cont_datum, 900, 2_000_000), out_treasury, out_fee, out_vest],
    }
  run_buy(tx2, addr_datum, market_ref, seed_ref, 100)
}

// --------------------------- ADVERSARIAL TESTS -------------------------------

// S1a: Validity range wider than settings.max_tx_window_ms (300_000 ms).
test s1_fail_wide_validity_window() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_500_000, False)
  run_buy(tx, datum, market_ref, seed_ref, 100)
}

// S1b: Expired market (valid_until > market_close_time).
test s1_fail_expired_market() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 4_900_000, 5_000_001, False)
  run_buy(tx, datum, market_ref, seed_ref, 100)
}

// S2a: Vesting backdating — setting start_time = valid_from instead of valid_until.
test s2_fail_vesting_backdated() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  expect [o0, o1, o2, o3] = tx.outputs
  expect InlineDatum(raw) = o3.datum
  expect vd: VestingDatum = raw
  let bad_o3 =
    Output { ..o3, datum: InlineDatum(VestingDatum { ..vd, start_time: 1_050_000 }) }
  let bad_tx = Transaction { ..tx, outputs: [o0, o1, o2, bad_o3] }
  run_buy(bad_tx, datum, market_ref, seed_ref, 100)
}

// S2b: Beneficiary spoofing — setting direct VerificationKey instead of Script(receipt_auth).
test s2_fail_beneficiary_spoof() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  expect [o0, o1, o2, o3] = tx.outputs
  expect InlineDatum(raw) = o3.datum
  expect vd: VestingDatum = raw
  let bad_o3 =
    Output {
      ..o3,
      datum: InlineDatum(
        VestingDatum { ..vd, beneficiary: VerificationKey(attacker_pkh) },
      ),
    }
  let bad_tx = Transaction { ..tx, outputs: [o0, o1, o2, bad_o3] }
  run_buy(bad_tx, datum, market_ref, seed_ref, 100)
}

// S3a: Short issuer quote payment by 1 lovelace.
test s3_fail_short_quote_by_1_lovelace() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  expect [o0, o1, o2, o3] = tx.outputs
  let short_o1 =
    Output { ..o1, value: o1.value |> add(assets.ada_policy_id, assets.ada_asset_name, -1) }
  let bad_tx = Transaction { ..tx, outputs: [o0, short_o1, o2, o3] }
  run_buy(bad_tx, datum, market_ref, seed_ref, 100)
}

// S3b: Redirecting protocol fee to attacker address.
test s3_fail_wrong_fee_address() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  expect [o0, o1, o2, o3] = tx.outputs
  let bad_o2 = Output { ..o2, address: address_with_key(attacker_pkh) }
  let bad_tx = Transaction { ..tx, outputs: [o0, o1, bad_o2, o3] }
  run_buy(bad_tx, datum, market_ref, seed_ref, 100)
}

// S3c: Buying while protocol is paused in ContractsLibrary/settings.
test s3_fail_buy_when_paused() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, True)
  run_buy(tx, datum, market_ref, seed_ref, 100)
}

// S4a: Decoy settings UTxO (missing authentic settings NFT).
test s4_fail_decoy_settings_without_nft() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  let decoy_ref =
    Input {
      ..settings_ref_input(default_settings(False)),
      output: Output {
        ..settings_ref_input(default_settings(False)).output,
        value: from_lovelace(2_000_000),
      },
    }
  let bad_tx = Transaction { ..tx, reference_inputs: [decoy_ref] }
  run_buy(bad_tx, datum, market_ref, seed_ref, 100)
}

// S4b: Decoy smart_wallet output without authentic wallet NFT.
test s4_fail_decoy_smart_wallet_without_nft() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  expect [o0, o1, o2, o3] = tx.outputs
  let forged_sw =
    Output {
      ..o1,
      value: from_lovelace(assets.lovelace_of(o1.value)),
      datum: NoDatum,
    }
  let bad_tx = Transaction { ..tx, outputs: [o0, forged_sw, o2, o3] }
  run_buy(bad_tx, datum, market_ref, seed_ref, 100)
}

// S9a: Exceeding max_payout_per_tx cap (500).
test s9_fail_exceeds_max_payout_per_tx() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(501, 1_050_000, 1_150_000, False)
  run_buy(tx, datum, market_ref, seed_ref, 501)
}

// S9b: Stealing 1 remaining ACME from continuing market UTxO.
test s9_fail_steal_remaining_capacity() fail {
  let (tx, datum, market_ref, seed_ref) =
    build_buy_tx(100, 1_050_000, 1_150_000, False)
  expect [o0, o1, o2, o3] = tx.outputs
  let drained_o0 =
    Output { ..o0, value: o0.value |> add(payout_policy, payout_name, -1) }
  let bad_tx = Transaction { ..tx, outputs: [drained_o0, o1, o2, o3] }
  run_buy(bad_tx, datum, market_ref, seed_ref, 100)
}

// S11: Unauthorized non-issuer attempting CloseMarket.
test s11_fail_unauthorized_close_market() fail {
  let market_ref = ref_at(10)
  let market_id = derive_unique_id(ref_at(0))
  let datum = base_market_datum(market_id)
  let market_in =
    Input {
      output_reference: market_ref,
      output: market_output(datum, datum.remaining_capacity, 2_000_000),
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [market_in],
      mint: from_asset(bond_market_hash, market_id, -1),
      extra_signatories: [attacker_pkh],
    }
      |> with_settings(False)
  bond_market.bond_market.spend(
    settings_policy,
    settings_token_name,
    linear_vesting_hash,
    receipt_auth_hash,
    Some(datum),
    CloseMarket,
    market_ref,
    tx,
  )
}
