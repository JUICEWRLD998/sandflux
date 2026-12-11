/**
 * Core browser-safe TypeScript types for Sandflux off-chain SDK.
 * Mirrors `on-chain/lib/sandflux/types.ak` verbatim.
 */

import type { IFetcher, ISubmitter, NetworkInput, TxInput, TxWallet } from "@meshsdk/core";
import type { Credential } from "@contracts-library/meshjs";

export type { Credential };

export const LANGUAGE_VERSION = "V3" as const;

export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export type SandfluxProvider = IFetcher & ISubmitter;

export type SandfluxContext = {
  provider: SandfluxProvider;
  wallet: TxWallet;
  network: NetworkInput;
  networkId: 0 | 1;
};

export type AssetClass = {
  /** Hex policy id, or `""` for ADA (lovelace). */
  policy: string;
  /** Hex asset name, or `""` for ADA (lovelace). */
  name: string;
};

export const ADA_ASSET: AssetClass = { policy: "", name: "" };

export function assetClassToUnit(asset: AssetClass): string {
  return asset.policy === "" ? "lovelace" : asset.policy + asset.name;
}

export function unitToAssetClass(unit: string): AssetClass {
  if (unit === "lovelace" || unit === "") return ADA_ASSET;
  return { policy: unit.slice(0, 56), name: unit.slice(56) };
}

export type ProtocolSettings = {
  feeBps: number;
  secondaryFeeBps: number;
  feeTreasury: string; // Bech32 address
  maxTxWindowMs: number;
  minVestingMs: number;
  paused: boolean;
};

export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

export type SettingsDeployment = {
  seedUtxo: TxInput;
  authKeyHash: string;
  applyDelay: number;
};

export type TreasuryTarget =
  | { kind: "smartWallet"; policy: string; name: string }
  | { kind: "address"; address: string };

export type MarketDatum = {
  marketId: string;
  issuer: Credential;
  treasury: TreasuryTarget;
  payoutAsset: AssetClass;
  quoteAsset: AssetClass;
  remainingCapacity: bigint;
  maxPayoutPerTx: bigint;
  minPrice: bigint;
  maxPrice: bigint;
  lastPrice: bigint;
  decayPerSec: bigint;
  bumpPerUnit: bigint;
  lastFillTime: number;
  vestingDurationMs: number;
  recoveryGraceMs: number;
  marketCloseTime: number;
};

export type ListingDatum = {
  seller: Credential;
  sellerAddress: string;
  bondId: string;
  askAsset: AssetClass;
  askAmount: bigint;
};

export type ProceedsState = {
  totalRaised: bigint;
  fillCount: bigint;
};

export type BondQuote = {
  decayedPrice: bigint;
  requiredQuote: bigint;
  protocolFee: bigint;
  issuerNet: bigint;
  nextPrice: bigint;
  vestingStart: number;
  vestingEnd: number;
  recoveryTime: number;
};

export type SmartWalletDeployment = {
  seedUtxo: TxInput;
  walletSettingsDeployment: SettingsDeployment;
  walletTokenName: string;
  adminKeyHash: string;
  members: string[];
  threshold: number;
  periodIntervalMs: number;
  periodMaxSpendLovelace: number;
  quoteAsset: AssetClass;
};

export type SandfluxDeployment = {
  network: string;
  networkId: 0 | 1;
  protocolSettings: SettingsDeployment;
  settingsRef: SettingsRef;
  linearVestingHash: string;
  receiptAuthHash: string;
  bondMarketHash: string;
  bondMarketAddress: string;
  receiptSwapHash: string;
  receiptSwapAddress: string;
  issuerWallet?: SmartWalletDeployment & {
    walletPolicyId: string;
    walletAddress: string;
    depositorHash: string;
    spenderHash: string;
  };
};
