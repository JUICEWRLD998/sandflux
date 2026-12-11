//// On-chain validation helpers for wrapping `ContractsLibrary/linear_vesting`
//// outputs into Liquid Vesting Receipt NFTs.
////
//// Closes `linear_vesting`'s documented unvalidated-lock footgun on-chain:
//// every wrapped vesting output must have a valid schedule, strictly ascending
//// positive bundle, clean value (no unlisted non-ADA assets), and full initial
//// funding covering every listed asset total.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{InlineDatum, Output}
use contracts_library/vesting/linear.{bundle_well_formed}
use contracts_library/vesting/types.{VestedAsset, VestingDatum}

/// Canonical `linear_vesting` output address bound to a specific `bond_id`.
///
/// Embedding `bond_id` in `stake_credential = Some(Inline(VerificationKey(bond_id)))`
/// leverages `linear_vesting`'s own `same_instance` invariant, which preserves
/// both `payment_credential` and `stake_credential` verbatim across partial
/// claims with zero edits to the library contract.
pub fn bond_vesting_address(
  linear_vesting_hash: ScriptHash,
  bond_id: AssetName,
) -> Address {
  Address {
    payment_credential: Script(linear_vesting_hash),
    stake_credential: Some(Inline(VerificationKey(bond_id))),
  }
}

/// Check that a locked `linear_vesting` output is clean: no reference script,
/// and every non-ADA token held in `output.value` is declared in `vesting`.
pub fn is_clean_vesting_output(
  output: Output,
  vesting: List<VestedAsset>,
) -> Bool {
  output.reference_script == None && list.all(
    assets.flatten(output.value),
    fn(entry) {
      let (policy, name, _) = entry
      policy == assets.ada_policy_id || list.any(
        vesting,
        fn(asset) { asset.policy == policy && asset.name == name },
      )
    },
  )
}

/// Validate a wrapped `linear_vesting` output at Receipt NFT mint time.
///
/// Enforces:
/// 1. Exact address `(Script(linear_vesting_hash), Inline(VerificationKey(bond_id)))`
/// 2. Inline `VestingDatum` with `beneficiary == Script(receipt_auth_policy)`
/// 3. Strictly valid schedule: `start_time < end_time < recovery_time`
/// 4. Non-empty, strictly ascending bundle (`bundle_well_formed`) with every `total > 0`
/// 5. Output is clean (no reference script, no unlisted non-ADA tokens)
/// 6. Output actually locks `>= asset.total` of every listed asset
pub fn is_valid_wrapped_vesting(
  output: Output,
  linear_vesting_hash: ScriptHash,
  receipt_auth_policy: PolicyId,
  bond_id: AssetName,
) -> Bool {
  if output.address != bond_vesting_address(linear_vesting_hash, bond_id) {
    False
  } else {
    when output.datum is {
      InlineDatum(raw) -> {
        expect vd: VestingDatum = raw
        and {
          vd.beneficiary == Script(receipt_auth_policy),
          vd.start_time < vd.end_time,
          vd.end_time < vd.recovery_time,
          !list.is_empty(vd.vesting),
          bundle_well_formed(vd.vesting),
          is_clean_vesting_output(output, vd.vesting),
          list.all(
            vd.vesting,
            fn(asset) {
              asset.total > 0 && assets.quantity_of(
                output.value,
                asset.policy,
                asset.name,
              ) >= asset.total
            },
          ),
        }
      }
      _ -> False
    }
  }
}
