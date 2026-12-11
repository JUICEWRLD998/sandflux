/**
 * Exact BigInt mirror of `on-chain/lib/sandflux/pricing.ak` for real-time
 * browser SDA curve rendering, quotes, and vesting progress calculations.
 */

export const PRICE_SCALE = 1_000_000n;
export const BPS_DENOM = 10_000n;

export function sdaDecayedPrice(
  lastPrice: bigint,
  minPrice: bigint,
  decayPerSec: bigint,
  lastFillTimeMs: number,
  nowMs: number,
): bigint {
  const elapsedMs = BigInt(Math.max(0, Math.floor(nowMs - lastFillTimeMs)));
  const elapsedSec = elapsedMs / 1_000n;
  const decayed = lastPrice - decayPerSec * elapsedSec;
  return decayed > minPrice ? decayed : minPrice;
}

export function quoteAmountCeil(payoutQty: bigint, unitPrice: bigint): bigint {
  if (payoutQty <= 0n || unitPrice <= 0n) return 0n;
  return (payoutQty * unitPrice + PRICE_SCALE - 1n) / PRICE_SCALE;
}

export function feeCeil(grossAmount: bigint, feeBps: number): bigint {
  const bps = BigInt(feeBps);
  if (grossAmount <= 0n || bps <= 0n) return 0n;
  return (grossAmount * bps + BPS_DENOM - 1n) / BPS_DENOM;
}

export function sdaBumpedPrice(
  decayedPrice: bigint,
  maxPrice: bigint,
  bumpPerUnit: bigint,
  payoutQty: bigint,
): bigint {
  if (payoutQty <= 0n) return decayedPrice;
  const bumped = decayedPrice + bumpPerUnit * payoutQty;
  return bumped < maxPrice ? bumped : maxPrice;
}

export function vestedQuantity(
  total: bigint,
  startMs: number,
  endMs: number,
  nowMs: number,
): bigint {
  if (nowMs <= startMs) return 0n;
  if (nowMs >= endMs) return total;
  return (total * BigInt(Math.floor(nowMs - startMs))) / BigInt(endMs - startMs);
}

/** Format lovelace as ADA with fixed decimals. */
export function formatAda(lovelace: bigint, decimals = 2): string {
  const whole = lovelace / 1_000_000n;
  const frac = lovelace % 1_000_000n;
  const fracStr = frac.toString().padStart(6, "0").slice(0, decimals);
  return `${whole.toLocaleString("en-US")}.${fracStr}`;
}

/** Format scaled unit price (lovelace * 1e6 per token) as ADA per token. */
export function formatUnitPriceAda(scaledPrice: bigint, decimals = 4): string {
  const adaFloat = Number(scaledPrice) / 1e12;
  return adaFloat.toFixed(decimals);
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return "0s";
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function truncateHash(hash: string, head = 8, tail = 6): string {
  if (hash.length <= head + tail + 3) return hash;
  return `${hash.slice(0, head)}...${hash.slice(-tail)}`;
}
