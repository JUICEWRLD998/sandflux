/**
 * Primary POL Bond Market transaction builders:
 *   - `createBondMarket`
 *   - `buyBond` (headline 4-contract atomic composition!)
 *   - `closeBondMarket`
 *   - `fetchBondMarkets`
 */

import {
  type Asset,
  type BuiltTx,
  guard,
  type IFetcher,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  spend,
  toMeshUtxo,
  TxBuilder,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  outputRefToData,
  slotStart,
  vestingDatumToData,
  walletDepositParts,
} from "@contracts-library/meshjs";

import {
  bondVestingAddress,
  burnMarketRedeemer,
  buyBondRedeemer,
  closeMarketRedeemer,
  createMarketRedeemer,
  decodeMarketDatum,
  marketDatumToData,
  mintReceiptRedeemer,
  proceedsStateToData,
} from "./codec.js";
import { deriveUniqueId, quoteBondFill } from "./pricing.js";
import {
  chainTime,
  fetchProtocolSettings,
  fetchSmartWallet,
  issuerSmartWalletScripts,
  paymentKeyHashOf,
} from "./protocol.js";
import {
  bondMarketScript,
  receiptAuthScript,
  scriptAddressOf,
  scriptHashOf,
} from "./scripts.js";
import {
  type AssetClass,
  assetClassToUnit,
  type BondQuote,
  type MarketDatum,
  type SandfluxContext,
  type SettingsRef,
  type SmartWalletDeployment,
  type TreasuryTarget,
} from "./types.js";

const DEFAULT_MIN_UTXO = 2_500_000n;

function buildAssetList(
  entries: Array<{ unit: string; quantity: bigint }>,
  minLovelace = DEFAULT_MIN_UTXO,
): Asset[] {
  const map = new Map<string, bigint>();
  for (const e of entries) {
    if (e.quantity <= 0n) continue;
    map.set(e.unit, (map.get(e.unit) ?? 0n) + e.quantity);
  }
  const lovelace = map.get("lovelace") ?? 0n;
  if (lovelace < minLovelace) map.set("lovelace", minLovelace);
  const res: Asset[] = [];
  for (const [unit, qty] of map) {
    res.push({ unit, quantity: qty.toString() });
  }
  return res;
}

export type CreateMarketInput = {
  settingsRef: SettingsRef;
  treasury: TreasuryTarget;
  payoutAsset: AssetClass;
  quoteAsset: AssetClass;
  capacity: bigint;
  maxPayoutPerTx: bigint;
  minPrice: bigint;
  maxPrice: bigint;
  initialPrice: bigint;
  decayPerSec: bigint;
  bumpPerUnit: bigint;
  vestingDurationMs: number;
  recoveryGraceMs: number;
  marketDurationMs: number;
  validFrom?: number;
};

/**
 * Create a new POL bond market: spends a one-shot seed UTxO, mints the unique
 * market NFT, and locks 100% of `capacity` upfront on-chain.
 */
export async function createBondMarket(
  ctx: SandfluxContext,
  input: CreateMarketInput,
): Promise<{ built: BuiltTx; marketId: string; datum: MarketDatum }> {
  const receiptAuth = receiptAuthScript();
  const receiptAuthHash = scriptHashOf(receiptAuth);
  const marketScript = bondMarketScript({
    settingsPolicy: input.settingsRef.policyId,
    settingsTokenName: input.settingsRef.tokenName,
    receiptAuthHash,
  });
  const marketPolicy = scriptHashOf(marketScript);
  const marketAddress = scriptAddressOf(marketScript, ctx.networkId);

  const { utxo: settingsUtxo } = await fetchProtocolSettings(
    ctx.provider,
    input.settingsRef,
    ctx.networkId,
  );

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs available to create bond market");

  const issuerKeyHash = paymentKeyHashOf(changeAddress);
  const rawNow = input.validFrom ?? (await chainTime(ctx.provider));
  const alignedFrom = slotStart(builder, rawNow);
  const alignedUntil = slotStart(builder, alignedFrom + 120_000);

  const seedRef = { txHash: seed.txHash, outputIndex: seed.outputIndex };
  const marketId = deriveUniqueId(seedRef.txHash, seedRef.outputIndex);

  const datum: MarketDatum = {
    marketId,
    issuer: { kind: "key", hash: issuerKeyHash },
    treasury: input.treasury,
    payoutAsset: input.payoutAsset,
    quoteAsset: input.quoteAsset,
    remainingCapacity: input.capacity,
    maxPayoutPerTx: input.maxPayoutPerTx,
    minPrice: input.minPrice,
    maxPrice: input.maxPrice,
    lastPrice: input.initialPrice,
    decayPerSec: input.decayPerSec,
    bumpPerUnit: input.bumpPerUnit,
    lastFillTime: alignedFrom,
    vestingDurationMs: input.vestingDurationMs,
    recoveryGraceMs: input.recoveryGraceMs,
    marketCloseTime: alignedUntil + input.marketDurationMs,
  };

  const marketValue = buildAssetList([
    { unit: "lovelace", quantity: DEFAULT_MIN_UTXO },
    { unit: marketPolicy + marketId, quantity: 1n },
    { unit: assetClassToUnit(input.payoutAsset), quantity: input.capacity },
  ]);

  const parts: PartEntry[] = [
    referenceInput({ utxo: settingsUtxo }),
    guard.pubKey({ keyHash: issuerKeyHash }),
    spend.pubKey({ utxo: toMeshUtxo(seed) }),
    mint.plutus({
      script: marketScript,
      redeemer: {
        data: (tx) => createMarketRedeemer(seedRef, tx.output("market")),
      },
      assets: { [marketId]: 1n },
    }),
    output({
      label: "market",
      address: marketAddress,
      value: marketValue,
      datum: { type: "inline", data: marketDatumToData(datum) },
    }),
    validity({ from: alignedFrom, until: alignedUntil }),
  ];

  const built = await builder.build(parts, { payer: ctx.wallet });
  return { built, marketId, datum };
}

export type BuyBondInput = {
  settingsRef: SettingsRef;
  marketUtxo: UTxO;
  payoutQty: bigint;
  /** Required when `datum.treasury.kind === "smartWallet"`. */
  issuerWalletDeployment?: SmartWalletDeployment;
  /** Optional CIP-33 reference script UTxO holding `bond_market` (saves ~6.2 KB per tx). */
  marketScriptRefUtxo?: UTxO;
  /** Optional CIP-33 reference script UTxO holding `receipt_auth` (saves ~2.4 KB per tx). */
  receiptAuthRefUtxo?: UTxO;
  /** Optional explicit validity window length (default 90_000 ms). */
  windowMs?: number;
  validFrom?: number;
};

/**
 * Headline Atomic 4-Contract Transaction (`BuyBond`):
 *   1. Reads `ContractsLibrary/settings` via reference input (0 ExUnits)
 *   2. Spends `bond_market` UTxO (SDA decay + bump + capacity update or sellout burn)
 *   3. Deposits issuer net quote into `ContractsLibrary/smart_wallet` (invoking
 *      `bond_proceeds_depositor` withdraw-0 hook) OR tagged `AddressTarget`
 *   4. Pays protocol fee to `settings.feeTreasury`
 *   5. Mints one-shot Receipt NFT via `receipt_auth`
 *   6. Locks discounted payout tokens in unmodified `ContractsLibrary/linear_vesting`
 */
export async function buyBond(
  ctx: SandfluxContext,
  input: BuyBondInput,
): Promise<{
  built: BuiltTx;
  bondId: string;
  vestingAddress: string;
  quote: BondQuote;
}> {
  if (!input.marketUtxo.output.plutusData) {
    throw new Error("Market UTxO missing inline datum");
  }
  const datum = decodeMarketDatum(input.marketUtxo.output.plutusData, ctx.networkId);

  const receiptAuth = receiptAuthScript();
  const receiptAuthHash = scriptHashOf(receiptAuth);
  const marketScript = bondMarketScript({
    settingsPolicy: input.settingsRef.policyId,
    settingsTokenName: input.settingsRef.tokenName,
    receiptAuthHash,
  });
  const marketPolicy = scriptHashOf(marketScript);

  const { utxo: settingsUtxo, current: settings } = await fetchProtocolSettings(
    ctx.provider,
    input.settingsRef,
    ctx.networkId,
  );

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No buyer UTxOs available to buy bond");

  const seedRef = { txHash: seed.txHash, outputIndex: seed.outputIndex };
  const bondId = deriveUniqueId(seedRef.txHash, seedRef.outputIndex);

  const rawNow = input.validFrom ?? (await chainTime(ctx.provider));
  const alignedFrom = Math.max(
    slotStart(builder, rawNow),
    slotStart(builder, datum.lastFillTime),
  );
  const windowMs = Math.min(
    input.windowMs ?? 90_000,
    settings.maxTxWindowMs - 10_000,
  );
  const alignedUntil = slotStart(builder, alignedFrom + Math.max(10_000, windowMs));

  const quote = quoteBondFill(
    datum,
    input.payoutQty,
    settings.feeBps,
    alignedFrom,
    alignedUntil,
  );

  const quoteUnit = assetClassToUnit(datum.quoteAsset);
  const payoutUnit = assetClassToUnit(datum.payoutAsset);
  const marketRef = input.marketUtxo.input;
  const newRemaining = datum.remainingCapacity - input.payoutQty;
  const isSellout = newRemaining === 0n;

  const parts: PartEntry[] = [
    referenceInput({ utxo: settingsUtxo }),
    spend.pubKey({ utxo: toMeshUtxo(seed) }),
  ];

  // 1. Treasury target: SmartWallet Deposit OR tagged AddressTarget
  let treasuryLabel = "treasury";
  if (datum.treasury.kind === "smartWallet") {
    if (!input.issuerWalletDeployment) {
      throw new Error("issuerWalletDeployment required for SmartWalletTarget market");
    }
    treasuryLabel = "wallet"; // matches `walletDepositParts`'s output label!
    const swScripts = issuerSmartWalletScripts(
      input.issuerWalletDeployment,
      marketPolicy,
      ctx.networkId,
    );
    const {
      utxo: swUtxo,
      datum: swDatum,
      proceeds,
    } = await fetchSmartWallet(
      ctx.provider,
      swScripts.walletAddress,
      swScripts.walletPolicyId,
      input.issuerWalletDeployment.walletTokenName,
      swScripts.depositorHash,
    );
    const prevProceeds = proceeds ?? { totalRaised: 0n, fillCount: 0n };
    const nextWalletDatum = {
      spenders: swDatum.spenders,
      depositors: swDatum.depositors.map((d) =>
        d.scriptHash === swScripts.depositorHash
          ? {
              scriptHash: d.scriptHash,
              data: proceedsStateToData({
                totalRaised: prevProceeds.totalRaised + quote.issuerNet,
                fillCount: prevProceeds.fillCount + 1n,
              }),
            }
          : d,
      ),
    };
    parts.push(
      walletDepositParts({
        script: swScripts.walletScript,
        walletUtxo: swUtxo,
        datum: nextWalletDatum,
        deposit: [{ unit: quoteUnit, quantity: quote.issuerNet.toString() }],
        depositorScripts: [swScripts.depositorScript],
      }),
    );
  } else {
    parts.push(
      output({
        label: "treasury",
        address: datum.treasury.address,
        value: buildAssetList([{ unit: quoteUnit, quantity: quote.issuerNet }]),
        datum: { type: "inline", data: outputRefToData(marketRef) },
      }),
    );
  }

  const marketScriptInput = input.marketScriptRefUtxo
    ? {
        reference: input.marketScriptRefUtxo,
        scriptHash: marketPolicy,
        version: "V3" as const,
      }
    : marketScript;

  const receiptAuthInput = input.receiptAuthRefUtxo
    ? {
        reference: input.receiptAuthRefUtxo,
        scriptHash: receiptAuthHash,
        version: "V3" as const,
      }
    : receiptAuth;

  // 2. Spend bond_market UTxO + continuing market OR sellout burn
  parts.push(
    spend.plutus({
      utxo: input.marketUtxo,
      script: marketScriptInput,
      redeemer: {
        data: (tx) =>
          buyBondRedeemer({
            payoutQty: input.payoutQty,
            seedRef,
            marketOutIx: isSellout ? null : tx.output("market"),
            vestingOutIx: tx.output("vesting"),
            feeOutIx: quote.protocolFee > 0n ? tx.output("fee") : null,
            treasuryOutIx: tx.output(treasuryLabel),
          }),
      },
    }),
  );

  if (!isSellout) {
    const prevLovelace = BigInt(
      input.marketUtxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ??
        DEFAULT_MIN_UTXO.toString(),
    );
    const nextDatum: MarketDatum = {
      ...datum,
      remainingCapacity: newRemaining,
      lastPrice: quote.nextPrice,
      lastFillTime: alignedFrom,
    };
    parts.push(
      output({
        label: "market",
        address: input.marketUtxo.output.address,
        value: buildAssetList(
          [
            { unit: "lovelace", quantity: prevLovelace },
            { unit: marketPolicy + datum.marketId, quantity: 1n },
            { unit: payoutUnit, quantity: newRemaining },
          ],
          prevLovelace,
        ),
        datum: { type: "inline", data: marketDatumToData(nextDatum) },
      }),
    );
  } else {
    parts.push(
      mint.plutus({
        script: marketScript,
        redeemer: { data: burnMarketRedeemer(datum.marketId) },
        assets: { [datum.marketId]: -1n },
      }),
    );
  }

  // 3. Protocol fee output (if > 0)
  if (quote.protocolFee > 0n) {
    parts.push(
      output({
        label: "fee",
        address: settings.feeTreasury,
        value: buildAssetList(
          [{ unit: quoteUnit, quantity: quote.protocolFee }],
          1_800_000n,
        ),
        datum: { type: "inline", data: outputRefToData(marketRef) },
      }),
    );
  }

  // 4. Mint one-shot Liquid Vesting Receipt NFT + send to buyer
  parts.push(
    mint.plutus({
      script: receiptAuthInput,
      redeemer: { data: mintReceiptRedeemer(seedRef) },
      assets: { [bondId]: 1n },
    }),
    output({
      address: changeAddress,
      value: buildAssetList(
        [{ unit: receiptAuthHash + bondId, quantity: 1n }],
        1_800_000n,
      ),
    }),
  );

  // 5. Lock discounted payout tokens in UNMODIFIED ContractsLibrary/linear_vesting
  const vestingAddress = bondVestingAddress(bondId, ctx.networkId);
  const vestingDatum = vestingDatumToData({
    beneficiary: { kind: "script", hash: receiptAuthHash },
    locker: datum.issuer,
    vesting: [
      {
        policyId: datum.payoutAsset.policy,
        assetName: datum.payoutAsset.name,
        total: input.payoutQty,
      },
    ],
    startTime: quote.vestingStart,
    endTime: quote.vestingEnd,
    recoveryTime: quote.recoveryTime,
  });

  parts.push(
    output({
      label: "vesting",
      address: vestingAddress,
      value: buildAssetList(
        [{ unit: payoutUnit, quantity: input.payoutQty }],
        2_200_000n,
      ),
      datum: { type: "inline", data: vestingDatum },
    }),
    validity({ from: alignedFrom, until: alignedUntil }),
  );

  const built = await builder.build(parts, { payer: ctx.wallet });
  return { built, bondId, vestingAddress, quote };
}

/** Issuer closes a bond market, burns the market NFT, and reclaims remaining payout tokens. */
export async function closeBondMarket(
  ctx: SandfluxContext,
  settingsRef: SettingsRef,
  marketUtxo: UTxO,
): Promise<BuiltTx> {
  if (!marketUtxo.output.plutusData) {
    throw new Error("Market UTxO missing inline datum");
  }
  const datum = decodeMarketDatum(marketUtxo.output.plutusData, ctx.networkId);
  if (datum.issuer.kind !== "key") {
    throw new Error("Only key-credential issuer close is wired in this helper");
  }

  const receiptAuthHash = scriptHashOf(receiptAuthScript());
  const marketScript = bondMarketScript({
    settingsPolicy: settingsRef.policyId,
    settingsTokenName: settingsRef.tokenName,
    receiptAuthHash,
  });

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const parts: PartEntry[] = [
    guard.pubKey({ keyHash: datum.issuer.hash }),
    spend.plutus({
      utxo: marketUtxo,
      script: marketScript,
      redeemer: { data: closeMarketRedeemer() },
    }),
    mint.plutus({
      script: marketScript,
      redeemer: { data: burnMarketRedeemer(datum.marketId) },
      assets: { [datum.marketId]: -1n },
    }),
  ];
  return builder.build(parts, { payer: ctx.wallet });
}

export async function fetchBondMarkets(
  fetcher: IFetcher,
  marketAddress: string,
  networkId: 0 | 1 = 0,
): Promise<Array<{ utxo: UTxO; datum: MarketDatum }>> {
  const utxos = await fetcher.fetchAddressUTxOs(marketAddress);
  const results: Array<{ utxo: UTxO; datum: MarketDatum }> = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    try {
      results.push({
        utxo,
        datum: decodeMarketDatum(utxo.output.plutusData, networkId),
      });
    } catch {
      // Ignore non-MarketDatum UTxOs at script address
    }
  }
  return results;
}

export function getBondMarketInfo(
  settingsRef: SettingsRef,
  networkId: 0 | 1 = 0,
): { script: PlutusScript; hash: string; address: string } {
  const receiptAuthHash = scriptHashOf(receiptAuthScript());
  const script = bondMarketScript({
    settingsPolicy: settingsRef.policyId,
    settingsTokenName: settingsRef.tokenName,
    receiptAuthHash,
  });
  return {
    script,
    hash: scriptHashOf(script),
    address: scriptAddressOf(script, networkId),
  };
}
