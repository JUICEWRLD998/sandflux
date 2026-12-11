/**
 * Liquid Vesting Receipt flows:
 *   - `claimBond`: claims vested tokens directly from UNMODIFIED
 *     `ContractsLibrary/linear_vesting` via `@contracts-library/meshjs`
 *     `claimParts` + `receipt_auth` withdraw-0!
 *   - `wrapVesting`: standalone wrapper turning any well-formed `linear_vesting`
 *     stream into a transferable Receipt NFT.
 *   - `burnReceipt`: burns an unneeded Receipt NFT.
 */

import {
  type Asset,
  type BuiltTx,
  type IFetcher,
  mConStr0,
  mint,
  output,
  type PartEntry,
  spend,
  toMeshUtxo,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import {
  claimParts,
  slotStart,
  sortVestingBundle,
  type VestedAsset,
  type VestingDatum,
  vestingDatumToData,
} from "@contracts-library/meshjs";

import {
  bondVestingAddress,
  burnReceiptRedeemer,
  decodeVestingDatum,
  mintReceiptRedeemer,
} from "./codec.js";
import { deriveUniqueId } from "./pricing.js";
import { chainTime } from "./protocol.js";
import { receiptAuthScript, scriptHashOf } from "./scripts.js";
import type { Credential, SandfluxContext } from "./types.js";

function assetUnit(policyId: string, assetName: string): string {
  return policyId === "" ? "lovelace" : policyId + assetName;
}

export async function fetchBondVestingUtxo(
  fetcher: IFetcher,
  bondId: string,
  networkId: 0 | 1 = 0,
): Promise<{ utxo: UTxO; datum: VestingDatum; address: string } | null> {
  const address = bondVestingAddress(bondId, networkId);
  const utxos = await fetcher.fetchAddressUTxOs(address);
  const utxo = utxos.find((u) => u.output.plutusData !== undefined);
  if (!utxo || !utxo.output.plutusData) return null;
  return {
    utxo,
    datum: decodeVestingDatum(utxo.output.plutusData),
    address,
  };
}

/**
 * Claim vested tokens from an unmodified `ContractsLibrary/linear_vesting` UTxO
 * by presenting the matching Receipt NFT `(receipt_auth_hash, bond_id)` and
 * invoking `receipt_auth` via withdraw-0.
 */
export async function claimBond(
  ctx: SandfluxContext,
  params: {
    bondId: string;
    vestingUtxo: UTxO;
    vestingDatum: VestingDatum;
    validFrom?: number;
    /** If true and fully vested (`validFrom >= endTime`), burns the Receipt NFT cleanly. */
    burnReceiptOnFullClaim?: boolean;
  },
): Promise<BuiltTx> {
  const receiptAuth = receiptAuthScript();
  const receiptAuthHash = scriptHashOf(receiptAuth);
  const nftUnit = receiptAuthHash + params.bondId;

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const nftUtxo = utxos.find((u) =>
    toMeshUtxo(u).output.amount.some(
      (a) => a.unit === nftUnit && BigInt(a.quantity) >= 1n,
    ),
  );
  if (!nftUtxo) {
    throw new Error(`Wallet does not hold Receipt NFT ${nftUnit}`);
  }

  const rawNow = params.validFrom ?? (await chainTime(ctx.provider));
  const alignedFrom = slotStart(builder, rawNow);
  const isFullClaim = alignedFrom >= params.vestingDatum.endTime;
  const shouldBurn = Boolean(params.burnReceiptOnFullClaim && isFullClaim);

  const parts: PartEntry[] = [
    // Unmodified ContractsLibrary linear_vesting claimParts!
    claimParts({
      vestingUtxo: params.vestingUtxo,
      datum: params.vestingDatum,
      validFrom: alignedFrom,
      minUtxoLovelace: 2_200_000n,
      authorizer: {
        scriptCbor: receiptAuth.code,
        redeemer: mConStr0([]),
      },
    }),
    // Spend the wallet UTxO holding the Receipt NFT so `receipt_auth.withdraw` sees it.
    spend.pubKey({ utxo: toMeshUtxo(nftUtxo) }),
  ];

  if (shouldBurn) {
    parts.push(
      mint.plutus({
        script: receiptAuth,
        redeemer: { data: burnReceiptRedeemer() },
        assets: { [params.bondId]: -1n },
      }),
    );
  } else {
    // Explicitly return the Receipt NFT to the claimant so partial claims stay liquid.
    parts.push(
      output({
        address: changeAddress,
        value: [
          { unit: "lovelace", quantity: "1800000" },
          { unit: nftUnit, quantity: "1" },
        ],
      }),
    );
  }

  return builder.build(parts, { payer: ctx.wallet });
}

/**
 * Standalone "Wrap Vesting" utility: lock any well-formed asset bundle in an
 * unmodified `ContractsLibrary/linear_vesting` UTxO and mint a Liquid Vesting
 * Receipt NFT to `recipientAddress` (defaults to caller's change address).
 */
export async function wrapVesting(
  ctx: SandfluxContext,
  params: {
    locker: Credential;
    vesting: VestedAsset[];
    startTime: number;
    endTime: number;
    recoveryTime: number;
    recipientAddress?: string;
    minUtxoLovelace?: bigint;
  },
): Promise<{ built: BuiltTx; bondId: string; vestingAddress: string }> {
  const receiptAuth = receiptAuthScript();
  const receiptAuthHash = scriptHashOf(receiptAuth);

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs available to wrap vesting");

  const seedRef = { txHash: seed.txHash, outputIndex: seed.outputIndex };
  const bondId = deriveUniqueId(seedRef.txHash, seedRef.outputIndex);
  const vestingAddress = bondVestingAddress(bondId, ctx.networkId);

  const sortedBundle = sortVestingBundle(params.vesting);
  const datum: VestingDatum = {
    beneficiary: { kind: "script", hash: receiptAuthHash },
    locker: params.locker,
    vesting: sortedBundle,
    startTime: params.startTime,
    endTime: params.endTime,
    recoveryTime: params.recoveryTime,
  };

  const minAda = params.minUtxoLovelace ?? 2_200_000n;
  const lockAssets: Asset[] = [];
  let hasAda = false;
  for (const a of sortedBundle) {
    const u = assetUnit(a.policyId, a.assetName);
    if (u === "lovelace") {
      hasAda = true;
      lockAssets.push({
        unit: "lovelace",
        quantity: (a.total < minAda ? minAda : a.total).toString(),
      });
    } else {
      lockAssets.push({ unit: u, quantity: a.total.toString() });
    }
  }
  if (!hasAda) {
    lockAssets.unshift({ unit: "lovelace", quantity: minAda.toString() });
  }

  const parts: PartEntry[] = [
    spend.pubKey({ utxo: toMeshUtxo(seed) }),
    mint.plutus({
      script: receiptAuth,
      redeemer: { data: mintReceiptRedeemer(seedRef) },
      assets: { [bondId]: 1n },
    }),
    output({
      address: vestingAddress,
      value: lockAssets,
      datum: { type: "inline", data: vestingDatumToData(datum) },
    }),
    output({
      address: params.recipientAddress ?? changeAddress,
      value: [
        { unit: "lovelace", quantity: "1500000" },
        { unit: receiptAuthHash + bondId, quantity: "1" },
      ],
    }),
  ];

  const built = await builder.build(parts, { payer: ctx.wallet });
  return { built, bondId, vestingAddress };
}

export async function burnReceipt(
  ctx: SandfluxContext,
  bondId: string,
): Promise<BuiltTx> {
  const receiptAuth = receiptAuthScript();
  const receiptAuthHash = scriptHashOf(receiptAuth);
  const nftUnit = receiptAuthHash + bondId;

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos } = await builder.readPayer(ctx.wallet);
  const nftUtxo = utxos.find((u) =>
    toMeshUtxo(u).output.amount.some(
      (a) => a.unit === nftUnit && BigInt(a.quantity) >= 1n,
    ),
  );
  if (!nftUtxo) throw new Error(`Wallet does not hold Receipt NFT ${nftUnit}`);

  return builder.build(
    [
      spend.pubKey({ utxo: toMeshUtxo(nftUtxo) }),
      mint.plutus({
        script: receiptAuth,
        redeemer: { data: burnReceiptRedeemer() },
        assets: { [bondId]: -1n },
      }),
    ],
    { payer: ctx.wallet },
  );
}
