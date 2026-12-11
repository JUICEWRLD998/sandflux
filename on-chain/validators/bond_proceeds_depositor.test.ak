//// Unit & adversarial tests for `bond_proceeds_depositor` (`smart_wallet` hook).

use bond_proceeds_depositor
use cardano/address.{Script}
use cardano/assets.{from_lovelace}
use cardano/certificate.{RegisterCredential}
use cardano/transaction.{Input, NoDatum, Output, Transaction, placeholder}
use sandflux/test_helpers.{
  address_with_script, bond_market_hash, depositor_hash, ref_at,
  smart_wallet_hash, smart_wallet_input, smart_wallet_output,
  smart_wallet_token_name,
}
use sandflux/types.{ProceedsState}

fn market_dummy_input() -> Input {
  Input {
    output_reference: ref_at(1),
    output: Output {
      address: address_with_script(bond_market_hash),
      value: from_lovelace(2_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

test depositor_publish_zero_init_ok() {
  let cert =
    RegisterCredential { credential: Script(depositor_hash), deposit: Never }
  let tx =
    Transaction {
      ..placeholder,
      outputs: [
        smart_wallet_output(
          2_000_000,
          ProceedsState { total_raised: 0, fill_count: 0 },
        ),
      ],
    }
  bond_proceeds_depositor.bond_proceeds_depositor.publish(
    Script(smart_wallet_hash),
    smart_wallet_token_name,
    bond_market_hash,
    assets.ada_policy_id,
    assets.ada_asset_name,
    Void,
    cert,
    tx,
  )
}

test depositor_fail_publish_nonzero_init() fail {
  let cert =
    RegisterCredential { credential: Script(depositor_hash), deposit: Never }
  let tx =
    Transaction {
      ..placeholder,
      outputs: [
        smart_wallet_output(
          2_000_000,
          ProceedsState { total_raised: 100, fill_count: 0 },
        ),
      ],
    }
  bond_proceeds_depositor.bond_proceeds_depositor.publish(
    Script(smart_wallet_hash),
    smart_wallet_token_name,
    bond_market_hash,
    assets.ada_policy_id,
    assets.ada_asset_name,
    Void,
    cert,
    tx,
  )
}

test depositor_withdraw_records_bond_proceeds_ok() {
  let sw_in =
    smart_wallet_input(
      2,
      5_000_000,
      ProceedsState { total_raised: 10_000_000, fill_count: 1 },
    )
  let sw_out =
    smart_wallet_output(
      25_000_000,
      ProceedsState { total_raised: 30_000_000, fill_count: 2 },
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [market_dummy_input(), sw_in],
      outputs: [sw_out],
    }
  bond_proceeds_depositor.bond_proceeds_depositor.withdraw(
    Script(smart_wallet_hash),
    smart_wallet_token_name,
    bond_market_hash,
    assets.ada_policy_id,
    assets.ada_asset_name,
    Void,
    Script(depositor_hash),
    tx,
  )
}

test depositor_fail_without_bond_market_provenance() fail {
  let sw_in =
    smart_wallet_input(
      2,
      5_000_000,
      ProceedsState { total_raised: 0, fill_count: 0 },
    )
  let sw_out =
    smart_wallet_output(
      25_000_000,
      ProceedsState { total_raised: 20_000_000, fill_count: 1 },
    )
  let tx = Transaction { ..placeholder, inputs: [sw_in], outputs: [sw_out] }
  bond_proceeds_depositor.bond_proceeds_depositor.withdraw(
    Script(smart_wallet_hash),
    smart_wallet_token_name,
    bond_market_hash,
    assets.ada_policy_id,
    assets.ada_asset_name,
    Void,
    Script(depositor_hash),
    tx,
  )
}

test depositor_fail_forged_counter() fail {
  let sw_in =
    smart_wallet_input(
      2,
      5_000_000,
      ProceedsState { total_raised: 0, fill_count: 0 },
    )
  let sw_out =
    smart_wallet_output(
      25_000_000,
      ProceedsState { total_raised: 99_999_999, fill_count: 1 },
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [market_dummy_input(), sw_in],
      outputs: [sw_out],
    }
  bond_proceeds_depositor.bond_proceeds_depositor.withdraw(
    Script(smart_wallet_hash),
    smart_wallet_token_name,
    bond_market_hash,
    assets.ada_policy_id,
    assets.ada_asset_name,
    Void,
    Script(depositor_hash),
    tx,
  )
}

test depositor_fail_zero_deposit() fail {
  let sw_in =
    smart_wallet_input(
      2,
      5_000_000,
      ProceedsState { total_raised: 0, fill_count: 0 },
    )
  let sw_out =
    smart_wallet_output(
      5_000_000,
      ProceedsState { total_raised: 0, fill_count: 1 },
    )
  let tx =
    Transaction {
      ..placeholder,
      inputs: [market_dummy_input(), sw_in],
      outputs: [sw_out],
    }
  bond_proceeds_depositor.bond_proceeds_depositor.withdraw(
    Script(smart_wallet_hash),
    smart_wallet_token_name,
    bond_market_hash,
    assets.ada_policy_id,
    assets.ada_asset_name,
    Void,
    Script(depositor_hash),
    tx,
  )
}
