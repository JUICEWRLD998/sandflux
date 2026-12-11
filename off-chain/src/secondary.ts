/**
 * Trustless Secondary Liquid Vesting OTC orderbook (`receipt_swap`):
 *   - `listReceipt`
 *   - `buyReceipt` (0.5% protocol secondary fee, OutputReference-tagged payouts)
 *   - `cancelListing`
 *   - `fetchListings`
 */

import {
  type Asset,
  type BuiltTx,
  guard,
  type IFetcher,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  spend,
  toMeshUtxo,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import { outputRefToData } from "@contracts-library/meshjs";

import {
  buyReceiptRedeemer,
  cancelListingRedeemer,
  decodeListingDatum,
  listingDatumToData,
} from "./codec.js";
import { feeCeil } from "./pricing.js";
import { fetchProtocolSettings, paymentKeyHashOf } from "./protocol.js";
import {
  receiptAuthScript,
  receiptSwapScript,
  scriptAddressOf,
  scriptHashOf,
} from "./scripts.js";
import {
  type AssetClass,
  assetClassToUnit,
  type ListingDatum,
  type SandfluxContext,
  type SettingsRef,
} from "./types.js";

function payoutAssets(unit: string, qty: bigint, minAda = 1_800_000n): Asset[] {
  if (unit === "lovelace") {
    return [{ unit: "lovelace", quantity: (qty < minAda ? minAda : qty).toString() }];
  }
  return [
    { unit: "lovelace", quantity: minAda.toString() },
    { unit, quantity: qty.toString() },
  ];
}

export function getReceiptSwapInfo(
  settingsRef: SettingsRef,
  networkId: 0 | 1 = 0,
): { script: PlutusScript; hash: string; address: string } {
  const receiptAuthHash = scriptHashOf(receiptAuthScript());
  const script = receiptSwapScript({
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

/** Lock a Receipt NFT at `receipt_swap` at a fixed ask price. */
export async function listReceipt(
  ctx: SandfluxContext,
  params: {
    settingsRef: SettingsRef;
    bondId: string;
    askAsset: AssetClass;
    askAmount: bigint;
  },
): Promise<{ built: BuiltTx; datum: ListingDatum; swapAddress: string }> {
  const receiptAuthHash = scriptHashOf(receiptAuthScript());
  const nftUnit = receiptAuthHash + params.bondId;
  const swapInfo = getReceiptSwapInfo(params.settingsRef, ctx.networkId);

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const nftUtxo = utxos.find((u) =>
    toMeshUtxo(u).output.amount.some(
      (a) => a.unit === nftUnit && BigInt(a.quantity) >= 1n,
    ),
  );
  if (!nftUtxo) throw new Error(`Wallet does not hold Receipt NFT ${nftUnit}`);

  const sellerKeyHash = paymentKeyHashOf(changeAddress);
  const datum: ListingDatum = {
    seller: { kind: "key", hash: sellerKeyHash },
    sellerAddress: changeAddress,
    bondId: params.bondId,
    askAsset: params.askAsset,
    askAmount: params.askAmount,
  };

  const parts: PartEntry[] = [
    spend.pubKey({ utxo: toMeshUtxo(nftUtxo) }),
    output({
      address: swapInfo.address,
      value: [
        { unit: "lovelace", quantity: "2200000" },
        { unit: nftUnit, quantity: "1" },
      ],
      datum: { type: "inline", data: listingDatumToData(datum) },
    }),
  ];

  const built = await builder.build(parts, { payer: ctx.wallet });
  return { built, datum, swapAddress: swapInfo.address };
}

/** Atomically buy a listed Receipt NFT, paying seller net + secondary protocol fee. */
export async function buyReceipt(
  ctx: SandfluxContext,
  params: {
    settingsRef: SettingsRef;
    listingUtxo: UTxO;
  },
): Promise<{ built: BuiltTx; bondId: string; fee: bigint; sellerNet: bigint }> {
  if (!params.listingUtxo.output.plutusData) {
    throw new Error("Listing UTxO missing inline datum");
  }
  const datum = decodeListingDatum(
    params.listingUtxo.output.plutusData,
    ctx.networkId,
  );
  const receiptAuthHash = scriptHashOf(receiptAuthScript());
  const swapInfo = getReceiptSwapInfo(params.settingsRef, ctx.networkId);
  const { utxo: settingsUtxo, current: settings } = await fetchProtocolSettings(
    ctx.provider,
    params.settingsRef,
    ctx.networkId,
  );

  const fee = feeCeil(datum.askAmount, settings.secondaryFeeBps);
  const sellerNet = datum.askAmount - fee;
  const askUnit = assetClassToUnit(datum.askAsset);
  const tag = outputRefToData(params.listingUtxo.input);

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { changeAddress } = await builder.readPayer(ctx.wallet);

  const parts: PartEntry[] = [
    referenceInput({ utxo: settingsUtxo }),
    spend.plutus({
      utxo: params.listingUtxo,
      script: swapInfo.script,
      redeemer: {
        data: (tx) =>
          buyReceiptRedeemer(
            tx.output("seller"),
            fee > 0n ? tx.output("fee") : null,
          ),
      },
    }),
    output({
      label: "seller",
      address: datum.sellerAddress,
      value: payoutAssets(askUnit, sellerNet),
      datum: { type: "inline", data: tag },
    }),
    fee > 0n &&
      output({
        label: "fee",
        address: settings.feeTreasury,
        value: payoutAssets(askUnit, fee),
        datum: { type: "inline", data: tag },
      }),
    output({
      address: changeAddress,
      value: [
        { unit: "lovelace", quantity: "1800000" },
        { unit: receiptAuthHash + datum.bondId, quantity: "1" },
      ],
    }),
  ];

  const built = await builder.build(parts, { payer: ctx.wallet });
  return { built, bondId: datum.bondId, fee, sellerNet };
}

/** Seller cancels a listing and reclaims their Receipt NFT (works even if paused). */
export async function cancelListing(
  ctx: SandfluxContext,
  settingsRef: SettingsRef,
  listingUtxo: UTxO,
): Promise<BuiltTx> {
  if (!listingUtxo.output.plutusData) {
    throw new Error("Listing UTxO missing inline datum");
  }
  const datum = decodeListingDatum(listingUtxo.output.plutusData, ctx.networkId);
  if (datum.seller.kind !== "key") {
    throw new Error("Only key-credential seller cancel is wired in this helper");
  }

  const swapInfo = getReceiptSwapInfo(settingsRef, ctx.networkId);
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const parts: PartEntry[] = [
    guard.pubKey({ keyHash: datum.seller.hash }),
    spend.plutus({
      utxo: listingUtxo,
      script: swapInfo.script,
      redeemer: { data: cancelListingRedeemer() },
    }),
  ];
  return builder.build(parts, { payer: ctx.wallet });
}

export async function fetchListings(
  fetcher: IFetcher,
  swapAddress: string,
  networkId: 0 | 1 = 0,
): Promise<Array<{ utxo: UTxO; datum: ListingDatum }>> {
  const utxos = await fetcher.fetchAddressUTxOs(swapAddress);
  const results: Array<{ utxo: UTxO; datum: ListingDatum }> = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    try {
      results.push({
        utxo,
        datum: decodeListingDatum(utxo.output.plutusData, networkId),
      });
    } catch {
      // Ignore non-ListingDatum UTxOs
    }
  }
  return results;
}
