//// Sandflux `bond_proceeds_depositor` withdraw-0 hook for `ContractsLibrary/smart_wallet`.
////
//// Registered in the issuer's `smart_wallet` `depositors` map. Uses the library's
//// per-script mutable `Data` slot to enforce on-chain bond-market provenance and
//// maintain a verifiable cumulative `{ total_raised, fill_count }` accounting ledger
//// inside the issuer's treasury datum on every atomic `BuyBond` deposit.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/withdrawal.{
  Depositor, own_depositor_data, own_depositor_data_in, reference_publish,
}
use sandflux/types.{ProceedsState}

validator bond_proceeds_depositor(
  wallet: Credential,
  wallet_token_name: AssetName,
  bond_market_hash: ScriptHash,
  quote_policy: PolicyId,
  quote_name: AssetName,
) {
  /// Validates initial `ProceedsState { total_raised: 0, fill_count: 0 }` on
  /// registration, and allows clean unregistration via `smart_wallet`'s
  /// `UpdatePermissions` / `Close` using `ContractsLibrary`'s `reference_publish`.
  publish(_rdmr: Data, certificate: Certificate, self: Transaction) {
    reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      Depositor,
      fn(raw) {
        expect init: ProceedsState = raw
        init.total_raised == 0 && init.fill_count == 0
      },
    )
  }

  /// Invoked via withdraw-0 on every `smart_wallet` `Deposit`.
  /// Enforces that:
  ///   1. A Sandflux `bond_market` UTxO is spent in this transaction (provenance).
  ///   2. Strictly positive `quote_asset` entered the authentic NFT-bearing wallet.
  ///   3. `ProceedsState` advances by `(+added, +1)` verbatim.
  withdraw(_rdmr: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account

    expect old_state: ProceedsState =
      own_depositor_data_in(self, wallet, wallet_token_name, own_hash)
    expect new_state: ProceedsState =
      own_depositor_data(self, wallet, wallet_token_name, own_hash)

    let from_bond_market =
      list.any(
        self.inputs,
        fn(i) { i.output.address.payment_credential == Script(bond_market_hash) },
      )

    let in_val =
      checks.sum_at_credential(
        list.map(self.inputs, fn(i) { i.output }),
        wallet,
        wallet_token_name,
      )
    let out_val =
      checks.sum_at_credential(self.outputs, wallet, wallet_token_name)

    let added =
      assets.quantity_of(out_val, quote_policy, quote_name) - assets.quantity_of(
        in_val,
        quote_policy,
        quote_name,
      )

    and {
      from_bond_market,
      added > 0,
      new_state.total_raised == old_state.total_raised + added,
      new_state.fill_count == old_state.fill_count + 1,
    }
  }

  else(_) {
    fail
  }
}
