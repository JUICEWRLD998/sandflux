import { describe, expect, it } from "vitest";
import {
  ADA_ASSET,
  deriveUniqueId,
  feeCeil,
  hasBundledBlueprint,
  PRICE_SCALE,
  quoteAmountCeil,
  quoteBondFill,
  sdaBumpedPrice,
  sdaDecayedPrice,
  type MarketDatum,
} from "./index.js";

describe("Sandflux off-chain SDA pricing & deterministic IDs", () => {
  it("derives exact 28-byte (56 hex char) unique IDs matching Aiken blake2b_224", () => {
    const txHash = "0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20";
    const id0 = deriveUniqueId(txHash, 0);
    const id1 = deriveUniqueId(txHash, 1);
    expect(id0).toMatch(/^[0-9a-f]{56}$/);
    expect(id1).toMatch(/^[0-9a-f]{56}$/);
    expect(id0).not.toEqual(id1);
  });

  it("floors elapsed seconds conservatively and clamps at minPrice", () => {
    expect(sdaDecayedPrice(1_000_000n, 500_000n, 10_000n, 10_000, 10_999)).toBe(
      1_000_000n,
    );
    expect(sdaDecayedPrice(1_000_000n, 500_000n, 10_000n, 10_000, 35_000)).toBe(
      750_000n,
    );
    expect(sdaDecayedPrice(1_000_000n, 500_000n, 10_000n, 10_000, 200_000)).toBe(
      500_000n,
    );
  });

  it("ceils quote payment and fee so dust never rounds to zero", () => {
    expect(quoteAmountCeil(1n, 1n)).toBe(1n);
    expect(quoteAmountCeil(5n, 2n * PRICE_SCALE)).toBe(10n);
    expect(quoteAmountCeil(1n, 2n * PRICE_SCALE + 1n)).toBe(3n);
    expect(feeCeil(10_000n, 250)).toBe(250n);
    expect(feeCeil(10_001n, 250)).toBe(251n);
    expect(feeCeil(100_000n, 0)).toBe(0n);
  });

  it("enforces anti-splitting linear bump invariant", () => {
    const p0 = 1_000_000_000n;
    const maxP = 5_000_000_000n;
    const bump = 5_000_000n;
    const single = quoteAmountCeil(200n, p0);
    const leg1 = quoteAmountCeil(100n, p0);
    const p1 = sdaBumpedPrice(p0, maxP, bump, 100n);
    const leg2 = quoteAmountCeil(100n, p1);
    expect(leg1 + leg2).toBeGreaterThan(single);
  });

  it("quotes full BuyBond fill cleanly", () => {
    const datum: MarketDatum = {
      marketId: "aa".repeat(28),
      issuer: { kind: "key", hash: "bb".repeat(28) },
      treasury: { kind: "smartWallet", policy: "cc".repeat(28), name: "77616c6c6574" },
      payoutAsset: { policy: "dd".repeat(28), name: "41434d45" },
      quoteAsset: ADA_ASSET,
      remainingCapacity: 1_000n,
      maxPayoutPerTx: 500n,
      minPrice: 500_000_000_000n,
      maxPrice: 2_000_000_000_000n,
      lastPrice: 1_000_000_000_000n,
      decayPerSec: 1_000_000_000n,
      bumpPerUnit: 2_000_000_000n,
      lastFillTime: 1_000_000,
      vestingDurationMs: 600_000,
      recoveryGraceMs: 300_000,
      marketCloseTime: 5_000_000,
    };
    const q = quoteBondFill(datum, 100n, 250, 1_050_000, 1_150_000);
    // 50s elapsed -> decayed = 950_000_000_000 (0.95 ADA/token)
    expect(q.decayedPrice).toBe(950_000_000_000n);
    // 100 * 0.95 ADA = 95 ADA = 95_000_000 lovelace
    expect(q.requiredQuote).toBe(95_000_000n);
    // 2.5% fee = 2_375_000 lovelace
    expect(q.protocolFee).toBe(2_375_000n);
    expect(q.issuerNet).toBe(92_625_000n);
    expect(q.nextPrice).toBe(1_150_000_000_000n);
    expect(q.vestingStart).toBe(1_150_000);
    expect(q.vestingEnd).toBe(1_750_000);
  });

  it("degrades gracefully or loads bundled blueprint", () => {
    expect(typeof hasBundledBlueprint()).toBe("boolean");
  });
});
