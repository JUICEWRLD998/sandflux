//// Pure integer-only Sequential Dutch Auction (SDA) pricing and fee math.
////
//// All formulas round strictly conservatively (against the buyer / in favor of
//// the issuer and protocol) so dust and validity-window exploits are impossible.

use aiken/math

/// Fixed-point price scale: 1.0 quote unit per payout unit = 1_000_000.
pub const price_scale: Int = 1_000_000

/// Basis-points denominator: 100% = 10_000 bps.
pub const bps_denom: Int = 10_000

/// Maximum primary bond fee allowed by protocol guardrails (10%).
pub const max_primary_fee_bps: Int = 1_000

/// Maximum secondary OTC swap fee allowed by protocol guardrails (5%).
pub const max_secondary_fee_bps: Int = 500

/// Compute the conservative decayed auction price at `valid_from` (POSIX ms).
///
/// Uses integer-floored elapsed seconds from `last_fill_time` to `valid_from`
/// (never `valid_until`), clamped below at `min_price`.
pub fn sda_decayed_price(
  last_price: Int,
  min_price: Int,
  decay_per_sec: Int,
  last_fill_time: Int,
  valid_from: Int,
) -> Int {
  let elapsed_ms = math.max(0, valid_from - last_fill_time)
  let elapsed_sec = elapsed_ms / 1_000
  let drop = decay_per_sec * elapsed_sec
  math.max(min_price, last_price - drop)
}

/// Compute the gross quote asset payment required for `payout_qty` units at
/// `unit_price` (scaled by `price_scale`), rounded UP (ceiling) to eliminate
/// zero-cost dust fills.
pub fn quote_amount_ceil(payout_qty: Int, unit_price: Int) -> Int {
  expect payout_qty > 0 && unit_price > 0
  ( payout_qty * unit_price + price_scale - 1 ) / price_scale
}

/// Compute a basis-points fee on `gross_amount`, rounded UP (ceiling) whenever
/// `fee_bps > 0`, and `0` when `fee_bps == 0`.
pub fn fee_ceil(gross_amount: Int, fee_bps: Int) -> Int {
  expect gross_amount >= 0 && fee_bps >= 0 && fee_bps <= bps_denom
  if fee_bps == 0 || gross_amount == 0 {
    0
  } else {
    ( gross_amount * fee_bps + bps_denom - 1 ) / bps_denom
  }
}

/// Compute the post-fill anchor price with a linear demand bump per unit,
/// clamped above at `max_price`.
///
/// Because the bump is linear in `payout_qty`, splitting one large purchase
/// into smaller fills at the same timestamp never lowers total cost.
pub fn sda_bumped_price(
  decayed_price: Int,
  max_price: Int,
  bump_per_unit: Int,
  payout_qty: Int,
) -> Int {
  expect payout_qty > 0 && bump_per_unit >= 0
  math.min(max_price, decayed_price + bump_per_unit * payout_qty)
}
