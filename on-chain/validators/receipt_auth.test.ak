//// Unit & adversarial tests for `receipt_auth` (covers threats S5, S6, S7, S8).

use cardano/address.{Script, VerificationKey}
use cardano/assets.{add, from_asset, from_lovelace}
use cardano/certificate.{RegisterCredential, UnregisterCredential}
use cardano/transaction.{InlineDatum, Input, Output, Transaction, placeholder}
use contracts_library/vesting/types.{VestedAsset, VestingDatum} as vesting_types
use receipt_auth
use sandflux/test_helpers.{
  attacker_pkh, buyer_pkh, issuer_pkh, linear_vesting_hash, payout_name,
  payout_policy, receipt_auth_hash, ref_at, wallet_input,
}
use sandflux/types.{BurnReceipt, MintReceipt, derive_unique_id}
use sandflux/vesting_check.{bond_vesting_address}

fn valid_vesting_datum() -> VestingDatum {
  VestingDatum {
    beneficiary: Script(receipt_auth_hash),
    locker: VerificationKey(issuer_pkh),
    vesting: [VestedAsset { policy: payout_policy, name: payout_name, total: 100 }],
    start_time: 1_000_000,
    end_time: 2_000_000,
    recovery_time: 3_000_000,
  }
}

fn vesting_output(bond_id: ByteArray, qty: Int, datum: VestingDatum) -> Output {
  Output {
    address: bond_vesting_address(linear_vesting_hash, bond_id),
    value: from_lovelace(2_000_000) |> add(payout_policy, payout_name, qty),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

// --------------------------- MINT / WRAP TESTS -------------------------------

test receipt_mint_valid_wrap() {
  let seed = ref_at(0)
  let bond_id = derive_unique_id(seed)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [wallet_input(0, buyer_pkh, from_lovelace(5_000_000))],
      outputs: [vesting_output(bond_id, 100, valid_vesting_datum())],
      mint: from_asset(receipt_auth_hash, bond_id, 1),
    }
  receipt_auth.receipt_auth.mint(
    linear_vesting_hash,
    MintReceipt { seed_ref: seed },
    receipt_auth_hash,
    tx,
  )
}

test receipt_burn_valid() {
  let bond_id = derive_unique_id(ref_at(0))
  let tx =
    Transaction {
      ..placeholder,
      mint: from_asset(receipt_auth_hash, bond_id, -1),
    }
  receipt_auth.receipt_auth.mint(
    linear_vesting_hash,
    BurnReceipt,
    receipt_auth_hash,
    tx,
  )
}

// S7a: Underfunded linear_vesting output (closes linear_vesting unvalidated-lock footgun).
test s7_fail_mint_underfunded_vesting() fail {
  let seed = ref_at(0)
  let bond_id = derive_unique_id(seed)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [wallet_input(0, buyer_pkh, from_lovelace(5_000_000))],
      outputs: [vesting_output(bond_id, 99, valid_vesting_datum())],
      mint: from_asset(receipt_auth_hash, bond_id, 1),
    }
  receipt_auth.receipt_auth.mint(
    linear_vesting_hash,
    MintReceipt { seed_ref: seed },
    receipt_auth_hash,
    tx,
  )
}

// S7b: Malformed schedule (start_time >= end_time).
test s7_fail_mint_reversed_schedule() fail {
  let seed = ref_at(0)
  let bond_id = derive_unique_id(seed)
  let bad_datum = VestingDatum { ..valid_vesting_datum(), start_time: 2_000_000 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [wallet_input(0, buyer_pkh, from_lovelace(5_000_000))],
      outputs: [vesting_output(bond_id, 100, bad_datum)],
      mint: from_asset(receipt_auth_hash, bond_id, 1),
    }
  receipt_auth.receipt_auth.mint(
    linear_vesting_hash,
    MintReceipt { seed_ref: seed },
    receipt_auth_hash,
    tx,
  )
}

// S7c: Wrong beneficiary (direct VerificationKey instead of Script(receipt_auth)).
test s7_fail_mint_wrong_beneficiary() fail {
  let seed = ref_at(0)
  let bond_id = derive_unique_id(seed)
  let bad_datum =
    VestingDatum {
      ..valid_vesting_datum(),
      beneficiary: VerificationKey(attacker_pkh),
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [wallet_input(0, buyer_pkh, from_lovelace(5_000_000))],
      outputs: [vesting_output(bond_id, 100, bad_datum)],
      mint: from_asset(receipt_auth_hash, bond_id, 1),
    }
  receipt_auth.receipt_auth.mint(
    linear_vesting_hash,
    MintReceipt { seed_ref: seed },
    receipt_auth_hash,
    tx,
  )
}

// S7d: Unlisted junk token on vesting output.
test s7_fail_mint_unlisted_junk_token() fail {
  let seed = ref_at(0)
  let bond_id = derive_unique_id(seed)
  let dirty_out =
    Output {
      ..vesting_output(bond_id, 100, valid_vesting_datum()),
      value: from_lovelace(2_000_000)
        |> add(payout_policy, payout_name, 100)
        |> add(payout_policy, "JUNK", 1),
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [wallet_input(0, buyer_pkh, from_lovelace(5_000_000))],
      outputs: [dirty_out],
      mint: from_asset(receipt_auth_hash, bond_id, 1),
    }
  receipt_auth.receipt_auth.mint(
    linear_vesting_hash,
    MintReceipt { seed_ref: seed },
    receipt_auth_hash,
    tx,
  )
}

// S7e: Minting quantity 2 instead of 1 NFT.
test s7_fail_mint_duplicate_quantity() fail {
  let seed = ref_at(0)
  let bond_id = derive_unique_id(seed)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [wallet_input(0, buyer_pkh, from_lovelace(5_000_000))],
      outputs: [vesting_output(bond_id, 100, valid_vesting_datum())],
      mint: from_asset(receipt_auth_hash, bond_id, 2),
    }
  receipt_auth.receipt_auth.mint(
    linear_vesting_hash,
    MintReceipt { seed_ref: seed },
    receipt_auth_hash,
    tx,
  )
}

// --------------------------- WITHDRAW TESTS ----------------------------------

test receipt_withdraw_partial_claim_ok() {
  let bond_id = derive_unique_id(ref_at(0))
  let vest_in =
    Input {
      output_reference: ref_at(1),
      output: vesting_output(bond_id, 100, valid_vesting_datum()),
    }
  let nft_in =
    wallet_input(
      2,
      buyer_pkh,
      from_lovelace(2_000_000) |> add(receipt_auth_hash, bond_id, 1),
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [vest_in, nft_in],
      outputs: [vesting_output(bond_id, 50, valid_vesting_datum())],
    }
  receipt_auth.receipt_auth.withdraw(
    linear_vesting_hash,
    Void,
    Script(receipt_auth_hash),
    tx,
  )
}

test receipt_withdraw_full_claim_with_burn_ok() {
  let bond_id = derive_unique_id(ref_at(0))
  let vest_in =
    Input {
      output_reference: ref_at(1),
      output: vesting_output(bond_id, 100, valid_vesting_datum()),
    }
  let nft_in =
    wallet_input(
      2,
      buyer_pkh,
      from_lovelace(2_000_000) |> add(receipt_auth_hash, bond_id, 1),
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [vest_in, nft_in],
      outputs: [],
      mint: from_asset(receipt_auth_hash, bond_id, -1),
    }
  receipt_auth.receipt_auth.withdraw(
    linear_vesting_hash,
    Void,
    Script(receipt_auth_hash),
    tx,
  )
}

// S5: Cross-NFT vesting claim theft — Bob spends Alice's vesting UTxO (A) using Bob's NFT (B).
test s5_fail_cross_nft_theft() fail {
  let bond_alice = derive_unique_id(ref_at(0))
  let bond_bob = derive_unique_id(ref_at(1))
  let alice_vest_in =
    Input {
      output_reference: ref_at(2),
      output: vesting_output(bond_alice, 100, valid_vesting_datum()),
    }
  let bob_nft_in =
    wallet_input(
      3,
      attacker_pkh,
      from_lovelace(2_000_000) |> add(receipt_auth_hash, bond_bob, 1),
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [alice_vest_in, bob_nft_in],
      outputs: [],
    }
  receipt_auth.receipt_auth.withdraw(
    linear_vesting_hash,
    Void,
    Script(receipt_auth_hash),
    tx,
  )
}

// S5b: Double satisfaction — spending BOTH Alice (A) and Bob (B) while only holding Bob's NFT (B).
test s5_fail_batch_double_satisfaction() fail {
  let bond_alice = derive_unique_id(ref_at(0))
  let bond_bob = derive_unique_id(ref_at(1))
  let alice_vest_in =
    Input {
      output_reference: ref_at(2),
      output: vesting_output(bond_alice, 100, valid_vesting_datum()),
    }
  let bob_vest_in =
    Input {
      output_reference: ref_at(3),
      output: vesting_output(bond_bob, 100, valid_vesting_datum()),
    }
  let bob_nft_in =
    wallet_input(
      4,
      attacker_pkh,
      from_lovelace(2_000_000) |> add(receipt_auth_hash, bond_bob, 1),
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [alice_vest_in, bob_vest_in, bob_nft_in],
      outputs: [],
    }
  receipt_auth.receipt_auth.withdraw(
    linear_vesting_hash,
    Void,
    Script(receipt_auth_hash),
    tx,
  )
}

// S6: Burning Receipt NFT while a continuing linear_vesting output still exists.
test s6_fail_burn_nft_during_partial_claim() fail {
  let bond_id = derive_unique_id(ref_at(0))
  let vest_in =
    Input {
      output_reference: ref_at(1),
      output: vesting_output(bond_id, 100, valid_vesting_datum()),
    }
  let nft_in =
    wallet_input(
      2,
      buyer_pkh,
      from_lovelace(2_000_000) |> add(receipt_auth_hash, bond_id, 1),
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [vest_in, nft_in],
      outputs: [vesting_output(bond_id, 50, valid_vesting_datum())],
      mint: from_asset(receipt_auth_hash, bond_id, -1),
    }
  receipt_auth.receipt_auth.withdraw(
    linear_vesting_hash,
    Void,
    Script(receipt_auth_hash),
    tx,
  )
}

// --------------------------- PUBLISH TESTS -----------------------------------

test receipt_publish_register_ok() {
  let cert =
    RegisterCredential {
      credential: Script(receipt_auth_hash),
      deposit: Never,
    }
  receipt_auth.receipt_auth.publish(linear_vesting_hash, Void, cert, placeholder)
}

// S8: Staking deregistration DoS must be permanently rejected.
test s8_fail_publish_unregister_dos() fail {
  let cert =
    UnregisterCredential {
      credential: Script(receipt_auth_hash),
      refund: Never,
    }
  receipt_auth.receipt_auth.publish(linear_vesting_hash, Void, cert, placeholder)
}
