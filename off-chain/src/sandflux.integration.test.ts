/**
 * Full 8-scenario Yaci DevKit End-to-End Integration Suite for Sandflux.
 *
 * Composes THREE unmodified ContractsLibrary v0.2.0 contracts (`settings`,
 * `smart_wallet`, `linear_vesting`) with all 4 custom Sandflux Aiken validators
 * (`receipt_auth`, `bond_market`, `receipt_swap`, `bond_proceeds_depositor`)
 * against a live local Cardano devnet.
 *
 * Gated identically to the cardano-init contract: runs whenever INDEXER_URL is
 * set and the blueprint has been built (or fails if CARDANO_INIT_REQUIRE_DEVNET=1).
 */

import { existsSync } from "node:fs";
import { config as loadDotenv } from "dotenv";
import {
  ForgeScript,
  MeshWallet,
  mint,
  output,
  stringToHex,
  TxBuilder,
  YaciProvider,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  ADA_ASSET,
  applyProtocolSettings,
  buildCrossNftClaimAttack,
  buildSpoofedVestingAttack,
  buildUnderpaidBondAttack,
  buyBond,
  buyReceipt,
  claimBond,
  createBondMarket,
  fetchBondMarkets,
  fetchBondVestingUtxo,
  fetchListings,
  fetchProtocolSettings,
  fetchSmartWallet,
  getBondMarketInfo,
  getReceiptSwapInfo,
  hasBundledBlueprint,
  launchIssuerSmartWallet,
  launchIssuerWalletConfig,
  launchProtocolSettings,
  listReceipt,
  paymentKeyHashOf,
  proposeProtocolSettings,
  publishReferenceScript,
  receiptAuthScript,
  registerReceiptAuth,
  spendFromIssuerSmartWallet,
  type ProtocolSettings,
  type SandfluxContext,
} from "./index.js";
import { resolveNetwork, signAndSubmit, waitForTx, waitUntil } from "./node.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet =
  (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Sandflux E2E on Yaci DevKit", () => {
    it("must have bundled blueprint under CARDANO_INIT_REQUIRE_DEVNET", () => {
      throw new Error("Devnet is live but blueprint is missing — run `just build`.");
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  tries = 60,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("Timed out waiting for devnet state");
}

async function createFundedWallet(
  provider: YaciProvider,
  topupsAda: string[],
): Promise<{ wallet: MeshWallet; address: string; words: string[] }> {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  for (const ada of topupsAda) {
    await provider.addressTopup(address, ada);
  }
  await poll(
    () => provider.fetchAddressUTxOs(address),
    (utxos) => utxos.length >= topupsAda.length,
  );
  return { wallet, address, words };
}

(canRun ? describe : describe.skip)("Sandflux E2E on Yaci DevKit", () => {
  it("runs full 8-scenario POL bonding, liquid vesting, secondary OTC, governance & adversarial suite", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);

    // 3 distinct actors: Issuer/Admin, Alice (Primary Buyer), Bob (Secondary Buyer)
    const issuer = await createFundedWallet(provider, ["10", "5000", "5000"]);
    const alice = await createFundedWallet(provider, ["10", "5000", "5000"]);
    const bob = await createFundedWallet(provider, ["10", "5000", "5000"]);
    const treasury = await createFundedWallet(provider, ["10"]);

    const network = await resolveNetwork(
      {
        network: "preprod",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: issuer.words,
      },
      provider,
    );

    const issuerCtx: SandfluxContext = {
      provider,
      wallet: issuer.wallet,
      network,
      networkId: 0,
    };
    const aliceCtx: SandfluxContext = {
      provider,
      wallet: alice.wallet,
      network,
      networkId: 0,
    };
    const bobCtx: SandfluxContext = {
      provider,
      wallet: bob.wallet,
      network,
      networkId: 0,
    };

    const issuerPkh = paymentKeyHashOf(issuer.address);

    // ------------------------------------------------------------------
    // Scenario 1: Deploy Protocol Settings + Register receipt_auth + Launch Issuer Smart Wallet
    // ------------------------------------------------------------------
    const initialSettings: ProtocolSettings = {
      feeBps: 250, // 2.5%
      secondaryFeeBps: 50, // 0.5%
      feeTreasury: treasury.address,
      maxTxWindowMs: 300_000,
      minVestingMs: 10_000,
      paused: false,
    };
    const settingsLaunch = await launchProtocolSettings(
      issuerCtx,
      initialSettings,
      0,
    );
    await waitForTx(provider, await signAndSubmit(settingsLaunch.built));
    const settingsRef = settingsLaunch.ref;
    const marketInfo = getBondMarketInfo(settingsRef, 0);

    // Register receipt_auth withdraw-0 stake script once on-chain
    const regTx = await registerReceiptAuth(issuerCtx);
    await waitForTx(provider, await signAndSubmit(regTx));

    // Publish CIP-33 reference scripts (bond_market + receipt_auth) to treasury holder
    // so atomic 4-contract BuyBond stays well under Cardano's 16 KB tx size limit!
    const marketRefRes = await publishReferenceScript(
      issuerCtx,
      marketInfo.script,
      treasury.address,
    );
    const marketRefTxHash = await signAndSubmit(marketRefRes.built);
    await waitForTx(provider, marketRefTxHash);

    const receiptRefRes = await publishReferenceScript(
      issuerCtx,
      receiptAuthScript(),
      treasury.address,
    );
    const receiptRefTxHash = await signAndSubmit(receiptRefRes.built);
    await waitForTx(provider, receiptRefTxHash);

    const refHolderUtxos = await provider.fetchAddressUTxOs(treasury.address);
    const marketScriptRefUtxo = refHolderUtxos.find(
      (u) => u.input.txHash === marketRefTxHash && Boolean(u.output.scriptRef),
    );
    const receiptAuthRefUtxo = refHolderUtxos.find(
      (u) => u.input.txHash === receiptRefTxHash && Boolean(u.output.scriptRef),
    );
    expect(marketScriptRefUtxo, "CIP-33 bond_market ref script UTxO").toBeDefined();
    expect(receiptAuthRefUtxo, "CIP-33 receipt_auth ref script UTxO").toBeDefined();

    // Launch issuer's ContractsLibrary smart_wallet with period-limit spender + bond_proceeds_depositor!
    const walletCfg = await launchIssuerWalletConfig(issuerCtx, [issuerPkh], 1, 0);
    await waitForTx(provider, await signAndSubmit(walletCfg.built));

    const issuerWallet = await launchIssuerSmartWallet(issuerCtx, {
      walletSettingsDeployment: walletCfg.settingsDeployment,
      bondMarketHash: marketInfo.hash,
      members: [issuerPkh],
      threshold: 1,
      periodIntervalMs: 600_000,
      periodMaxSpendLovelace: 200_000_000, // 200 ADA cap per period
      quoteAsset: ADA_ASSET,
    });
    await waitForTx(provider, await signAndSubmit(issuerWallet.built));

    // Mint 10,000 demo project tokens ("ACME") for issuer to fund the POL bond market
    const acmeNativeScript = ForgeScript.withOneSignature(issuer.address);
    const acmePolicy = await issuer.wallet.getPolicyId?.() ?? "";
    // Derive native script policy via TxBuilder mint.native
    const acmeNameHex = stringToHex("ACME");
    const mintBuilder = new TxBuilder({ network, provider });
    const mintAcmeTx = await mintBuilder.build(
      [
        mint.native({
          script: acmeNativeScript,
          assets: { [acmeNameHex]: 10_000n },
        }),
        output({
          address: issuer.address,
          value: [
            { unit: "lovelace", quantity: "2000000" },
          ],
        }),
      ],
      { payer: issuer.wallet },
    );
    await waitForTx(provider, await signAndSubmit(mintAcmeTx));

    const issuerUtxos = await provider.fetchAddressUTxOs(issuer.address);
    const acmeUnit = issuerUtxos
      .flatMap((u) => u.output.amount)
      .find((a) => a.unit.endsWith(acmeNameHex))?.unit;
    expect(acmeUnit, "Minted ACME project token must exist in issuer wallet").toBeDefined();
    const payoutPolicy = acmeUnit!.slice(0, 56);
    void acmePolicy;

    // ------------------------------------------------------------------
    // Scenario 2: Launch POL Bond Market (100% capacity locked upfront on-chain)
    // ------------------------------------------------------------------
    const createRes = await createBondMarket(issuerCtx, {
      settingsRef,
      treasury: {
        kind: "smartWallet",
        policy: issuerWallet.walletPolicyId,
        name: issuerWallet.deployment.walletTokenName,
      },
      payoutAsset: { policy: payoutPolicy, name: acmeNameHex },
      quoteAsset: ADA_ASSET,
      capacity: 1_000n,
      maxPayoutPerTx: 500n,
      minPrice: 500_000_000_000n, // 0.5 ADA / ACME
      maxPrice: 2_000_000_000_000n, // 2.0 ADA / ACME
      initialPrice: 1_000_000_000_000n, // 1.0 ADA / ACME
      decayPerSec: 1_000_000_000n,
      bumpPerUnit: 2_000_000_000n,
      vestingDurationMs: 20_000, // 20s vesting for crisp devnet partial + full claim test
      recoveryGraceMs: 600_000,
      marketDurationMs: 3_600_000,
    });
    await waitForTx(provider, await signAndSubmit(createRes.built));

    const markets = await fetchBondMarkets(provider, marketInfo.address, 0);
    expect(markets.length).toBe(1);

    // ------------------------------------------------------------------
    // Scenario 3: Alice executes HEADLINE ATOMIC 4-CONTRACT `BuyBond`!
    // ------------------------------------------------------------------
    const buyRes = await buyBond(aliceCtx, {
      settingsRef,
      marketUtxo: markets[0].utxo,
      payoutQty: 100n,
      issuerWalletDeployment: issuerWallet.deployment,
      marketScriptRefUtxo,
      receiptAuthRefUtxo,
      windowMs: 15_000,
    });
    const buyTxHash = await signAndSubmit(buyRes.built);
    await waitForTx(provider, buyTxHash);

    // Verify smart_wallet proceeds counter updated on-chain by bond_proceeds_depositor!
    const swAfterBuy = await fetchSmartWallet(
      provider,
      issuerWallet.walletAddress,
      issuerWallet.walletPolicyId,
      issuerWallet.deployment.walletTokenName,
      issuerWallet.depositorHash,
    );
    expect(swAfterBuy.proceeds?.fillCount).toBe(1n);
    expect(swAfterBuy.proceeds?.totalRaised).toBe(buyRes.quote.issuerNet);

    // Verify market price bumped & remaining_capacity decreased to 900
    const marketsAfterBuy = await fetchBondMarkets(provider, marketInfo.address, 0);
    expect(marketsAfterBuy[0].datum.remainingCapacity).toBe(900n);
    expect(marketsAfterBuy[0].datum.lastPrice).toBe(buyRes.quote.nextPrice);

    // ------------------------------------------------------------------
    // Scenario 4: Partial `ClaimBond` by Alice via unmodified linear_vesting + receipt_auth withdraw-0
    // ------------------------------------------------------------------
    const midVestTime = buyRes.quote.vestingStart + 8_000;
    await waitUntil(provider, midVestTime);

    const vestingBeforeClaim = await fetchBondVestingUtxo(
      provider,
      buyRes.bondId,
      0,
    );
    expect(vestingBeforeClaim).not.toBeNull();

    const partialClaimTx = await claimBond(aliceCtx, {
      bondId: buyRes.bondId,
      vestingUtxo: vestingBeforeClaim!.utxo,
      vestingDatum: vestingBeforeClaim!.datum,
    });
    await waitForTx(provider, await signAndSubmit(partialClaimTx));

    // Vesting UTxO must still exist with same stake credential (partial claim!)
    const vestingAfterPartial = await fetchBondVestingUtxo(
      provider,
      buyRes.bondId,
      0,
    );
    expect(vestingAfterPartial).not.toBeNull();

    // ------------------------------------------------------------------
    // Scenario 5: Secondary OTC `ListReceipt` (Alice) + `BuyReceipt` (Bob, 0.5% fee)
    // ------------------------------------------------------------------
    const listRes = await listReceipt(aliceCtx, {
      settingsRef,
      bondId: buyRes.bondId,
      askAsset: ADA_ASSET,
      askAmount: 50_000_000n, // 50 ADA
    });
    await waitForTx(provider, await signAndSubmit(listRes.built));

    const swapInfo = getReceiptSwapInfo(settingsRef, 0);
    const listings = await fetchListings(provider, swapInfo.address, 0);
    expect(listings.length).toBe(1);

    const buyReceiptRes = await buyReceipt(bobCtx, {
      settingsRef,
      listingUtxo: listings[0].utxo,
    });
    expect(buyReceiptRes.fee).toBe(250_000n); // 0.5% of 50 ADA
    await waitForTx(provider, await signAndSubmit(buyReceiptRes.built));

    // ------------------------------------------------------------------
    // Scenario 6: Bob executes FULL `ClaimBond` on Alice's ORIGINAL linear_vesting UTxO + burns NFT!
    // ------------------------------------------------------------------
    await waitUntil(provider, buyRes.quote.vestingEnd + 2_000);
    const vestingForBob = await fetchBondVestingUtxo(provider, buyRes.bondId, 0);
    expect(vestingForBob).not.toBeNull();

    // Scenario 7a (Adversarial S5): Alice (who SOLD the NFT!) tries to claim Bob's vesting -> MUST REJECT!
    await expect(
      buildCrossNftClaimAttack(
        aliceCtx,
        vestingForBob!.utxo,
        vestingForBob!.datum,
      ),
    ).rejects.toThrow();

    // Bob (true NFT holder) claims 100% of remaining vested tokens and burns Receipt NFT!
    const bobClaimTx = await claimBond(bobCtx, {
      bondId: buyRes.bondId,
      vestingUtxo: vestingForBob!.utxo,
      vestingDatum: vestingForBob!.datum,
      burnReceiptOnFullClaim: true,
    });
    await waitForTx(provider, await signAndSubmit(bobClaimTx));
    expect(await fetchBondVestingUtxo(provider, buyRes.bondId, 0)).toBeNull();

    // ------------------------------------------------------------------
    // Scenario 7b: Live Adversarial Attacks on Bond Market (S3 underpay + S2 spoofed vesting)
    // ------------------------------------------------------------------
    await expect(
      buildUnderpaidBondAttack(aliceCtx, settingsRef, marketsAfterBuy[0].utxo, 50n),
    ).rejects.toThrow();
    await expect(
      buildSpoofedVestingAttack(aliceCtx, settingsRef, marketsAfterBuy[0].utxo, 50n),
    ).rejects.toThrow();

    // ------------------------------------------------------------------
    // Scenario 8: Timelocked Governance (`Propose` -> `Apply` pause) + `smart_wallet` Spend
    // ------------------------------------------------------------------
    const proposeRes = await proposeProtocolSettings(
      issuerCtx,
      settingsLaunch.deployment,
      { ...initialSettings, paused: true },
      { ttlMs: 15_000 },
    );
    await waitForTx(provider, await signAndSubmit(proposeRes.built));
    await waitUntil(provider, proposeRes.applyAfter + 2_000);
    const applyTx = await applyProtocolSettings(
      issuerCtx,
      settingsLaunch.deployment,
    );
    await waitForTx(provider, await signAndSubmit(applyTx));
    const updatedSettings = await fetchProtocolSettings(provider, settingsRef, 0);
    expect(updatedSettings.current.paused).toBe(true);

    // Spend 10 ADA from issuer's governed POL smart_wallet (within 200 ADA period limit!)
    const swSpendTx = await spendFromIssuerSmartWallet(issuerCtx, {
      deployment: issuerWallet.deployment,
      bondMarketHash: marketInfo.hash,
      payoutAddress: issuer.address,
      payoutLovelace: 10_000_000n,
      signers: [issuerPkh],
    });
    await waitForTx(provider, await signAndSubmit(swSpendTx));
  }, 600_000);
});
