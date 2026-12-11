/**
 * Minimal, zero-bloat CIP-30 wallet connector for Eternl, Lace, Nami, Vespr,
 * Flint, and Yoroi on Cardano Preprod. Detects Mainnet mismatch immediately.
 */

export type Cip30Api = {
  getNetworkId(): Promise<number>;
  getBalance(): Promise<string>;
  getChangeAddress(): Promise<string>;
  getUsedAddresses(): Promise<string[]>;
  getUtxos(): Promise<string[] | undefined>;
};

export type Cip30Provider = {
  name: string;
  icon: string;
  apiVersion: string;
  enable(): Promise<Cip30Api>;
  isEnabled(): Promise<boolean>;
};

export type WalletState = {
  connected: boolean;
  walletId: string | null;
  walletName: string | null;
  networkId: number | null; // 0 = Testnet/Preprod, 1 = Mainnet
  isMainnetMismatch: boolean;
  addressHex: string | null;
  utxoCount: number;
  error: string | null;
};

declare global {
  interface Window {
    cardano?: Record<string, Cip30Provider>;
  }
}

const KNOWN_WALLETS = ["eternl", "lace", "nami", "vespr", "flint", "yoroi", "gerowallet"];

export function detectInstalledWallets(): Array<{ id: string; name: string }> {
  if (typeof window === "undefined" || !window.cardano) return [];
  const found: Array<{ id: string; name: string }> = [];
  for (const id of KNOWN_WALLETS) {
    const p = window.cardano[id];
    if (p && typeof p.enable === "function") {
      found.push({ id, name: p.name || id });
    }
  }
  return found;
}

export async function connectCip30Wallet(walletId: string): Promise<WalletState> {
  const provider = window.cardano?.[walletId];
  if (!provider) {
    throw new Error(`Wallet "${walletId}" is not installed in this browser.`);
  }
  const api = await provider.enable();
  const [networkId, addressHex, utxos] = await Promise.all([
    api.getNetworkId(),
    api.getChangeAddress(),
    api.getUtxos().catch(() => []),
  ]);
  return {
    connected: true,
    walletId,
    walletName: provider.name || walletId,
    networkId,
    isMainnetMismatch: networkId === 1,
    addressHex,
    utxoCount: utxos?.length ?? 0,
    error: null,
  };
}
