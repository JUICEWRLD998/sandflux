//// Sandflux `receipt_swap` spending validator.
////
//// Trustless fixed-price secondary OTC market for Liquid Vesting Receipt NFTs.
//// Enforces the `ContractsLibrary/settings`-governed secondary swap fee and
//// prevents double-satisfaction attacks via OutputReference-tagged payouts (S10).

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction, find_input}
use contracts_library/authorization
use sandflux/pricing.{fee_ceil, max_secondary_fee_bps}
use sandflux/types.{
  BuyReceipt, CancelListing, ListingDatum, SwapRedeemer, read_protocol_settings,
}

validator receipt_swap(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  receipt_auth_hash: ScriptHash,
) {
  spend(
    datum_opt: Option<ListingDatum>,
    rdmr: SwapRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum_opt

    when rdmr is {
      BuyReceipt { seller_out_ix, fee_out_ix } -> {
        let settings =
          read_protocol_settings(tx, settings_policy, settings_token_name)
        expect !settings.paused
        expect
          settings.secondary_fee_bps >= 0 && settings.secondary_fee_bps <= max_secondary_fee_bps
        expect datum.ask_amount > 0

        expect Some(own_input) = find_input(tx.inputs, own_ref)
        expect
          assets.has_nft(own_input.output.value, receipt_auth_hash, datum.bond_id)

        let fee = fee_ceil(datum.ask_amount, settings.secondary_fee_bps)
        let seller_net = datum.ask_amount - fee

        // Seller net payment tagged with `own_ref` prevents double satisfaction (S10).
        expect Some(s_out) = list.at(tx.outputs, seller_out_ix)
        let seller_ok = and {
            s_out.address == datum.seller_address,
            assets.quantity_of(
              s_out.value,
              datum.ask_asset.policy,
              datum.ask_asset.name,
            ) >= seller_net,
            s_out.datum == InlineDatum(own_ref),
          }

        // Protocol secondary fee output tagged with `own_ref` (S3, S10).
        let fee_ok =
          if fee > 0 {
            expect Some(f_ix) = fee_out_ix
            expect Some(f_out) = list.at(tx.outputs, f_ix)
            and {
              f_out.address == settings.fee_treasury,
              assets.quantity_of(
                f_out.value,
                datum.ask_asset.policy,
                datum.ask_asset.name,
              ) >= fee,
              f_out.datum == InlineDatum(own_ref),
            }
          } else {
            True
          }

        seller_ok && fee_ok
      }

      // Seller may always cancel and reclaim their Receipt NFT even if paused (S11).
      CancelListing ->
        authorization.is_authorized(
          datum.seller,
          tx.extra_signatories,
          tx.withdrawals,
        )
    }
  }

  else(_) {
    fail
  }
}
