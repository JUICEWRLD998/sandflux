/**
 * Node-only helpers: environment loading, provider creation (Yaci DevKit /
 * Blockfrost / Demeter / Koios-compatible Blockfrost), network slot clock
 * resolution, transaction polling, and deployment persistence.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  type BuiltTx,
  customNetwork,
  MeshWallet,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { chainTime } from "./protocol.js";
import type { SandfluxDeployment, SandfluxProvider } from "./types.js";

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type NetworkName = keyof typeof NETWORK_IDS;

const demeterUrl = (network: NetworkName, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; keyOrUrl: string };

export type SandfluxEnv = {
  network: NetworkName;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
};

export type EnvResult =
  | { ok: true; env: SandfluxEnv }
  | { ok: false; missing: string[] };

export function loadEnv(
  envFiles = ["../.env", ".env.local", ".env"],
): EnvResult {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }

  const network = (process.env.CARDANO_NETWORK ?? "preprod") as NetworkName;
  const mnemonicRaw = process.env.MNEMONIC ?? "";
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();

  const missing: string[] = [];
  if (!(network in NETWORK_IDS)) {
    missing.push("CARDANO_NETWORK (preview|preprod|mainnet)");
  }

  let provider: ProviderConfig;
  if (indexerUrl) {
    const adminUrl = (process.env.YACI_ADMIN_URL ?? "").trim();
    provider = { kind: "yaci", url: indexerUrl, adminUrl: adminUrl || undefined };
  } else {
    const blockfrostKey = (process.env.BLOCKFROST_API_KEY ?? "").trim();
    const demeterKey = (process.env.DEMETER_API_KEY ?? "").trim();
    if (blockfrostKey) {
      provider = { kind: "blockfrost", keyOrUrl: blockfrostKey };
    } else if (demeterKey) {
      provider = {
        kind: "blockfrost",
        keyOrUrl: demeterUrl(network in NETWORK_IDS ? network : "preprod", demeterKey),
      };
    } else {
      missing.push(
        "BLOCKFROST_API_KEY or DEMETER_API_KEY (or start a local devnet: INDEXER_URL)",
      );
      provider = { kind: "blockfrost", keyOrUrl: "" };
    }
  }

  if (!mnemonicRaw.trim()) missing.push("MNEMONIC");
  if (missing.length > 0) return { ok: false, missing };

  return {
    ok: true,
    env: {
      network,
      networkId: NETWORK_IDS[network],
      provider,
      mnemonic: mnemonicRaw.trim().split(/\s+/),
    },
  };
}

export function createProvider(config: ProviderConfig): BlockfrostProvider | YaciProvider {
  if (config.kind === "yaci") {
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  return new BlockfrostProvider(config.keyOrUrl);
}

export async function resolveNetwork(
  env: SandfluxEnv,
  provider: SandfluxProvider,
): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) {
      slotLengthMs = Number(genesis.slot_length) * 1000;
    }
    if (Number(genesis?.epoch_length) > 0) {
      epochLength = Number(genesis.epoch_length);
    }
    if (Number.isSafeInteger(genesis?.network_magic)) {
      magic = genesis.network_magic;
    }
  } catch {
    // Yaci Store may omit /genesis; keep 1s devnet default.
  }

  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("Devnet returned no latest block to derive slot timing");
  }
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

export async function createWalletFromMnemonic(
  words: string[],
  provider: SandfluxProvider,
  networkId: 0 | 1 = 0,
): Promise<MeshWallet> {
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

export async function signAndSubmit(built: BuiltTx): Promise<string> {
  await built.sign();
  await built.submit();
  return built.txHash;
}

export async function waitForTx(
  provider: SandfluxProvider,
  txHash: string,
  timeoutMs = 120_000,
  pollMs = 2_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const info = await provider.fetchTxInfo(txHash);
      if (info && info.hash === txHash) return;
    } catch {
      // Not indexed yet
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`Timed out waiting for tx ${txHash} to confirm`);
}

export async function waitUntil(
  provider: SandfluxProvider,
  targetMs: number,
  timeoutMs = 180_000,
  pollMs = 2_000,
): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const now = await chainTime(provider);
    if (now >= targetMs) return now;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`Timed out waiting for chain time to reach ${targetMs}`);
}

export function loadDeployment(path: string): SandfluxDeployment | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as SandfluxDeployment;
}

export function saveDeployment(
  deployment: SandfluxDeployment,
  path: string,
): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(deployment, null, 2)}\n`);
}
