//// Sandflux `receipt_auth` multi-validator (`mint` + `withdraw` + `publish`).
////
//// Turns unmodified `ContractsLibrary/linear_vesting` UTxOs into liquid,
//// transferable Receipt NFTs via pluggable `beneficiary = Script(receipt_auth)`
//// authorization (`withdraw-0`) and `stake_credential = Inline(VerificationKey(bond_id))`.
////
//// Also works standalone ("Wrap Vesting") to wrap any well-formed, fully funded
//// `linear_vesting` schedule into a tradeable Receipt NFT, closing
//// `linear_vesting`'s unvalidated-lock footgun on-chain at mint time.

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address.{Credential, Inline, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{InlineDatum, Input, Transaction}
use contracts_library/vesting/types.{VestingDatum} as vesting_types
use contracts_library/withdraw_zero
use sandflux/types.{BurnReceipt, MintReceipt, ReceiptMintRedeemer, derive_unique_id}
use sandflux/vesting_check.{bond_vesting_address, is_valid_wrapped_vesting}

fn inputs_hold_nft(
  inputs: List<Input>,
  policy: PolicyId,
  name: ByteArray,
) -> Bool {
  list.any(inputs, fn(i) { assets.has_nft(i.output.value, policy, name) })
}

validator receipt_auth(linear_vesting_hash: ScriptHash) {
  /// Mint a unique one-shot Receipt NFT bound to a well-formed, fully funded
  /// `linear_vesting` output, or burn one or more Receipt NFTs.
  mint(rdmr: ReceiptMintRedeemer, own_policy: PolicyId, tx: Transaction) {
    let minted_pairs =
      tx.mint
        |> assets.tokens(own_policy)
        |> dict.to_pairs()

    when rdmr is {
      MintReceipt { seed_ref } -> {
        // One-shot uniqueness: `seed_ref` must be spent in this transaction.
        let seed_spent =
          list.any(tx.inputs, fn(i) { i.output_reference == seed_ref })
        let bond_id = derive_unique_id(seed_ref)
        let exact_mint = minted_pairs == [Pair(bond_id, 1)]

        // Locate all outputs targeting this bond's canonical vesting address.
        let target_addr = bond_vesting_address(linear_vesting_hash, bond_id)
        let matching_outputs =
          list.filter(tx.outputs, fn(o) { o.address == target_addr })

        // Exactly one well-formed, clean, fully funded linear_vesting output.
        let valid_vesting =
          when matching_outputs is {
            [vest_out] ->
              is_valid_wrapped_vesting(
                vest_out,
                linear_vesting_hash,
                own_policy,
                bond_id,
              )
            _ -> False
          }

        seed_spent && exact_mint && valid_vesting
      }

      BurnReceipt ->
        !list.is_empty(minted_pairs) && list.all(
          minted_pairs,
          fn(pair) { pair.2nd < 0 },
        )
    }
  }

  /// Withdraw-0 beneficiary authorizer for unmodified `ContractsLibrary/linear_vesting`.
  ///
  /// Inspects EVERY `linear_vesting` input in `tx.inputs` whose `beneficiary`
  /// is `Script(own_hash)`:
  /// 1. Extracts `bond_id` from its `stake_credential = Some(Inline(VerificationKey(bond_id)))`.
  /// 2. Requires the matching Receipt NFT `(own_hash, bond_id)` to be spent in `tx.inputs`
  ///    (prevents cross-NFT claim theft / double satisfaction — S5).
  /// 3. If any continuing vesting output exists at the same address (partial claim),
  ///    forbids burning `(own_hash, bond_id)` (prevents premature NFT destruction — S6).
  withdraw(_rdmr: Data, account: Credential, tx: Transaction) {
    expect Script(own_hash) = account

    let relevant_inputs =
      list.filter(
        tx.inputs,
        fn(input) {
          if input.output.address.payment_credential == Script(
            linear_vesting_hash,
          ) {
            when input.output.datum is {
              InlineDatum(raw) -> {
                expect vd: VestingDatum = raw
                vd.beneficiary == Script(own_hash)
              }
              _ -> False
            }
          } else {
            False
          }
        },
      )

    !list.is_empty(relevant_inputs) && list.all(
      relevant_inputs,
      fn(input) {
        expect Some(Inline(VerificationKey(bond_id))) =
          input.output.address.stake_credential

        let holds_receipt = inputs_hold_nft(tx.inputs, own_hash, bond_id)
        let has_continuation =
          list.any(
            tx.outputs,
            fn(out) { out.address == input.output.address },
          )
        let burn_ok =
          if has_continuation {
            assets.quantity_of(tx.mint, own_hash, bond_id) == 0
          } else {
            assets.quantity_of(tx.mint, own_hash, bond_id) <= 0
          }

        holds_receipt && burn_ok
      },
    )
  }

  /// Allow one-time stake registration; permanently reject deregistration so
  /// nobody can DoS `linear_vesting` claims (S8).
  publish(_rdmr: Data, certificate: Certificate, _tx: Transaction) {
    withdraw_zero.accept_registration(certificate)
  }

  else(_) {
    fail
  }
}
