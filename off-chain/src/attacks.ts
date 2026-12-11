/**
 * Live adversarial transaction builders for E2E security verification AND the
 * interactive `/security` sandbox. Each builder intentionally violates an
 * on-chain invariant (S2, S3, S5) and MUST fail Plutus script evaluation.
 */

import {
  mConStr0,
  mint,
  output,
  type PartEntry,
  referenceInput,
  spend,
  toMeshUtxo,
  TxBuilder,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  claimParts,
  outputRefToData,
  slotStart,
  vestingDatumToData,
  type VestingDatum,
} from "@contracts-library/meshjs";

import {
  bondVestingAddress,
  buyBondRedeemer,
  decodeMarketDatum,
  marketDatumToData,
  mintReceiptRedeemer,
} from "./codec.js";
import { deriveUniqueId, quoteBondFill } from "./pricing.js";
import { chainTime, fetchProtocolSettings, paymentKeyHashOf } from "./protocol.js";
import { bondMarketScript, receiptAuthScript, scriptHashOf } from "./scripts.js";
import { assetClassToUnit, type SandfluxContext, type SettingsRef } from "./types.js";

/**
 * Attack S3: Attempt `BuyBond` while underpaying the issuer by 50% (must reject on-chain!).
 */
export async function buildUnderpaidBondAttack(
  ctx: SandfluxContext,
  settingsRef: SettingsRef,
  marketUtxo: UTxO,
  payoutQty: bigint,
): Promise<void> {
  if (!marketUtxo.output.plutusData) throw new Error("Missing market datum");
  const datum = decodeMarketDatum(marketUtxo.output.plutusData, ctx.networkId);
  const receiptAuth = receiptAuthScript();
  const receiptAuthHash = scriptHashOf(receiptAuth);
  const marketScript = bondMarketScript({
    settingsPolicy: settingsRef.policyId,
    settingsTokenName: settingsRef.tokenName,
    receiptAuthHash,
  });
  const marketPolicy = scriptHashOf(marketScript);

  const { utxo: settingsUtxo, current: settings } = await fetchProtocolSettings(
    ctx.provider,
    settingsRef,
    ctx.networkId,
  );
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs in attacker wallet");

  const seedRef = { txHash: seed.txHash, outputIndex: seed.outputIndex };
  const bondId = deriveUniqueId(seedRef.txHash, seedRef.outputIndex);
  const alignedFrom = Math.max(
    slotStart(builder, await chainTime(ctx.provider)),
    slotStart(builder, datum.lastFillTime),
  );
  const alignedUntil = slotStart(builder, alignedFrom + 60_000);
  const quote = quoteBondFill(
    datum,
    payoutQty,
    settings.feeBps,
    alignedFrom,
    alignedUntil,
  );

  // Maliciously cut payment in half!
  const stolenIssuerNet = quote.issuerNet / 2n;
  const payoutUnit = assetClassToUnit(datum.payoutAsset);

  const parts: PartEntry[] = [
    referenceInput({ utxo: settingsUtxo }),
    spend.pubKey({ utxo: toMeshUtxo(seed) }),
    spend.plutus({
      utxo: marketUtxo,
      script: marketScript,
      redeemer: {
        data: (tx) =>
          buyBondRedeemer({
            payoutQty,
            seedRef,
            marketOutIx: tx.output("market"),
            vestingOutIx: tx.output("vesting"),
            feeOutIx: tx.output("fee"),
            treasuryOutIx: tx.output("treasury"),
          }),
      },
    }),
    output({
      label: "market",
      address: marketUtxo.output.address,
      value: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: marketPolicy + datum.marketId, quantity: "1" },
        {
          unit: payoutUnit,
          quantity: (datum.remainingCapacity - payoutQty).toString(),
        },
      ],
      datum: {
        type: "inline",
        data: marketDatumToData({
          ...datum,
          remainingCapacity: datum.remainingCapacity - payoutQty,
          lastPrice: quote.nextPrice,
          lastFillTime: alignedFrom,
        }),
      },
    }),
    output({
      label: "treasury",
      address: changeAddress,
      value: [{ unit: "lovelace", quantity: stolenIssuerNet.toString() }],
      datum: { type: "inline", data: outputRefToData(marketUtxo.input) },
    }),
    output({
      label: "fee",
      address: settings.feeTreasury,
      value: [{ unit: "lovelace", quantity: Math.max(1_200_000, Number(quote.protocolFee)).toString() }],
      datum: { type: "inline", data: outputRefToData(marketUtxo.input) },
    }),
    mint.plutus({
      script: receiptAuth,
      redeemer: { data: mintReceiptRedeemer(seedRef) },
      assets: { [bondId]: 1n },
    }),
    output({
      label: "vesting",
      address: bondVestingAddress(bondId, ctx.networkId),
      value: [
        { unit: "lovelace", quantity: "1500000" },
        { unit: payoutUnit, quantity: payoutQty.toString() },
      ],
      datum: {
        type: "inline",
        data: vestingDatumToData({
          beneficiary: { kind: "script", hash: receiptAuthHash },
          locker: datum.issuer,
          vesting: [
            {
              policyId: datum.payoutAsset.policy,
              assetName: datum.payoutAsset.name,
              total: payoutQty,
            },
          ],
          startTime: quote.vestingStart,
          endTime: quote.vestingEnd,
          recoveryTime: quote.recoveryTime,
        }),
      },
    }),
    validity({ from: alignedFrom, until: alignedUntil }),
  ];

  await builder.build(parts, { payer: ctx.wallet });
}

/**
 * Attack S2: Attempt `BuyBond` with direct attacker beneficiary (bypassing Receipt NFT & vesting lock).
 */
export async function buildSpoofedVestingAttack(
  ctx: SandfluxContext,
  settingsRef: SettingsRef,
  marketUtxo: UTxO,
  payoutQty: bigint,
): Promise<void> {
  if (!marketUtxo.output.plutusData) throw new Error("Missing market datum");
  const datum = decodeMarketDatum(marketUtxo.output.plutusData, ctx.networkId);
  const receiptAuth = receiptAuthScript();
  const receiptAuthHash = scriptHashOf(receiptAuth);
  const marketScript = bondMarketScript({
    settingsPolicy: settingsRef.policyId,
    settingsTokenName: settingsRef.tokenName,
    receiptAuthHash,
  });
  const marketPolicy = scriptHashOf(marketScript);

  const { utxo: settingsUtxo, current: settings } = await fetchProtocolSettings(
    ctx.provider,
    settingsRef,
    ctx.networkId,
  );
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs in attacker wallet");

  const attackerPkh = paymentKeyHashOf(changeAddress);
  const seedRef = { txHash: seed.txHash, outputIndex: seed.outputIndex };
  const bondId = deriveUniqueId(seedRef.txHash, seedRef.outputIndex);
  const alignedFrom = Math.max(
    slotStart(builder, await chainTime(ctx.provider)),
    slotStart(builder, datum.lastFillTime),
  );
  const alignedUntil = slotStart(builder, alignedFrom + 60_000);
  const quote = quoteBondFill(
    datum,
    payoutQty,
    settings.feeBps,
    alignedFrom,
    alignedUntil,
  );
  const payoutUnit = assetClassToUnit(datum.payoutAsset);

  const parts: PartEntry[] = [
    referenceInput({ utxo: settingsUtxo }),
    spend.pubKey({ utxo: toMeshUtxo(seed) }),
    spend.plutus({
      utxo: marketUtxo,
      script: marketScript,
      redeemer: {
        data: (tx) =>
          buyBondRedeemer({
            payoutQty,
            seedRef,
            marketOutIx: tx.output("market"),
            vestingOutIx: tx.output("vesting"),
            feeOutIx: tx.output("fee"),
            treasuryOutIx: tx.output("treasury"),
          }),
      },
    }),
    output({
      label: "market",
      address: marketUtxo.output.address,
      value: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: marketPolicy + datum.marketId, quantity: "1" },
        {
          unit: payoutUnit,
          quantity: (datum.remainingCapacity - payoutQty).toString(),
        },
      ],
      datum: {
        type: "inline",
        data: marketDatumToData({
          ...datum,
          remainingCapacity: datum.remainingCapacity - payoutQty,
          lastPrice: quote.nextPrice,
          lastFillTime: alignedFrom,
        }),
      },
    }),
    output({
      label: "treasury",
      address: changeAddress,
      value: [{ unit: "lovelace", quantity: quote.issuerNet.toString() }],
      datum: { type: "inline", data: outputRefToData(marketUtxo.input) },
    }),
    output({
      label: "fee",
      address: settings.feeTreasury,
      value: [{ unit: "lovelace", quantity: Math.max(1_200_000, Number(quote.protocolFee)).toString() }],
      datum: { type: "inline", data: outputRefToData(marketUtxo.input) },
    }),
    mint.plutus({
      script: receiptAuth,
      redeemer: { data: mintReceiptRedeemer(seedRef) },
      assets: { [bondId]: 1n },
    }),
    output({
      label: "vesting",
      address: bondVestingAddress(bondId, ctx.networkId),
      value: [
        { unit: "lovelace", quantity: "1500000" },
        { unit: payoutUnit, quantity: payoutQty.toString() },
      ],
      datum: {
        type: "inline",
        data: vestingDatumToData({
          // Maliciously set instant-unlock backdated vesting + direct attacker key!
          beneficiary: { kind: "key", hash: attackerPkh },
          locker: datum.issuer,
          vesting: [
            {
              policyId: datum.payoutAsset.policy,
              assetName: datum.payoutAsset.name,
              total: payoutQty,
            },
          ],
          startTime: alignedFrom - 60_000,
          endTime: alignedFrom - 1_000,
          recoveryTime: quote.recoveryTime,
        }),
      },
    }),
    validity({ from: alignedFrom, until: alignedUntil }),
  ];

  await builder.build(parts, { payer: ctx.wallet });
}

/**
 * Attack S5: Attempt `ClaimBond` on victim's `linear_vesting` UTxO without holding its Receipt NFT!
 */
export async function buildCrossNftClaimAttack(
  ctx: SandfluxContext,
  victimVestingUtxo: UTxO,
  victimVestingDatum: VestingDatum,
  validFrom?: number,
): Promise<void> {
  const receiptAuth = receiptAuthScript();
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const alignedFrom = slotStart(
    builder,
    validFrom ?? (await chainTime(ctx.provider)),
  );

  // Invoke claimParts + receipt_auth withdraw-0 WITHOUT spending victim's Receipt NFT!
  const parts = claimParts({
    vestingUtxo: victimVestingUtxo,
    datum: victimVestingDatum,
    validFrom: alignedFrom,
    authorizer: {
      scriptCbor: receiptAuth.code,
      redeemer: mConStr0([]),
    },
  });

  await builder.build(parts, { payer: ctx.wallet });
}
