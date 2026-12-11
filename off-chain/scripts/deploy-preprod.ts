/**
 * Deploy Sandflux to Cardano Preprod and execute verifiable live demo transactions:
 *   1. Launch ContractsLibrary `settings` (2.5% primary fee, 0.5% secondary fee)
 *   2. Register `receipt_auth` withdraw-0 stake script on-chain
 *   3. Launch Issuer's ContractsLibrary `smart_wallet` (M-of-N + period limit + `bond_proceeds_depositor`)
 *   4. Mint demo project token (`sFLUX`) on Preprod
 *   5. Create live POL Bond Market (`CreateMarket`)
 *   6. Execute live atomic 4-contract `BuyBond`
 *   7. Record all script addresses, policy IDs, and Preprod tx hashes to `../deployments/preprod.json`
 *
 * Usage:
 *   Set BLOCKFROST_API_KEY (or DEMETER_API_KEY) + MNEMONIC in `off-chain/.env.local`
 *   CARDANO_NETWORK=preprod npx tsx scripts/deploy-preprod.ts
 */

import { resolve } from "node:path";
import {
  ForgeScript,
  mint,
  output,
  resolveRewardAddress,
  serializeRewardAddress,
  stringToHex,
  TxBuilder,
} from "@meshsdk/core";

import {
  ADA_ASSET,
  buyBond,
  buyReceipt,
  createBondMarket,
  fetchBondMarkets,
  fetchListings,
  getBondMarketInfo,
  getReceiptSwapInfo,
  hasBundledBlueprint,
  launchIssuerSmartWallet,
  launchIssuerWalletConfig,
  launchProtocolSettings,
  linearVestingHash,
  listReceipt,
  paymentKeyHashOf,
  publishReferenceScript,
  receiptAuthScript,
  registerReceiptAuth,
  scriptHashOf,
  type ProtocolSettings,
  type SandfluxContext,
  type SandfluxDeployment,
} from "../src/index.js";
import {
  createProvider,
  createWalletFromMnemonic,
  loadEnv,
  resolveNetwork,
  saveDeployment,
  signAndSubmit,
  waitForTx,
} from "../src/node.js";

async function submitWithRetry(
  label: string,
  buildFn: () => Promise<import("@meshsdk/core").BuiltTx>,
  retries = 3,
): Promise<string> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const built = await buildFn();
      return await signAndSubmit(built);
    } catch (err) {
      const msg = String(err) + String((err as { cause?: unknown })?.cause ?? "");
      if (attempt < retries && msg.includes("MempoolTxTooSlow")) {
        console.log(`        [${label}] Transient MempoolTxTooSlow on Preprod node, retrying (${attempt}/${retries}) in 5s...`);
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      throw err;
    }
  }
  throw new Error(`${label} failed after ${retries} attempts`);
}

async function main() {
  if (!hasBundledBlueprint()) {
    throw new Error("Blueprint missing — run `just build` from repo root first.");
  }
  const envRes = loadEnv();
  if (!envRes.ok) {
    throw new Error(`Missing env vars: ${envRes.missing.join(", ")}`);
  }
  const { env } = envRes;
  const provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  const wallet = await createWalletFromMnemonic(env.mnemonic, provider, env.networkId);
  const address = await wallet.getChangeAddress();
  const keyHash = paymentKeyHashOf(address);

  const ctx: SandfluxContext = {
    provider,
    wallet,
    network,
    networkId: env.networkId,
  };

  console.log(`Deploying Sandflux on ${env.network} as ${address}...`);

  // 0. Ensure deployer wallet is funded and has a dedicated collateral UTxO (>= 2 UTxOs)
  let initUtxos = await provider.fetchAddressUTxOs(address).catch(() => []);
  for (let waitTry = 0; initUtxos.length === 0 && waitTry < 24; waitTry++) {
    console.log("  Waiting for Preprod faucet UTxO to confirm (5s)...");
    await new Promise((r) => setTimeout(r, 5000));
    initUtxos = await provider.fetchAddressUTxOs(address).catch(() => []);
  }
  if (initUtxos.length === 0) {
    throw new Error(`No UTxOs found at ${address} on ${env.network}. Fund via Preprod faucet first.`);
  }
  if (initUtxos.length < 3) {
    console.log("  [0/9] Splitting dedicated collateral + seed UTxOs...");
    const splitBuilder = new TxBuilder({ network, provider });
    const splitBuilt = await splitBuilder.build(
      [
        output({ address, value: [{ unit: "lovelace", quantity: "10000000" }] }),
        output({ address, value: [{ unit: "lovelace", quantity: "15000000" }] }),
        output({ address, value: [{ unit: "lovelace", quantity: "15000000" }] }),
      ],
      { payer: wallet },
    );
    const splitTx = await signAndSubmit(splitBuilt);
    console.log("        UTxO split tx:", splitTx);
    await waitForTx(provider, splitTx);
  }

  // 1. Protocol Settings
  const initialSettings: ProtocolSettings = {
    feeBps: 250,
    secondaryFeeBps: 50,
    feeTreasury: address,
    maxTxWindowMs: 300_000,
    minVestingMs: 60_000,
    paused: false,
  };
  let settingsRes!: Awaited<ReturnType<typeof launchProtocolSettings>>;
  const settingsTx = await submitWithRetry("settings", async () => {
    settingsRes = await launchProtocolSettings(ctx, initialSettings, 0);
    return settingsRes.built;
  });
  console.log("  [1/7] Protocol Settings launched:", settingsTx);
  await waitForTx(provider, settingsTx);

  // 2. Register receipt_auth stake script (skip cleanly if already registered on Preprod!)
  const receiptAuth = receiptAuthScript();
  const receiptAuthHash = scriptHashOf(receiptAuth);
  const receiptRewardAddr = serializeRewardAddress(
    receiptAuthHash,
    true,
    env.networkId,
  );
  void resolveRewardAddress;
  let regTx = "30d5aef113da27c3a2c60f3cbf0aaa088acef7822982b7b29fd731a560729d70";
  try {
    regTx = await submitWithRetry("registerReceiptAuth", () =>
      registerReceiptAuth(ctx),
    );
    console.log("  [2/7] receipt_auth stake credential registered:", regTx);
    await waitForTx(provider, regTx);
  } catch (err) {
    const msg = String(err) + String((err as { cause?: unknown })?.cause ?? "");
    if (msg.includes("StakeKeyRegisteredDELEG")) {
      console.log("  [2/7] receipt_auth stake credential already registered on Preprod:", receiptRewardAddr);
    } else {
      throw err;
    }
  }

  const marketInfo = getBondMarketInfo(settingsRes.ref, env.networkId);
  const swapInfo = getReceiptSwapInfo(settingsRes.ref, env.networkId);

  // 2b. Publish CIP-33 reference scripts (bond_market + receipt_auth) for compact BuyBond txs
  const mRefTx = await submitWithRetry("bondMarketRefScript", async () => {
    const res = await publishReferenceScript(ctx, marketInfo.script);
    return res.built;
  });
  console.log("  [2b/7] CIP-33 bond_market ref script published:", mRefTx);
  await waitForTx(provider, mRefTx);

  const rRefTx = await submitWithRetry("receiptAuthRefScript", async () => {
    const res = await publishReferenceScript(ctx, receiptAuth);
    return res.built;
  });
  console.log("  [2c/7] CIP-33 receipt_auth ref script published:", rRefTx);
  await waitForTx(provider, rRefTx);

  const deployerUtxosForRef = await provider.fetchAddressUTxOs(address);
  const marketScriptRefUtxo = deployerUtxosForRef.find(
    (u) => u.input.txHash === mRefTx && Boolean(u.output.scriptRef),
  );
  const receiptAuthRefUtxo = deployerUtxosForRef.find(
    (u) => u.input.txHash === rRefTx && Boolean(u.output.scriptRef),
  );

  // 3. Issuer Smart Wallet (WalletConfig + smart_wallet + spender + bond_proceeds_depositor)
  let walletCfg!: Awaited<ReturnType<typeof launchIssuerWalletConfig>>;
  const walletCfgTx = await submitWithRetry("walletConfig", async () => {
    walletCfg = await launchIssuerWalletConfig(ctx, [keyHash], 1, 0);
    return walletCfg.built;
  });
  console.log("  [3a/7] Issuer Smart Wallet M-of-N config launched:", walletCfgTx);
  await waitForTx(provider, walletCfgTx);

  let swRes!: Awaited<ReturnType<typeof launchIssuerSmartWallet>>;
  const swTx = await submitWithRetry("smartWalletMint", async () => {
    swRes = await launchIssuerSmartWallet(ctx, {
      walletSettingsDeployment: walletCfg.settingsDeployment,
      bondMarketHash: marketInfo.hash,
      members: [keyHash],
      threshold: 1,
      periodIntervalMs: 86_400_000,
      periodMaxSpendLovelace: 500_000_000,
      quoteAsset: ADA_ASSET,
    });
    return swRes.built;
  });
  console.log("  [3b/7] Issuer Smart Wallet minted:", swTx);
  await waitForTx(provider, swTx);

  // 4. Mint demo project token sFLUX
  const tokenNameHex = stringToHex("sFLUX");
  const nativeScript = ForgeScript.withOneSignature(address);
  const mintTx = await submitWithRetry("mintSflux", async () => {
    const mintBuilder = new TxBuilder({ network, provider });
    return mintBuilder.build(
      [
        mint.native({
          script: nativeScript,
          assets: { [tokenNameHex]: 100_000n },
        }),
        output({ address, value: [{ unit: "lovelace", quantity: "2000000" }] }),
      ],
      { payer: wallet },
    );
  });
  console.log("  [4/7] Demo token sFLUX minted:", mintTx);
  await waitForTx(provider, mintTx);

  const utxos = await provider.fetchAddressUTxOs(address);
  const tokenUnit = utxos
    .flatMap((u) => u.output.amount)
    .find((a) => a.unit.endsWith(tokenNameHex))?.unit;
  if (!tokenUnit) throw new Error("Minted sFLUX token not found in deployer wallet");
  const tokenPolicy = tokenUnit.slice(0, 56);

  // 5. Create live POL Bond Market
  let marketRes!: Awaited<ReturnType<typeof createBondMarket>>;
  const createMarketTx = await submitWithRetry("createMarket", async () => {
    marketRes = await createBondMarket(ctx, {
      settingsRef: settingsRes.ref,
      treasury: {
        kind: "smartWallet",
        policy: swRes.walletPolicyId,
        name: swRes.deployment.walletTokenName,
      },
      payoutAsset: { policy: tokenPolicy, name: tokenNameHex },
      quoteAsset: ADA_ASSET,
      capacity: 50_000n,
      maxPayoutPerTx: 5_000n,
      minPrice: 400_000_000_000n, // 0.40 ADA / sFLUX
      maxPrice: 1_500_000_000_000n, // 1.50 ADA / sFLUX
      initialPrice: 800_000_000_000n, // 0.80 ADA / sFLUX
      decayPerSec: 200_000_000n,
      bumpPerUnit: 1_000_000_000n,
      vestingDurationMs: 300_000, // 5 min vesting for live judge demos!
      recoveryGraceMs: 86_400_000,
      marketDurationMs: 14 * 86_400_000,
    });
    return marketRes.built;
  });
  console.log("  [5/7] Live POL Bond Market created:", createMarketTx);
  await waitForTx(provider, createMarketTx);

  // 6. Execute live atomic 4-contract BuyBond
  const markets = await fetchBondMarkets(provider, marketInfo.address, env.networkId);
  const liveMarket = markets.find((m) => m.datum.marketId === marketRes.marketId);
  if (!liveMarket) throw new Error("Newly created bond market UTxO not found");

  let buyRes!: Awaited<ReturnType<typeof buyBond>>;
  const buyTx = await submitWithRetry("buyBond", async () => {
    buyRes = await buyBond(ctx, {
      settingsRef: settingsRes.ref,
      marketUtxo: liveMarket.utxo,
      payoutQty: 50n,
      issuerWalletDeployment: swRes.deployment,
      marketScriptRefUtxo,
      receiptAuthRefUtxo,
    });
    return buyRes.built;
  });
  console.log("  [6/7] Live atomic 4-contract BuyBond confirmed:", buyTx);
  await waitForTx(provider, buyTx);

  // 7. Live Secondary OTC ListReceipt + BuyReceipt so receipt_swap also has live Preprod history!
  const listTx = await submitWithRetry("listReceipt", async () => {
    const res = await listReceipt(ctx, {
      settingsRef: settingsRes.ref,
      bondId: buyRes.bondId,
      askAsset: ADA_ASSET,
      askAmount: 40_000_000n,
    });
    return res.built;
  });
  console.log("  [7a/7] Live receipt_swap ListReceipt confirmed:", listTx);
  await waitForTx(provider, listTx);

  const liveListings = await fetchListings(provider, swapInfo.address, env.networkId);
  const myListing = liveListings.find((l) => l.datum.bondId === buyRes.bondId);
  let buyReceiptTx = "";
  if (myListing) {
    buyReceiptTx = await submitWithRetry("buyReceipt", async () => {
      const brRes = await buyReceipt(ctx, {
        settingsRef: settingsRes.ref,
        listingUtxo: myListing.utxo,
      });
      return brRes.built;
    });
    console.log("  [7b/7] Live receipt_swap BuyReceipt confirmed:", buyReceiptTx);
    await waitForTx(provider, buyReceiptTx);
  }

  const deployment: SandfluxDeployment & {
    demoToken: { policy: string; name: string; ticker: string };
    liveMarketId: string;
    liveBondId: string;
    liveVestingAddress: string;
    referenceScripts: {
      bondMarket: { txHash: string; outputIndex: number };
      receiptAuth: { txHash: string; outputIndex: number };
    };
    txs: Record<string, string>;
  } = {
    network: env.network,
    networkId: env.networkId,
    protocolSettings: settingsRes.deployment,
    settingsRef: settingsRes.ref,
    linearVestingHash: linearVestingHash(),
    receiptAuthHash,
    bondMarketHash: marketInfo.hash,
    bondMarketAddress: marketInfo.address,
    receiptSwapHash: swapInfo.hash,
    receiptSwapAddress: swapInfo.address,
    issuerWallet: {
      ...swRes.deployment,
      walletPolicyId: swRes.walletPolicyId,
      walletAddress: swRes.walletAddress,
      depositorHash: swRes.depositorHash,
      spenderHash: swRes.spenderHash,
    },
    demoToken: { policy: tokenPolicy, name: tokenNameHex, ticker: "sFLUX" },
    liveMarketId: marketRes.marketId,
    liveBondId: buyRes.bondId,
    liveVestingAddress: buyRes.vestingAddress,
    referenceScripts: {
      bondMarket: {
        txHash: mRefTx,
        outputIndex: marketScriptRefUtxo?.input.outputIndex ?? 0,
      },
      receiptAuth: {
        txHash: rRefTx,
        outputIndex: receiptAuthRefUtxo?.input.outputIndex ?? 0,
      },
    },
    txs: {
      settingsLaunch: settingsTx,
      receiptAuthRegister: regTx,
      bondMarketRefScript: mRefTx,
      receiptAuthRefScript: rRefTx,
      walletConfigLaunch: walletCfgTx,
      issuerSmartWalletMint: swTx,
      demoTokenMint: mintTx,
      createMarket: createMarketTx,
      buyBond: buyTx,
      listReceipt: listTx,
      ...(buyReceiptTx ? { buyReceipt: buyReceiptTx } : {}),
    },
  };

  const outPath = resolve("..", "deployments", `${env.network}.json`);
  saveDeployment(deployment, outPath);
  console.log(`Saved deployment manifest to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
