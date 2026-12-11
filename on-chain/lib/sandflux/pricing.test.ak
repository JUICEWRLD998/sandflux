//// Unit and property-based fuzz tests for Sandflux SDA pricing math and ID derivation.

use aiken/fuzz
use aiken/primitive/bytearray
use cardano/transaction.{OutputReference}
use sandflux/pricing.{
  bps_denom, fee_ceil, max_primary_fee_bps, price_scale, quote_amount_ceil,
  sda_bumped_price, sda_decayed_price,
}
use sandflux/types.{derive_unique_id}

test decay_zero_elapsed() {
  sda_decayed_price(1_000_000, 500_000, 1_000, 10_000, 10_000) == 1_000_000
}

test decay_subsecond_floors_to_zero() {
  // 999 ms elapsed must floor to 0 seconds (strictly conservative for issuer).
  sda_decayed_price(1_000_000, 500_000, 10_000, 10_000, 10_999) == 1_000_000
}

test decay_exact_seconds_and_floor_clamp() {
  let mid = sda_decayed_price(1_000_000, 500_000, 10_000, 10_000, 35_000)
  let floored = sda_decayed_price(1_000_000, 500_000, 10_000, 10_000, 200_000)
  mid == 750_000 && floored == 500_000
}

test decay_is_monotone_non_increasing() {
  let p0 = sda_decayed_price(2_000_000, 400_000, 5_000, 100_000, 100_000)
  let p1 = sda_decayed_price(2_000_000, 400_000, 5_000, 100_000, 150_000)
  let p2 = sda_decayed_price(2_000_000, 400_000, 5_000, 100_000, 300_000)
  let p3 = sda_decayed_price(2_000_000, 400_000, 5_000, 100_000, 999_000)
  p0 >= p1 && p1 >= p2 && p2 >= p3 && p3 == 400_000
}

test quote_amount_rounds_up_dust() {
  // Even 1 unit at price 1 (1e-6 quote/unit) rounds UP to 1 (never 0!).
  let dust = quote_amount_ceil(1, 1)
  // Exact multiple has no extra +1.
  let exact = quote_amount_ceil(5, 2 * price_scale)
  // 1 unit above exact multiple rounds up by 1.
  let ceil1 = quote_amount_ceil(1, 2 * price_scale + 1)
  dust == 1 && exact == 10 && ceil1 == 3
}

test fee_ceil_zero_and_rounding() {
  let zero_bps = fee_ceil(100_000_000, 0)
  let exact = fee_ceil(10_000, 250)
  let rounded_up = fee_ceil(10_001, 250)
  let tiny = fee_ceil(1, 50)
  zero_bps == 0 && exact == 250 && rounded_up == 251 && tiny == 1
}

test bump_linear_and_capped_at_max() {
  let bumped = sda_bumped_price(1_000_000, 1_500_000, 2_000, 100)
  let capped = sda_bumped_price(1_000_000, 1_500_000, 2_000, 500)
  bumped == 1_200_000 && capped == 1_500_000
}

test anti_splitting_invariant() {
  // Buying 200 units in one fill at price P0 costs 200 * P0.
  // Splitting into 100 + 100 at the same timestamp bumps the 2nd fill to P0 + 100*bump,
  // so split total cost is strictly >= single-fill cost!
  let p0 = 1_000_000_000
  let max_p = 5_000_000_000
  let bump = 5_000_000
  let single_cost = quote_amount_ceil(200, p0)
  let fill1_cost = quote_amount_ceil(100, p0)
  let p1 = sda_bumped_price(p0, max_p, bump, 100)
  let fill2_cost = quote_amount_ceil(100, p1)
  fill1_cost + fill2_cost > single_cost
}

test derive_unique_id_length_and_uniqueness() {
  let r0 =
    OutputReference {
      transaction_id: #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      output_index: 0,
    }
  let r1 =
    OutputReference {
      transaction_id: #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      output_index: 1,
    }
  let id0 = derive_unique_id(r0)
  let id1 = derive_unique_id(r1)
  bytearray.length(id0) == 28 && bytearray.length(id1) == 28 && id0 != id1
}

// ---------------------- PROPERTY-BASED FUZZ TESTS ----------------------------

test prop_decay_bounded_and_monotone(
  (min_p, spread, decay, dt1, dt_extra) via fuzz.tuple5(
    fuzz.int_between(1, 10_000_000_000),
    fuzz.int_between(0, 10_000_000_000),
    fuzz.int_between(0, 10_000_000),
    fuzz.int_between(0, 500_000),
    fuzz.int_between(0, 500_000),
  ),
) {
  let start_p = min_p + spread
  let t0 = 1_000_000
  let p1 = sda_decayed_price(start_p, min_p, decay, t0, t0 + dt1)
  let p2 = sda_decayed_price(start_p, min_p, decay, t0, t0 + dt1 + dt_extra)
  min_p <= p2 && p2 <= p1 && p1 <= start_p
}

test prop_quote_ceil_exact_ceiling_bounds(
  (qty, unit_price) via fuzz.tuple(
    fuzz.int_between(1, 1_000_000),
    fuzz.int_between(1, 10_000_000_000),
  ),
) {
  let q = quote_amount_ceil(qty, unit_price)
  q >= 1 && q * price_scale >= qty * unit_price && ( q - 1 ) * price_scale < qty * unit_price
}

test prop_fee_ceil_bounded_and_conservative(
  (gross, fee_bps) via fuzz.tuple(
    fuzz.int_between(1, 100_000_000_000),
    fuzz.int_between(0, max_primary_fee_bps),
  ),
) {
  let f = fee_ceil(gross, fee_bps)
  if fee_bps == 0 {
    f == 0
  } else {
    f >= 1 && f <= gross && f * bps_denom >= gross * fee_bps && ( f - 1 ) * bps_denom < gross * fee_bps
  }
}

test prop_anti_splitting_universal(
  (p0, bump, q1, q2) via fuzz.tuple4(
    fuzz.int_between(1_000_000, 10_000_000_000),
    fuzz.int_between(0, 5_000_000),
    fuzz.int_between(1, 500),
    fuzz.int_between(1, 500),
  ),
) {
  let max_p = p0 + bump * ( q1 + q2 ) + 1_000_000
  let single = quote_amount_ceil(q1 + q2, p0)
  let leg1 = quote_amount_ceil(q1, p0)
  let p1 = sda_bumped_price(p0, max_p, bump, q1)
  let leg2 = quote_amount_ceil(q2, p1)
  leg1 + leg2 >= single
}
