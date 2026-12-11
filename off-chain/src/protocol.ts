/**
 * Protocol governance (`ContractsLibrary/settings`), `receipt_auth` stake
 * registration, and issuer POL `ContractsLibrary/smart_wallet` deployment.
 */

import {
  type Asset,
  type BuiltTx,
  deserializeAddress,
  type IFetcher,
  output,
  type PlutusScript,
  resolveScriptHash,
  toMeshUtxo,
  TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import {
  applyParts,
  launchParts,
  lovelaceSpendingPeriodLimitScript,
  proposalTiming,
  proposeParts,
  registerWithdrawalScript,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  settingsScriptAddress,
  smartWalletScript,
  smartWalletScriptAddress,
  spendingPeriodStateToData,
  walletConfigToData,
  walletDatumToData,
  walletMintParts,
  walletSpendParts,
} from "@contracts-library/meshjs";

import {
  decodeSettingsUtxo,
  decodeWalletDatumRaw,
  decodeWalletProceedsState,
  proceedsStateToData,
  protocolSettingsToData,
} from "./codec.js";
import {
  bondProceedsDepositorScript,
  protocolSettingsRef,
  protocolSettingsScript,
  receiptAuthScript,
  scriptHashOf,
} from "./scripts.js";
import type {
  AssetClass,
  ProceedsState,
  ProtocolSettings,
  SandfluxContext,
  SettingsDeployment,
  SettingsRef,
  SmartWalletDeployment,
} from "./types.js";

export const DEFAULT_PROPOSE_TTL_MS = 120_000;
export const WALLET_TOKEN_NAME = "77616c6c6574"; // hex("wallet")

/** Latest block timestamp in POSIX ms from the indexer. */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  return Number(block.time) * 1000;
}

export function paymentKeyHashOf(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) throw new Error(`Address ${address} has no payment key hash`);
  return pubKeyHash;
}

// --------------------------- Protocol Settings -------------------------------

export async function launchProtocolSettings(
  ctx: SandfluxContext,
  initial: ProtocolSettings,
  applyDelay = 0,
): Promise<{
  built: BuiltTx;
  deployment: SettingsDeployment;
  ref: SettingsRef;
}> {
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs available in wallet to launch settings");

  const authKeyHash = paymentKeyHashOf(changeAddress);
  const deployment: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash,
    applyDelay,
  };
  const script = protocolSettingsScript(deployment);
  const parts = launchParts({
    script,
    seedUtxo: toMeshUtxo(seed),
    datum: {
      current: protocolSettingsToData(initial),
      next: null,
      nextApply: null,
    },
    applyAuth: { kind: "key", hash: authKeyHash },
    networkId: ctx.networkId,
    minUtxoLovelace: 2_500_000n,
  });

  const built = await builder.build(parts, { payer: ctx.wallet });
  return {
    built,
    deployment,
    ref: protocolSettingsRef(deployment, ctx.networkId),
  };
}

export async function fetchProtocolSettings(
  fetcher: IFetcher,
  ref: SettingsRef,
  networkId: 0 | 1 = 0,
): Promise<{
  utxo: UTxO;
  current: ProtocolSettings;
  pending: { value: ProtocolSettings; applyAfter: number } | null;
  datum: ReturnType<typeof decodeSettingsUtxo>["datum"];
}> {
  const utxos = await fetcher.fetchAddressUTxOs(
    ref.address,
    ref.policyId + ref.tokenName,
  );
  const utxo = utxos.find((u) => u.output.plutusData !== undefined);
  if (!utxo || !utxo.output.plutusData) {
    throw new Error(`ProtocolSettings UTxO not found at ${ref.address}`);
  }
  return { utxo, ...decodeSettingsUtxo(utxo.output.plutusData, networkId) };
}

export async function proposeProtocolSettings(
  ctx: SandfluxContext,
  deployment: SettingsDeployment,
  nextSettings: ProtocolSettings,
  options?: { validFrom?: number; ttlMs?: number },
): Promise<{ built: BuiltTx; applyAfter: number }> {
  const ref = protocolSettingsRef(deployment, ctx.networkId);
  const { utxo, datum } = await fetchProtocolSettings(
    ctx.provider,
    ref,
    ctx.networkId,
  );
  const validFrom = options?.validFrom ?? (await chainTime(ctx.provider));
  const ttlMs = options?.ttlMs ?? DEFAULT_PROPOSE_TTL_MS;
  const timing = { validFrom, applyDelay: deployment.applyDelay, ttlMs };
  const parts = proposeParts({
    ...timing,
    script: protocolSettingsScript(deployment),
    settingsUtxo: utxo,
    datum,
    newValue: protocolSettingsToData(nextSettings),
    proposeAuth: { kind: "key", hash: deployment.authKeyHash },
  });
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const built = await builder.build(parts, { payer: ctx.wallet });
  return { built, applyAfter: proposalTiming(timing).nextApply };
}

export async function applyProtocolSettings(
  ctx: SandfluxContext,
  deployment: SettingsDeployment,
  validFrom?: number,
): Promise<BuiltTx> {
  const ref = protocolSettingsRef(deployment, ctx.networkId);
  const { utxo, datum } = await fetchProtocolSettings(
    ctx.provider,
    ref,
    ctx.networkId,
  );
  const now = validFrom ?? (await chainTime(ctx.provider));
  const parts = applyParts({
    script: protocolSettingsScript(deployment),
    settingsUtxo: utxo,
    datum,
    validFrom: now,
    applyAuth: { kind: "key", hash: deployment.authKeyHash },
  });
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  return builder.build(parts, { payer: ctx.wallet });
}

// ----------------------- Receipt Auth Stake Registration ---------------------

/**
 * Publish `receipt_auth`'s stake credential once on-chain so it can be invoked
 * as a withdraw-0 beneficiary authorizer by unmodified `linear_vesting.Claim`.
 */
export async function registerReceiptAuth(
  ctx: SandfluxContext,
  script: PlutusScript = receiptAuthScript(),
): Promise<BuiltTx> {
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  return builder.build([registerWithdrawalScript(script)], { payer: ctx.wallet });
}

// --------------------- Issuer POL Smart Wallet Treasury ----------------------

export function issuerWalletSettingsScript(
  deployment: SettingsDeployment,
): PlutusScript {
  const auth = { kind: "key" as const, hash: deployment.authKeyHash };
  return settingsScript({
    seedUtxo: deployment.seedUtxo,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: deployment.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
}

export function issuerSmartWalletScripts(
  dep: SmartWalletDeployment,
  bondMarketHash: string,
  networkId: 0 | 1 = 0,
) {
  const walletSettings = issuerWalletSettingsScript(dep.walletSettingsDeployment);
  const walletSettingsPolicy = resolveScriptHash(
    walletSettings.code,
    walletSettings.version,
  );
  const walletSettingsAddress = settingsScriptAddress(walletSettings, networkId);

  const walletScript = smartWalletScript({
    seedUtxo: dep.seedUtxo,
    settingsPolicy: walletSettingsPolicy,
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName: dep.walletTokenName,
    admin: { kind: "key", hash: dep.adminKeyHash },
  });
  const walletPolicyId = resolveScriptHash(
    walletScript.code,
    walletScript.version,
  );
  const walletAddress = smartWalletScriptAddress(walletScript, networkId);
  const walletCred = { kind: "script" as const, hash: walletPolicyId };

  const spenderScript = lovelaceSpendingPeriodLimitScript({
    wallet: walletCred,
    walletTokenName: dep.walletTokenName,
    interval: dep.periodIntervalMs,
    maxSpend: dep.periodMaxSpendLovelace,
  });
  const spenderHash = scriptHashOf(spenderScript);

  const depositorScript = bondProceedsDepositorScript({
    wallet: walletCred,
    walletTokenName: dep.walletTokenName,
    bondMarketHash,
    quoteAsset: dep.quoteAsset,
  });
  const depositorHash = scriptHashOf(depositorScript);

  return {
    walletSettings,
    walletSettingsPolicy,
    walletSettingsAddress,
    walletScript,
    walletPolicyId,
    walletAddress,
    spenderScript,
    spenderHash,
    depositorScript,
    depositorHash,
  };
}

/** Step 1 of Issuer Smart Wallet launch: deploy M-of-N WalletConfig Settings UTxO. */
export async function launchIssuerWalletConfig(
  ctx: SandfluxContext,
  members: string[],
  threshold: number,
  applyDelay = 0,
): Promise<{ built: BuiltTx; settingsDeployment: SettingsDeployment }> {
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs available to launch wallet settings");

  const authKeyHash = paymentKeyHashOf(changeAddress);
  const settingsDeployment: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash,
    applyDelay,
  };
  const script = issuerWalletSettingsScript(settingsDeployment);
  const parts = launchParts({
    script,
    seedUtxo: toMeshUtxo(seed),
    datum: {
      current: walletConfigToData({ members, threshold }),
      next: null,
      nextApply: null,
    },
    applyAuth: { kind: "key", hash: authKeyHash },
    networkId: ctx.networkId,
    minUtxoLovelace: 2_500_000n,
  });

  const built = await builder.build(parts, { payer: ctx.wallet });
  return { built, settingsDeployment };
}

/**
 * Step 2 of Issuer Smart Wallet launch: mint the smart wallet NFT and register
 * BOTH the ContractsLibrary `lovelace_spending_period_limit` spender AND
 * Sandflux's custom `bond_proceeds_depositor` hook in one transaction.
 */
export async function launchIssuerSmartWallet(
  ctx: SandfluxContext,
  params: {
    walletSettingsDeployment: SettingsDeployment;
    bondMarketHash: string;
    members: string[];
    threshold: number;
    periodIntervalMs: number;
    periodMaxSpendLovelace: number;
    quoteAsset: AssetClass;
    walletTokenName?: string;
  },
): Promise<{
  built: BuiltTx;
  deployment: SmartWalletDeployment;
  walletPolicyId: string;
  walletAddress: string;
  depositorHash: string;
  spenderHash: string;
}> {
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { utxos, changeAddress } = await builder.readPayer(ctx.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs available to mint smart wallet");

  const adminKeyHash = paymentKeyHashOf(changeAddress);
  const deployment: SmartWalletDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    walletSettingsDeployment: params.walletSettingsDeployment,
    walletTokenName: params.walletTokenName ?? WALLET_TOKEN_NAME,
    adminKeyHash,
    members: params.members,
    threshold: params.threshold,
    periodIntervalMs: params.periodIntervalMs,
    periodMaxSpendLovelace: params.periodMaxSpendLovelace,
    quoteAsset: params.quoteAsset,
  };

  const s = issuerSmartWalletScripts(
    deployment,
    params.bondMarketHash,
    ctx.networkId,
  );

  const initialDatum = {
    spenders: [
      {
        scriptHash: s.spenderHash,
        data: spendingPeriodStateToData({ period: 0, accSpend: 0 }),
      },
    ],
    depositors: [
      {
        scriptHash: s.depositorHash,
        data: proceedsStateToData({ totalRaised: 0n, fillCount: 0n }),
      },
    ],
  };

  const parts = walletMintParts({
    script: s.walletScript,
    walletTokenName: deployment.walletTokenName,
    seedUtxo: toMeshUtxo(seed),
    datum: initialDatum,
    admin: { kind: "key", hash: adminKeyHash },
    registerScripts: [s.spenderScript, s.depositorScript],
    networkId: ctx.networkId,
  });

  // Bump initial smart_wallet output lovelace to 2.5 ADA to safely cover min-UTxO
  // with both spender and depositor inline datum state entries.
  const adjustedParts: typeof parts = parts.map((p) => {
    if (
      p &&
      typeof p === "object" &&
      !Array.isArray(p) &&
      "kind" in p &&
      p.kind === "output" &&
      p.label === "wallet"
    ) {
      return output({
        label: "wallet",
        address: s.walletAddress,
        value: {
          lovelace: 2_500_000n,
          [s.walletPolicyId + deployment.walletTokenName]: 1n,
        },
        datum: { type: "inline", data: walletDatumToData(initialDatum) },
      });
    }
    return p;
  });

  const built = await builder.build(adjustedParts, { payer: ctx.wallet });
  return {
    built,
    deployment,
    walletPolicyId: s.walletPolicyId,
    walletAddress: s.walletAddress,
    depositorHash: s.depositorHash,
    spenderHash: s.spenderHash,
  };
}

export async function fetchSmartWallet(
  fetcher: IFetcher,
  walletAddress: string,
  walletPolicyId: string,
  walletTokenName: string,
  depositorHash?: string,
): Promise<{
  utxo: UTxO;
  datum: ReturnType<typeof decodeWalletDatumRaw>;
  proceeds: ProceedsState | null;
}> {
  const utxos = await fetcher.fetchAddressUTxOs(
    walletAddress,
    walletPolicyId + walletTokenName,
  );
  const utxo = utxos.find((u) => u.output.plutusData !== undefined);
  if (!utxo || !utxo.output.plutusData) {
    throw new Error(`Smart wallet UTxO not found at ${walletAddress}`);
  }
  return {
    utxo,
    datum: decodeWalletDatumRaw(utxo.output.plutusData),
    proceeds: depositorHash
      ? decodeWalletProceedsState(utxo.output.plutusData, depositorHash)
      : null,
  };
}

/** Spend ADA from the issuer's smart wallet within its period limit. */
export async function spendFromIssuerSmartWallet(
  ctx: SandfluxContext,
  params: {
    deployment: SmartWalletDeployment;
    bondMarketHash: string;
    payoutAddress: string;
    payoutLovelace: bigint;
    signers: string[];
    validFrom?: number;
    validUntil?: number;
  },
): Promise<BuiltTx> {
  const s = issuerSmartWalletScripts(
    params.deployment,
    params.bondMarketHash,
    ctx.networkId,
  );
  const { utxo: walletUtxo, datum: oldDatum } = await fetchSmartWallet(
    ctx.provider,
    s.walletAddress,
    s.walletPolicyId,
    params.deployment.walletTokenName,
  );

  const settingsUtxos = await ctx.provider.fetchAddressUTxOs(
    s.walletSettingsAddress,
    s.walletSettingsPolicy + SETTINGS_TOKEN_NAME,
  );
  const settingsUtxo = settingsUtxos.find((u) => u.output.plutusData !== undefined);
  if (!settingsUtxo) throw new Error("Smart wallet config settings UTxO not found");

  const now = params.validFrom ?? (await chainTime(ctx.provider));
  const validUntil = params.validUntil ?? now + 60_000;
  const interval = params.deployment.periodIntervalMs;
  const periodEnd = (Math.floor(validUntil / interval) + 1) * interval;

  const currentAda = BigInt(
    walletUtxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0",
  );
  const remainingAda = currentAda - params.payoutLovelace;
  const changeAmount: Asset[] = walletUtxo.output.amount.map((a) =>
    a.unit === "lovelace" ? { unit: "lovelace", quantity: remainingAda.toString() } : a,
  );

  const nextDatum = {
    spenders: oldDatum.spenders.map((sp) =>
      sp.scriptHash === s.spenderHash
        ? {
            scriptHash: sp.scriptHash,
            data: spendingPeriodStateToData({
              period: periodEnd,
              accSpend: Number(params.payoutLovelace),
            }),
          }
        : sp,
    ),
    depositors: oldDatum.depositors,
  };

  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const parts = walletSpendParts({
    script: s.walletScript,
    walletUtxo,
    settingsUtxo,
    datum: nextDatum,
    payoutAddress: params.payoutAddress,
    payoutAmount: [{ unit: "lovelace", quantity: params.payoutLovelace.toString() }],
    changeAmount,
    signers: params.signers,
    spenderScripts: [s.spenderScript],
    validFrom: now,
    validUntil,
  });

  return builder.build(parts, { payer: ctx.wallet });
}

// ------------------------- CIP-33 Reference Scripts --------------------------

/**
 * Deploy a Plutus V3 validator as a CIP-33 reference script UTxO so atomic
 * multi-contract transactions (`BuyBond`) stay well under Cardano's 16 KB
 * transaction size limit and minimize buyer witness fees.
 */
export async function publishReferenceScript(
  ctx: SandfluxContext,
  script: PlutusScript,
  holderAddress?: string,
): Promise<{ built: BuiltTx; outputIndex: number; holderAddress: string }> {
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { changeAddress } = await builder.readPayer(ctx.wallet);
  const dest = holderAddress ?? changeAddress;
  const built = await builder.build(
    [
      output({
        label: "ref-script",
        address: dest,
        value: {},
        scriptRef: script,
      }),
    ],
    { payer: ctx.wallet },
  );
  return { built, outputIndex: 0, holderAddress: dest };
}
