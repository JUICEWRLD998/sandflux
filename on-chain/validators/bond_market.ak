//// Sandflux `bond_market` multi-validator (`mint` + `spend`).
////
//// Manages oracle-free Sequential Dutch Auction (SDA) POL bond markets.
//// Composes three unmodified ContractsLibrary contracts in a single BuyBond tx:
////   - `settings` (reference input): fee_bps, fee_treasury, max_tx_window_ms, paused
////   - `smart_wallet` (Spend/Deposit): receives issuer net quote proceeds
////   - `linear_vesting` (output lock): locks buyer's discounted payout tokens with
////     beneficiary = Script(receipt_auth_hash) & stake = Inline(VerificationKey(bond_id))

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Transaction, find_input,
}
use contracts_library/authorization
use contracts_library/vesting/types.{VestedAsset, VestingDatum} as vesting_types
use sandflux/pricing.{
  fee_ceil, max_primary_fee_bps, quote_amount_ceil, sda_bumped_price,
  sda_decayed_price,
}
use sandflux/types.{
  AddressTarget, BurnMarket, BuyBond, CloseMarket, CreateMarket, MarketDatum,
  MarketMintRedeemer, MarketSpendRedeemer, SmartWalletTarget, derive_unique_id,
  read_protocol_settings,
}
use sandflux/vesting_check.{bond_vesting_address}

fn validate_treasury_delivery(
  tx: Transaction,
  datum: MarketDatum,
  own_ref: OutputReference,
  treasury_out: Output,
  issuer_net: Int,
) -> Bool {
  when datum.treasury is {
    SmartWalletTarget { policy, name } -> {
      // Authenticate the issuer's smart_wallet input strictly by its unique NFT (S4).
      expect Some(sw_in) =
        list.find(
          tx.inputs,
          fn(i) {
            i.output.address.payment_credential == Script(policy) && assets.has_nft(
              i.output.value,
              policy,
              name,
            )
          },
        )

      let in_quote =
        assets.quantity_of(
          sw_in.output.value,
          datum.quote_asset.policy,
          datum.quote_asset.name,
        )
      let out_quote =
        assets.quantity_of(
          treasury_out.value,
          datum.quote_asset.policy,
          datum.quote_asset.name,
        )

      and {
        treasury_out.address == sw_in.output.address,
        assets.has_nft(treasury_out.value, policy, name),
        out_quote - in_quote >= issuer_net,
      }
    }

    AddressTarget { address } -> and {
        treasury_out.address == address,
        assets.quantity_of(
          treasury_out.value,
          datum.quote_asset.policy,
          datum.quote_asset.name,
        ) >= issuer_net,
        treasury_out.datum == InlineDatum(own_ref),
      }
  }
}

validator bond_market(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  linear_vesting_hash: ScriptHash,
  receipt_auth_hash: ScriptHash,
) {
  /// Mint a unique one-shot market NFT on CreateMarket, or burn it on CloseMarket / sellout.
  mint(rdmr: MarketMintRedeemer, own_policy: PolicyId, tx: Transaction) {
    let minted_pairs =
      tx.mint
        |> assets.tokens(own_policy)
        |> dict.to_pairs()

    when rdmr is {
      CreateMarket { seed_ref, market_out_ix } -> {
        let settings =
          read_protocol_settings(tx, settings_policy, settings_token_name)
        expect !settings.paused
        expect settings.max_tx_window_ms > 0
        expect settings.min_vesting_ms > 0

        let seed_spent =
          list.any(tx.inputs, fn(i) { i.output_reference == seed_ref })
        let market_id = derive_unique_id(seed_ref)
        expect minted_pairs == [Pair(market_id, 1)]

        expect Some(market_out) = list.at(tx.outputs, market_out_ix)
        expect market_out.address.payment_credential == Script(own_policy)
        expect market_out.reference_script == None
        expect assets.has_nft(market_out.value, own_policy, market_id)

        expect InlineDatum(raw) = market_out.datum
        expect d: MarketDatum = raw

        expect Finite(valid_until) = tx.validity_range.upper_bound.bound_type

        and {
          seed_spent,
          d.market_id == market_id,
          authorization.is_authorized(
            d.issuer,
            tx.extra_signatories,
            tx.withdrawals,
          ),
          d.payout_asset != d.quote_asset,
          d.remaining_capacity > 0,
          d.max_payout_per_tx > 0,
          d.max_payout_per_tx <= d.remaining_capacity,
          d.min_price > 0,
          d.min_price <= d.last_price,
          d.last_price <= d.max_price,
          d.decay_per_sec >= 0,
          d.bump_per_unit >= 0,
          d.vesting_duration_ms >= settings.min_vesting_ms,
          d.vesting_duration_ms > 0,
          d.recovery_grace_ms > 0,
          d.last_fill_time <= valid_until,
          d.market_close_time > valid_until,
          d.market_close_time > d.last_fill_time,
          // 100% upfront payout capacity locked on-chain (zero off-chain trust hole).
          assets.quantity_of(
            market_out.value,
            d.payout_asset.policy,
            d.payout_asset.name,
          ) >= d.remaining_capacity,
        }
      }

      BurnMarket { market_id } -> {
        expect minted_pairs == [Pair(market_id, -1)]
        // Must spend the authentic market UTxO so `spend` validates CloseMarket or sellout.
        list.any(
          tx.inputs,
          fn(i) {
            i.output.address.payment_credential == Script(own_policy) && assets.has_nft(
              i.output.value,
              own_policy,
              market_id,
            )
          },
        )
      }
    }
  }

  /// Spend a bond market UTxO either to fill a bond (`BuyBond`) or close it (`CloseMarket`).
  spend(
    datum_opt: Option<MarketDatum>,
    rdmr: MarketSpendRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum_opt
    expect Some(own_input) = find_input(tx.inputs, own_ref)
    expect Script(own_policy) = own_input.output.address.payment_credential
    expect assets.has_nft(own_input.output.value, own_policy, datum.market_id)

    when rdmr is {
      BuyBond {
        payout_qty,
        seed_ref,
        market_out_ix,
        vesting_out_ix,
        fee_out_ix,
        treasury_out_ix,
      } -> {
        let settings =
          read_protocol_settings(tx, settings_policy, settings_token_name)
        expect !settings.paused
        expect settings.fee_bps >= 0 && settings.fee_bps <= max_primary_fee_bps
        expect settings.max_tx_window_ms > 0

        // Single bond_market spend per tx eliminates cross-market double satisfaction.
        let own_market_inputs =
          list.count(
            tx.inputs,
            fn(i) { i.output.address.payment_credential == Script(own_policy) },
          )
        expect own_market_inputs == 1

        // Tight validity bounds (S1).
        expect Finite(valid_from) = tx.validity_range.lower_bound.bound_type
        expect Finite(valid_until) = tx.validity_range.upper_bound.bound_type
        expect valid_from <= valid_until
        expect valid_until - valid_from <= settings.max_tx_window_ms
        expect valid_until <= datum.market_close_time
        expect valid_from >= datum.last_fill_time

        // Quantity bounds (S9).
        expect payout_qty > 0
        expect payout_qty <= datum.remaining_capacity
        expect payout_qty <= datum.max_payout_per_tx

        // Conservative SDA pricing & fee split (S1, S3, S9).
        let decayed_price =
          sda_decayed_price(
            datum.last_price,
            datum.min_price,
            datum.decay_per_sec,
            datum.last_fill_time,
            valid_from,
          )
        let required_quote = quote_amount_ceil(payout_qty, decayed_price)
        expect required_quote > 0
        let protocol_fee = fee_ceil(required_quote, settings.fee_bps)
        let issuer_net = required_quote - protocol_fee
        let next_price =
          sda_bumped_price(
            decayed_price,
            datum.max_price,
            datum.bump_per_unit,
            payout_qty,
          )

        // Continuing market UTxO OR clean NFT burn on full sellout (S9).
        let new_remaining = datum.remaining_capacity - payout_qty
        let market_continuation_ok =
          if new_remaining > 0 {
            expect Some(m_ix) = market_out_ix
            expect Some(m_out) = list.at(tx.outputs, m_ix)
            expect InlineDatum(m_raw) = m_out.datum
            expect new_datum: MarketDatum = m_raw
            let expected_datum =
              MarketDatum {
                ..datum,
                remaining_capacity: new_remaining,
                last_price: next_price,
                last_fill_time: valid_from,
              }
            let min_ada_preserved =
              if datum.payout_asset.policy == assets.ada_policy_id {
                True
              } else {
                assets.lovelace_of(m_out.value) >= assets.lovelace_of(
                  own_input.output.value,
                )
              }
            and {
              m_out.address == own_input.output.address,
              m_out.reference_script == None,
              assets.has_nft(m_out.value, own_policy, datum.market_id),
              assets.quantity_of(
                m_out.value,
                datum.payout_asset.policy,
                datum.payout_asset.name,
              ) >= new_remaining,
              min_ada_preserved,
              new_datum == expected_datum,
            }
          } else {
            market_out_ix == None && assets.quantity_of(
              tx.mint,
              own_policy,
              datum.market_id,
            ) == -1
          }

        // Protocol fee output (S3).
        let fee_ok =
          if protocol_fee > 0 {
            expect Some(f_ix) = fee_out_ix
            expect Some(f_out) = list.at(tx.outputs, f_ix)
            and {
              f_out.address == settings.fee_treasury,
              assets.quantity_of(
                f_out.value,
                datum.quote_asset.policy,
                datum.quote_asset.name,
              ) >= protocol_fee,
              f_out.datum == InlineDatum(own_ref),
            }
          } else {
            True
          }

        // Issuer treasury net quote proceeds (S4).
        expect Some(t_out) = list.at(tx.outputs, treasury_out_ix)
        let treasury_ok =
          validate_treasury_delivery(tx, datum, own_ref, t_out, issuer_net)

        // Liquid Vesting Receipt NFT mint + exact linear_vesting output (S2, S7).
        let bond_id = derive_unique_id(seed_ref)
        let receipt_minted =
          assets.quantity_of(tx.mint, receipt_auth_hash, bond_id) == 1

        expect Some(v_out) = list.at(tx.outputs, vesting_out_ix)
        expect InlineDatum(v_raw) = v_out.datum
        expect vd: VestingDatum = v_raw

        let expected_end = valid_until + datum.vesting_duration_ms
        let expected_vesting =
          VestingDatum {
            beneficiary: Script(receipt_auth_hash),
            locker: datum.issuer,
            vesting: [
              VestedAsset {
                policy: datum.payout_asset.policy,
                name: datum.payout_asset.name,
                total: payout_qty,
              },
            ],
            start_time: valid_until,
            end_time: expected_end,
            recovery_time: expected_end + datum.recovery_grace_ms,
          }

        let vesting_ok = and {
            v_out.address == bond_vesting_address(linear_vesting_hash, bond_id),
            v_out.reference_script == None,
            vd == expected_vesting,
            assets.quantity_of(
              v_out.value,
              datum.payout_asset.policy,
              datum.payout_asset.name,
            ) >= payout_qty,
          }

        and {
          market_continuation_ok,
          fee_ok,
          treasury_ok,
          receipt_minted,
          vesting_ok,
        }
      }

      // Issuer may close and reclaim remaining payout capacity even if paused (S11).
      CloseMarket -> and {
          authorization.is_authorized(
            datum.issuer,
            tx.extra_signatories,
            tx.withdrawals,
          ),
          assets.quantity_of(tx.mint, own_policy, datum.market_id) == -1,
        }
    }
  }

  else(_) {
    fail
  }
}
