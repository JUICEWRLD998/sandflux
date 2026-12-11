/**
 * Exact BigInt mirror of `on-chain/lib/sandflux/pricing.ak` and
 * `derive_unique_id` from `on-chain/lib/sandflux/types.ak`.
 */

import { blake2b } from "@noble/hashes/blake2b";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import type { BondQuote, MarketDatum } from "./types.js";

export const PRICE_SCALE = 1_000_000n;
export const BPS_DENOM = 10_000n;
export const MAX_PRIMARY_FEE_BPS = 1_000;
export const MAX_SECONDARY_FEE_BPS = 500;

/**
 * Deterministic 28-byte unique identifier matching Aiken's `derive_unique_id`:
 *   `blake2b_224(tx_id_32_bytes || big_endian_uint16(output_index))`
 */
export function deriveUniqueId(txHash: string, outputIndex: number): string {
  if (!Number.isInteger(outputIndex) || outputIndex < 0 || outputIndex >= 65_536) {
    throw new Error(`outputIndex must be an integer in [0, 65535], got ${outputIndex}`);
  }
  const txBytes = hexToBytes(txHash);
  if (txBytes.length !== 32) {
    throw new Error(`txHash must be 32 bytes (64 hex chars), got ${txBytes.length} bytes`);
  }
  const payload = new Uint8Array(34);
  payload.set(txBytes, 0);
  payload[32] = (outputIndex >> 8) & 0xff;
  payload[33] = outputIndex & 0xff;
  return bytesToHex(blake2b(payload, { dkLen: 28 }));
}

export function sdaDecayedPrice(
  lastPrice: bigint,
  minPrice: bigint,
  decayPerSec: bigint,
  lastFillTime: number,
  validFrom: number,
): bigint {
  const elapsedMs = BigInt(Math.max(0, Math.floor(validFrom - lastFillTime)));
  const elapsedSec = elapsedMs / 1_000n;
  const decayed = lastPrice - decayPerSec * elapsedSec;
  return decayed > minPrice ? decayed : minPrice;
}

export function quoteAmountCeil(payoutQty: bigint, unitPrice: bigint): bigint {
  if (payoutQty <= 0n || unitPrice <= 0n) {
    throw new Error("payoutQty and unitPrice must be positive");
  }
  return (payoutQty * unitPrice + PRICE_SCALE - 1n) / PRICE_SCALE;
}

export function feeCeil(grossAmount: bigint, feeBps: number): bigint {
  const bps = BigInt(feeBps);
  if (grossAmount < 0n || bps < 0n || bps > BPS_DENOM) {
    throw new Error(`Invalid fee inputs: gross=${grossAmount}, bps=${feeBps}`);
  }
  if (bps === 0n || grossAmount === 0n) return 0n;
  return (grossAmount * bps + BPS_DENOM - 1n) / BPS_DENOM;
}

export function sdaBumpedPrice(
  decayedPrice: bigint,
  maxPrice: bigint,
  bumpPerUnit: bigint,
  payoutQty: bigint,
): bigint {
  if (payoutQty <= 0n || bumpPerUnit < 0n) {
    throw new Error("Invalid bump inputs");
  }
  const bumped = decayedPrice + bumpPerUnit * payoutQty;
  return bumped < maxPrice ? bumped : maxPrice;
}

/**
 * Full deterministic quote for a `BuyBond` fill using exact slot-aligned
 * `[validFrom, validUntil]` bounds.
 */
export function quoteBondFill(
  datum: MarketDatum,
  payoutQty: bigint,
  feeBps: number,
  validFrom: number,
  validUntil: number,
): BondQuote {
  const decayedPrice = sdaDecayedPrice(
    datum.lastPrice,
    datum.minPrice,
    datum.decayPerSec,
    datum.lastFillTime,
    validFrom,
  );
  const requiredQuote = quoteAmountCeil(payoutQty, decayedPrice);
  const protocolFee = feeCeil(requiredQuote, feeBps);
  const issuerNet = requiredQuote - protocolFee;
  const nextPrice = sdaBumpedPrice(
    decayedPrice,
    datum.maxPrice,
    datum.bumpPerUnit,
    payoutQty,
  );
  const vestingStart = validUntil;
  const vestingEnd = validUntil + datum.vestingDurationMs;
  const recoveryTime = vestingEnd + datum.recoveryGraceMs;

  return {
    decayedPrice,
    requiredQuote,
    protocolFee,
    issuerNet,
    nextPrice,
    vestingStart,
    vestingEnd,
    recoveryTime,
  };
}
