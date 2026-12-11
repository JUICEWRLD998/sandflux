/**
 * Plutus Data encoders & CBOR datum decoders for all Sandflux on-chain types.
 */

import {
  type Data,
  deserializeDatum,
  mConStr0,
  mConStr1,
  serializeAddressObj,
  serializePlutusScript,
  type TxInput,
} from "@meshsdk/core";
import {
  addressToData,
  credentialToData,
  option,
  outputRefToData,
  type SettingsDatum,
  type VestedAsset,
  type VestingDatum,
  vestingScript,
} from "@contracts-library/meshjs";
import type {
  AssetClass,
  Credential,
  ListingDatum,
  MarketDatum,
  ProceedsState,
  ProtocolSettings,
  TreasuryTarget,
} from "./types.js";

// ------------------------------ JSON helpers ---------------------------------

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
  list?: PlutusJson[];
  map?: Array<{ k: PlutusJson; v: PlutusJson }>;
};

function constrIndex(v: PlutusJson | undefined): number {
  const ix = v?.constructor;
  if (typeof ix !== "number" && typeof ix !== "bigint") {
    throw new Error("Expected Plutus constructor");
  }
  return Number(ix);
}

function asBigInt(v: PlutusJson | undefined): bigint {
  if (v?.int === undefined) throw new Error("Expected Plutus int");
  return BigInt(v.int);
}

function asBytes(v: PlutusJson | undefined): string {
  if (typeof v?.bytes !== "string") throw new Error("Expected Plutus bytes");
  return v.bytes;
}

function asBool(v: PlutusJson | undefined): boolean {
  const ix = constrIndex(v);
  if (ix === 0) return false;
  if (ix === 1) return true;
  throw new Error(`Expected Bool constructor 0|1, got ${ix}`);
}

function decodeCredential(v: PlutusJson | undefined): Credential {
  const ix = constrIndex(v);
  const hash = asBytes(v?.fields?.[0]);
  if (ix === 0) return { kind: "key", hash };
  if (ix === 1) return { kind: "script", hash };
  throw new Error(`Unexpected Credential constructor ${ix}`);
}

function decodeAddress(v: PlutusJson | undefined, networkId: 0 | 1): string {
  if (!v || constrIndex(v) !== 0) throw new Error("Expected Address Constr 0");
  // MeshJS `serializeAddressObj` accepts the exact Plutus JSON Address shape!
  return serializeAddressObj(v as never, networkId);
}

function decodeAssetClass(v: PlutusJson | undefined): AssetClass {
  if (constrIndex(v) !== 0) throw new Error("Expected AssetClass Constr 0");
  return {
    policy: asBytes(v?.fields?.[0]),
    name: asBytes(v?.fields?.[1]),
  };
}

function decodeOption(v: PlutusJson | undefined): PlutusJson | null {
  return constrIndex(v) === 0 ? (v?.fields?.[0] ?? null) : null;
}

// --------------------------- AssetClass & Addresses --------------------------

export function assetClassToData(a: AssetClass): Data {
  return mConStr0([a.policy, a.name]);
}

export function boolToData(b: boolean): Data {
  return b ? mConStr1([]) : mConStr0([]);
}

/**
 * Canonical `linear_vesting` address for a Sandflux bond:
 * `Address(Script(linear_vesting_hash), Some(Inline(VerificationKey(bond_id))))`.
 */
export function bondVestingAddress(bondId: string, networkId: 0 | 1 = 0): string {
  return serializePlutusScript(vestingScript(), bondId, networkId, false).address;
}

// --------------------------- ProtocolSettings --------------------------------

export function protocolSettingsToData(s: ProtocolSettings): Data {
  return mConStr0([
    s.feeBps,
    s.secondaryFeeBps,
    addressToData(s.feeTreasury),
    s.maxTxWindowMs,
    s.minVestingMs,
    boolToData(s.paused),
  ]);
}

function decodeProtocolSettingsJson(
  v: PlutusJson | undefined,
  networkId: 0 | 1,
): ProtocolSettings {
  if (constrIndex(v) !== 0 || !v?.fields || v.fields.length < 6) {
    throw new Error("Invalid ProtocolSettings Plutus data");
  }
  const [feeBps, secBps, treasury, maxWin, minVest, paused] = v.fields;
  return {
    feeBps: Number(asBigInt(feeBps)),
    secondaryFeeBps: Number(asBigInt(secBps)),
    feeTreasury: decodeAddress(treasury, networkId),
    maxTxWindowMs: Number(asBigInt(maxWin)),
    minVestingMs: Number(asBigInt(minVest)),
    paused: asBool(paused),
  };
}

export function decodeSettingsUtxo(
  datumCbor: string,
  networkId: 0 | 1 = 0,
): {
  current: ProtocolSettings;
  pending: { value: ProtocolSettings; applyAfter: number } | null;
  datum: SettingsDatum;
} {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  const [curRaw, nextRaw, nextApplyRaw] = json.fields ?? [];
  const current = decodeProtocolSettingsJson(curRaw, networkId);
  const nextVal = decodeOption(nextRaw);
  const nextApplyVal = decodeOption(nextApplyRaw);
  const pending =
    nextVal && nextApplyVal?.int !== undefined
      ? {
          value: decodeProtocolSettingsJson(nextVal, networkId),
          applyAfter: Number(asBigInt(nextApplyVal)),
        }
      : null;

  return {
    current,
    pending,
    datum: {
      current: protocolSettingsToData(current),
      next: pending ? protocolSettingsToData(pending.value) : null,
      nextApply: pending ? pending.applyAfter : null,
    },
  };
}

// ------------------------------ MarketDatum ----------------------------------

export function treasuryTargetToData(t: TreasuryTarget): Data {
  if (t.kind === "smartWallet") {
    return mConStr0([t.policy, t.name]);
  }
  return mConStr1([addressToData(t.address)]);
}

function decodeTreasuryTarget(
  v: PlutusJson | undefined,
  networkId: 0 | 1,
): TreasuryTarget {
  const ix = constrIndex(v);
  if (ix === 0) {
    return {
      kind: "smartWallet",
      policy: asBytes(v?.fields?.[0]),
      name: asBytes(v?.fields?.[1]),
    };
  }
  if (ix === 1) {
    return {
      kind: "address",
      address: decodeAddress(v?.fields?.[0], networkId),
    };
  }
  throw new Error(`Unexpected TreasuryTarget constructor ${ix}`);
}

export function marketDatumToData(d: MarketDatum): Data {
  return mConStr0([
    d.marketId,
    credentialToData(d.issuer),
    treasuryTargetToData(d.treasury),
    assetClassToData(d.payoutAsset),
    assetClassToData(d.quoteAsset),
    d.remainingCapacity,
    d.maxPayoutPerTx,
    d.minPrice,
    d.maxPrice,
    d.lastPrice,
    d.decayPerSec,
    d.bumpPerUnit,
    d.lastFillTime,
    d.vestingDurationMs,
    d.recoveryGraceMs,
    d.marketCloseTime,
  ]);
}

export function decodeMarketDatum(
  datumCbor: string,
  networkId: 0 | 1 = 0,
): MarketDatum {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  if (constrIndex(json) !== 0 || !json.fields || json.fields.length < 16) {
    throw new Error("Invalid MarketDatum Plutus data");
  }
  const f = json.fields;
  return {
    marketId: asBytes(f[0]),
    issuer: decodeCredential(f[1]),
    treasury: decodeTreasuryTarget(f[2], networkId),
    payoutAsset: decodeAssetClass(f[3]),
    quoteAsset: decodeAssetClass(f[4]),
    remainingCapacity: asBigInt(f[5]),
    maxPayoutPerTx: asBigInt(f[6]),
    minPrice: asBigInt(f[7]),
    maxPrice: asBigInt(f[8]),
    lastPrice: asBigInt(f[9]),
    decayPerSec: asBigInt(f[10]),
    bumpPerUnit: asBigInt(f[11]),
    lastFillTime: Number(asBigInt(f[12])),
    vestingDurationMs: Number(asBigInt(f[13])),
    recoveryGraceMs: Number(asBigInt(f[14])),
    marketCloseTime: Number(asBigInt(f[15])),
  };
}

// ----------------------------- ListingDatum ----------------------------------

export function listingDatumToData(d: ListingDatum): Data {
  return mConStr0([
    credentialToData(d.seller),
    addressToData(d.sellerAddress),
    d.bondId,
    assetClassToData(d.askAsset),
    d.askAmount,
  ]);
}

export function decodeListingDatum(
  datumCbor: string,
  networkId: 0 | 1 = 0,
): ListingDatum {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  if (constrIndex(json) !== 0 || !json.fields || json.fields.length < 5) {
    throw new Error("Invalid ListingDatum Plutus data");
  }
  const f = json.fields;
  return {
    seller: decodeCredential(f[0]),
    sellerAddress: decodeAddress(f[1], networkId),
    bondId: asBytes(f[2]),
    askAsset: decodeAssetClass(f[3]),
    askAmount: asBigInt(f[4]),
  };
}

// ----------------------------- ProceedsState ---------------------------------

export function proceedsStateToData(s: ProceedsState): Data {
  return mConStr0([s.totalRaised, s.fillCount]);
}

export function decodeProceedsStateJson(v: PlutusJson | undefined): ProceedsState {
  if (constrIndex(v) !== 0 || !v?.fields || v.fields.length < 2) {
    throw new Error("Invalid ProceedsState Plutus data");
  }
  return {
    totalRaised: asBigInt(v.fields[0]),
    fillCount: asBigInt(v.fields[1]),
  };
}

export function decodeWalletProceedsState(
  walletDatumCbor: string,
  depositorHash: string,
): ProceedsState | null {
  const json = deserializeDatum<PlutusJson>(walletDatumCbor);
  const depositorsMap = json.fields?.[1]?.map ?? [];
  const entry = depositorsMap.find(
    (e) => e.k.bytes?.toLowerCase() === depositorHash.toLowerCase(),
  );
  if (!entry) return null;
  return decodeProceedsStateJson(entry.v);
}

// ---------------------------- VestingDatum decode ----------------------------

export function decodeVestingDatum(datumCbor: string): VestingDatum {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  if (constrIndex(json) !== 0 || !json.fields || json.fields.length < 6) {
    throw new Error("Invalid VestingDatum Plutus data");
  }
  const f = json.fields;
  const vestingList: VestedAsset[] = (f[2]?.list ?? []).map((item) => ({
    policyId: asBytes(item.fields?.[0]),
    assetName: asBytes(item.fields?.[1]),
    total: asBigInt(item.fields?.[2]),
  }));
  return {
    beneficiary: decodeCredential(f[0]),
    locker: decodeCredential(f[1]),
    vesting: vestingList,
    startTime: Number(asBigInt(f[3])),
    endTime: Number(asBigInt(f[4])),
    recoveryTime: Number(asBigInt(f[5])),
  };
}

// ------------------------------- Redeemers -----------------------------------

export function mintReceiptRedeemer(seedRef: TxInput): Data {
  return mConStr0([outputRefToData(seedRef)]);
}

export function burnReceiptRedeemer(): Data {
  return mConStr1([]);
}

export function createMarketRedeemer(
  seedRef: TxInput,
  marketOutIx: number,
): Data {
  return mConStr0([outputRefToData(seedRef), marketOutIx]);
}

export function burnMarketRedeemer(marketId: string): Data {
  return mConStr1([marketId]);
}

export function buyBondRedeemer(p: {
  payoutQty: bigint;
  seedRef: TxInput;
  marketOutIx: number | null;
  vestingOutIx: number;
  feeOutIx: number | null;
  treasuryOutIx: number;
}): Data {
  return mConStr0([
    p.payoutQty,
    outputRefToData(p.seedRef),
    option(p.marketOutIx, (ix) => ix),
    p.vestingOutIx,
    option(p.feeOutIx, (ix) => ix),
    p.treasuryOutIx,
  ]);
}

export function closeMarketRedeemer(): Data {
  return mConStr1([]);
}

export function buyReceiptRedeemer(
  sellerOutIx: number,
  feeOutIx: number | null,
): Data {
  return mConStr0([sellerOutIx, option(feeOutIx, (ix) => ix)]);
}

export function cancelListingRedeemer(): Data {
  return mConStr1([]);
}

// ------------------------- Generic WalletDatum decode ------------------------

/** Convert a Mesh `deserializeDatum` Plutus JSON tree back into Mesh `Data`. */
export function plutusJsonToData(v: PlutusJson): Data {
  if (typeof v.int === "number" || typeof v.int === "bigint") {
    return BigInt(v.int);
  }
  if (typeof v.bytes === "string") {
    return v.bytes;
  }
  if (Array.isArray(v.list)) {
    return v.list.map(plutusJsonToData);
  }
  if (Array.isArray(v.map)) {
    return new Map(
      v.map.map((entry) => [
        plutusJsonToData(entry.k),
        plutusJsonToData(entry.v),
      ]),
    );
  }
  const ix = constrIndex(v);
  return {
    alternative: ix,
    fields: (v.fields ?? []).map(plutusJsonToData),
  };
}

export function decodeWalletDatumRaw(walletDatumCbor: string): {
  spenders: Array<{ scriptHash: string; data: Data }>;
  depositors: Array<{ scriptHash: string; data: Data }>;
} {
  const json = deserializeDatum<PlutusJson>(walletDatumCbor);
  const spendersMap = json.fields?.[0]?.map ?? [];
  const depositorsMap = json.fields?.[1]?.map ?? [];
  return {
    spenders: spendersMap.map((e) => ({
      scriptHash: asBytes(e.k),
      data: plutusJsonToData(e.v),
    })),
    depositors: depositorsMap.map((e) => ({
      scriptHash: asBytes(e.k),
      data: plutusJsonToData(e.v),
    })),
  };
}
