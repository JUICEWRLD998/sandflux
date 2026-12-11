//// Unit & adversarial tests for `receipt_swap` (covers threats S3, S10, S11).

use cardano/address.{VerificationKey}
use cardano/assets.{add, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use receipt_swap
use sandflux/test_helpers.{
  ada_class, address_with_key, address_with_script, attacker_pkh, buyer_pkh,
  fee_pkh, receipt_auth_hash, receipt_swap_hash, ref_at, settings_policy,
  settings_token_name, with_settings,
}
use sandflux/types.{
  BuyReceipt, CancelListing, ListingDatum, derive_unique_id,
}

fn sample_listing(bond_id: ByteArray) -> ListingDatum {
  ListingDatum {
    seller: VerificationKey(buyer_pkh),
    seller_address: address_with_key(buyer_pkh),
    bond_id,
    ask_asset: ada_class(),
    ask_amount: 100_000_000,
  }
}

fn build_swap_tx(
  listing_ref: OutputReference,
  bond_id: ByteArray,
  seller_lovelace: Int,
  fee_lovelace: Int,
  tag_ref: OutputReference,
  paused: Bool,
) -> (Transaction, ListingDatum) {
  let datum = sample_listing(bond_id)
  let listing_in =
    Input {
      output_reference: listing_ref,
      output: Output {
        address: address_with_script(receipt_swap_hash),
        value: from_lovelace(2_000_000) |> add(receipt_auth_hash, bond_id, 1),
        datum: InlineDatum(datum),
        reference_script: None,
      },
    }
  let seller_out =
    Output {
      address: datum.seller_address,
      value: from_lovelace(seller_lovelace),
      datum: InlineDatum(tag_ref),
      reference_script: None,
    }
  let fee_out =
    Output {
      address: address_with_key(fee_pkh),
      value: from_lovelace(fee_lovelace),
      datum: InlineDatum(tag_ref),
      reference_script: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [listing_in],
      outputs: [seller_out, fee_out],
    }
      |> with_settings(paused)
  (tx, datum)
}

test swap_buy_receipt_valid() {
  let listing_ref = ref_at(20)
  let bond_id = derive_unique_id(ref_at(0))
  // 0.5% of 100 ADA = 0.5 ADA (500_000 lovelace); seller net = 99_500_000.
  let (tx, datum) =
    build_swap_tx(listing_ref, bond_id, 99_500_000, 1_000_000, listing_ref, False)
  receipt_swap.receipt_swap.spend(
    settings_policy,
    settings_token_name,
    receipt_auth_hash,
    Some(datum),
    BuyReceipt { seller_out_ix: 0, fee_out_ix: Some(1) },
    listing_ref,
    tx,
  )
}

test swap_cancel_by_seller_even_when_paused_ok() {
  let listing_ref = ref_at(20)
  let bond_id = derive_unique_id(ref_at(0))
  let datum = sample_listing(bond_id)
  let tx =
    Transaction { ..placeholder, extra_signatories: [buyer_pkh] }
      |> with_settings(True)
  receipt_swap.receipt_swap.spend(
    settings_policy,
    settings_token_name,
    receipt_auth_hash,
    Some(datum),
    CancelListing,
    listing_ref,
    tx,
  )
}

// S10: Double satisfaction — seller output tagged with a DIFFERENT listing OutputReference.
test s10_fail_double_satisfaction_wrong_tag() fail {
  let listing_ref = ref_at(20)
  let other_ref = ref_at(21)
  let bond_id = derive_unique_id(ref_at(0))
  let (tx, datum) =
    build_swap_tx(listing_ref, bond_id, 99_500_000, 1_000_000, other_ref, False)
  receipt_swap.receipt_swap.spend(
    settings_policy,
    settings_token_name,
    receipt_auth_hash,
    Some(datum),
    BuyReceipt { seller_out_ix: 0, fee_out_ix: Some(1) },
    listing_ref,
    tx,
  )
}

// S3: Underpay seller by 1 lovelace.
test s3_fail_swap_short_seller_payment() fail {
  let listing_ref = ref_at(20)
  let bond_id = derive_unique_id(ref_at(0))
  let (tx, datum) =
    build_swap_tx(listing_ref, bond_id, 99_499_999, 1_000_000, listing_ref, False)
  receipt_swap.receipt_swap.spend(
    settings_policy,
    settings_token_name,
    receipt_auth_hash,
    Some(datum),
    BuyReceipt { seller_out_ix: 0, fee_out_ix: Some(1) },
    listing_ref,
    tx,
  )
}

// S3: Underpay protocol secondary fee.
test s3_fail_swap_short_fee() fail {
  let listing_ref = ref_at(20)
  let bond_id = derive_unique_id(ref_at(0))
  let (tx, datum) =
    build_swap_tx(listing_ref, bond_id, 99_500_000, 499_999, listing_ref, False)
  receipt_swap.receipt_swap.spend(
    settings_policy,
    settings_token_name,
    receipt_auth_hash,
    Some(datum),
    BuyReceipt { seller_out_ix: 0, fee_out_ix: Some(1) },
    listing_ref,
    tx,
  )
}

// S3: Buying receipt while protocol is paused.
test s3_fail_swap_when_paused() fail {
  let listing_ref = ref_at(20)
  let bond_id = derive_unique_id(ref_at(0))
  let (tx, datum) =
    build_swap_tx(listing_ref, bond_id, 99_500_000, 1_000_000, listing_ref, True)
  receipt_swap.receipt_swap.spend(
    settings_policy,
    settings_token_name,
    receipt_auth_hash,
    Some(datum),
    BuyReceipt { seller_out_ix: 0, fee_out_ix: Some(1) },
    listing_ref,
    tx,
  )
}

// S11: Unauthorized non-seller attempting CancelListing.
test s11_fail_swap_unauthorized_cancel() fail {
  let listing_ref = ref_at(20)
  let bond_id = derive_unique_id(ref_at(0))
  let datum = sample_listing(bond_id)
  let tx =
    Transaction { ..placeholder, extra_signatories: [attacker_pkh] }
      |> with_settings(False)
  receipt_swap.receipt_swap.spend(
    settings_policy,
    settings_token_name,
    receipt_auth_hash,
    Some(datum),
    CancelListing,
    listing_ref,
    tx,
  )
}
