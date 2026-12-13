/**
 * Live Cardano Preprod chain reader using whichever external provider key is
 * supplied in `.env` (Blockfrost, Demeter, or public Koios).
 *
 * Queries BOTH the latest Preprod chain tip AND the live deployed Sandflux
 * Preprod contract UTxOs (`bond_market`, `smart_wallet`, `settings`,
 * `linear_vesting`, `receipt_swap`) to hydrate real on-chain balances and
 * Plutus inline datums directly from Cardano Preprod L1.
 */

export type ProviderStatus = {
  mode: "blockfrost" | "demeter" | "koios" | "readonly-demo";
  label: string;
  tipSlot: number | null;
  tipHeight: number | null;
  tipTimeMs: number | null;
  healthy: boolean;
  note: string;
};

export const PREPROD_ADDRESSES = {
  bondMarket:
    "addr_test1wrsq4tdasextg0rsx2qtmw9ef5kp0kt2saxn2rkj46r7fvc29lnvu",
  smartWallet:
    "addr_test1wrcv6v6ya4czny00nndwzppkjuzsxet7g0h8v2cd0g5etrcdj5856",
  settings:
    "addr_test1wpgt69s6g3e5v089nd9vjwkc3s3ffg3w52cuhlfe7v0jz0seseye0",
  liveVesting:
    "addr_test1zq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvd5kt2dtkqh5370ted9getlqhkyjl8ykqsqunqqc829kcsq79gw8z",
  receiptSwap:
    "addr_test1wpftjta69f6evj7l3yh7nc7snpgcvhqu006fzc02g9dd4pqk88eh0",
  sfluxPolicy: "afbc6832610c3707a019ad2f5538a8d4850e1d2ed561f83c8f995ed6",
  sfluxAssetName: "73464c5558",
  bondMarketPolicy: "e00aadbd864cb43c703280bdb8b94d2c17d96a874d350ed2ae87e4b3",
  liveMarketId: "51ecb66d6765e53a01ad21d2d28ae24c88b66ab28960f55818781a1d",
  smartWalletPolicy: "f0cd3344ed702991ef9cdae10436970503657e43ee762b0d7a29958f",
  depositorHash: "579ecabf10aff8ad7e87e46326ac992a54828521fc5c54770bc7b869",
} as const;

export type LivePreprodSnapshot = {
  syncedAtMs: number;
  providerLabel: string;
  verifiedUtxoCount: number;
  settings?: {
    txHash: string;
    feeBps: number;
    secondaryFeeBps: number;
    maxTxWindowMs: number;
    minVestingMs: number;
    paused: boolean;
  };
  market?: {
    txHash: string;
    txIndex: number;
    remainingCapacity: bigint;
    maxPayoutPerTx: bigint;
    minPrice: bigint;
    maxPrice: bigint;
    lastPrice: bigint;
    decayPerSec: bigint;
    bumpPerUnit: bigint;
    lastFillTimeMs: number;
    vestingDurationMs: number;
    recoveryGraceMs: number;
    marketCloseTimeMs: number;
  };
  smartWallet?: {
    txHash: string;
    txIndex: number;
    lovelaceBalance: bigint;
    totalRaisedLovelace?: bigint;
    fillCount?: number;
  };
  vesting?: {
    txHash: string;
    txIndex: number;
    lockedSflux: bigint;
    lovelaceBalance: bigint;
  };
  secondaryListingsCount: number;
};

type PlutusJson = {
  constructor?: number;
  fields?: PlutusJson[];
  int?: number | string;
  bytes?: string;
  map?: Array<{ k: PlutusJson; v: PlutusJson }>;
};

function asBigInt(node?: PlutusJson): bigint | null {
  if (!node || node.int === undefined) return null;
  try {
    return BigInt(node.int);
  } catch {
    return null;
  }
}

function asNumber(node?: PlutusJson): number | null {
  if (!node || node.int === undefined) return null;
  const n = Number(node.int);
  return Number.isFinite(n) ? n : null;
}

function parseSettingsDatum(val?: PlutusJson) {
  const current = val?.fields?.[0]?.fields;
  if (!current || current.length < 6) return undefined;
  const feeBps = asNumber(current[0]);
  const secondaryFeeBps = asNumber(current[1]);
  const maxTxWindowMs = asNumber(current[3]);
  const minVestingMs = asNumber(current[4]);
  const pausedCtor = current[5]?.constructor;
  if (
    feeBps === null ||
    secondaryFeeBps === null ||
    maxTxWindowMs === null ||
    minVestingMs === null
  ) {
    return undefined;
  }
  return {
    feeBps,
    secondaryFeeBps,
    maxTxWindowMs,
    minVestingMs,
    paused: pausedCtor === 1,
  };
}

function parseMarketDatum(val?: PlutusJson) {
  const f = val?.fields;
  if (!f || f.length < 16) return undefined;
  const remainingCapacity = asBigInt(f[5]);
  const maxPayoutPerTx = asBigInt(f[6]);
  const minPrice = asBigInt(f[7]);
  const maxPrice = asBigInt(f[8]);
  const lastPrice = asBigInt(f[9]);
  const decayPerSec = asBigInt(f[10]);
  const bumpPerUnit = asBigInt(f[11]);
  const lastFillTimeMs = asNumber(f[12]);
  const vestingDurationMs = asNumber(f[13]);
  const recoveryGraceMs = asNumber(f[14]);
  const marketCloseTimeMs = asNumber(f[15]);
  if (
    remainingCapacity === null ||
    maxPayoutPerTx === null ||
    minPrice === null ||
    maxPrice === null ||
    lastPrice === null ||
    decayPerSec === null ||
    bumpPerUnit === null ||
    lastFillTimeMs === null ||
    vestingDurationMs === null ||
    recoveryGraceMs === null ||
    marketCloseTimeMs === null
  ) {
    return undefined;
  }
  return {
    remainingCapacity,
    maxPayoutPerTx,
    minPrice,
    maxPrice,
    lastPrice,
    decayPerSec,
    bumpPerUnit,
    lastFillTimeMs,
    vestingDurationMs,
    recoveryGraceMs,
    marketCloseTimeMs,
  };
}

function parseSmartWalletDepositorDatum(val?: PlutusJson) {
  const depositorsMap = val?.fields?.[1]?.map;
  if (!Array.isArray(depositorsMap)) return undefined;
  const entry = depositorsMap.find(
    (e) => e?.k?.bytes === PREPROD_ADDRESSES.depositorHash,
  );
  const fields = entry?.v?.fields;
  if (!fields || fields.length < 2) return undefined;
  const totalRaisedLovelace = asBigInt(fields[0]);
  const fillCount = asNumber(fields[1]);
  if (totalRaisedLovelace === null || fillCount === null) return undefined;
  return { totalRaisedLovelace, fillCount };
}

export async function fetchPreprodTip(): Promise<ProviderStatus> {
  const bfKey = (import.meta.env.VITE_BLOCKFROST_API_KEY ?? "").trim();
  const demeterKey = (import.meta.env.VITE_DEMETER_API_KEY ?? "").trim();
  const koiosUrl = (
    import.meta.env.VITE_KOIOS_URL ?? "https://preprod.koios.rest/api/v1"
  ).trim();

  if (bfKey) {
    try {
      const res = await fetch(
        "https://cardano-preprod.blockfrost.io/api/v0/blocks/latest",
        { headers: { project_id: bfKey }, signal: AbortSignal.timeout(6000) },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const b = await res.json();
      return {
        mode: "blockfrost",
        label: "Blockfrost Preprod",
        tipSlot: Number(b.slot),
        tipHeight: Number(b.height),
        tipTimeMs: Number(b.time) * 1000,
        healthy: true,
        note: "Live Preprod indexer connected via Blockfrost.",
      };
    } catch (err) {
      return {
        mode: "blockfrost",
        label: "Blockfrost Preprod",
        tipSlot: null,
        tipHeight: null,
        tipTimeMs: null,
        healthy: false,
        note: `Blockfrost check failed (${err instanceof Error ? err.message : "error"}) — check VITE_BLOCKFROST_API_KEY.`,
      };
    }
  }

  if (demeterKey) {
    try {
      const res = await fetch(
        `https://${demeterKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0/blocks/latest`,
        { signal: AbortSignal.timeout(6000) },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const b = await res.json();
      return {
        mode: "demeter",
        label: "Demeter Preprod",
        tipSlot: Number(b.slot),
        tipHeight: Number(b.height),
        tipTimeMs: Number(b.time) * 1000,
        healthy: true,
        note: "Live Preprod indexer connected via Demeter.",
      };
    } catch (err) {
      return {
        mode: "demeter",
        label: "Demeter Preprod",
        tipSlot: null,
        tipHeight: null,
        tipTimeMs: null,
        healthy: false,
        note: `Demeter check failed (${err instanceof Error ? err.message : "error"}).`,
      };
    }
  }

  if (koiosUrl) {
    try {
      const res = await fetch(`${koiosUrl.replace(/\/$/, "")}/tip`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arr = await res.json();
      const tip = arr?.[0];
      if (tip) {
        return {
          mode: "koios",
          label: "Koios Preprod",
          tipSlot: Number(tip.abs_slot),
          tipHeight: Number(tip.block_no),
          tipTimeMs: Number(tip.block_time) * 1000,
          healthy: true,
          note: "Live Preprod L1 indexer connected via Koios public tier.",
        };
      }
    } catch {
      // Fall through cleanly to offline inspection mode
    }
  }

  return {
    mode: "readonly-demo",
    label: "Preprod Inspect Mode",
    tipSlot: null,
    tipHeight: null,
    tipTimeMs: null,
    healthy: true,
    note: "No external Preprod API key configured (see frontend/.env.example). Running deterministic SDA simulator seeded with Preprod deployment manifest.",
  };
}

async function fetchBlockfrostStyleState(
  baseUrl: string,
  headers: Record<string, string>,
  providerLabel: string,
): Promise<LivePreprodSnapshot | null> {
  type BfUtxo = {
    tx_hash: string;
    output_index: number;
    amount: Array<{ unit: string; quantity: string }>;
    data_hash?: string | null;
  };

  const fetchAddr = async (addr: string): Promise<BfUtxo[]> => {
    const res = await fetch(`${baseUrl}/addresses/${addr}/utxos`, {
      headers,
      signal: AbortSignal.timeout(7000),
    });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as BfUtxo[];
  };

  const fetchDatumJson = async (
    hash?: string | null,
  ): Promise<PlutusJson | undefined> => {
    if (!hash) return undefined;
    const res = await fetch(`${baseUrl}/scripts/datum/${hash}`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { json_value?: PlutusJson };
    return body.json_value;
  };

  const [marketUtxos, walletUtxos, settingsUtxos, vestingUtxos, swapUtxos] =
    await Promise.all([
      fetchAddr(PREPROD_ADDRESSES.bondMarket),
      fetchAddr(PREPROD_ADDRESSES.smartWallet),
      fetchAddr(PREPROD_ADDRESSES.settings),
      fetchAddr(PREPROD_ADDRESSES.liveVesting),
      fetchAddr(PREPROD_ADDRESSES.receiptSwap),
    ]);

  const sfluxUnit = `${PREPROD_ADDRESSES.sfluxPolicy}${PREPROD_ADDRESSES.sfluxAssetName}`;
  const marketNft = `${PREPROD_ADDRESSES.bondMarketPolicy}${PREPROD_ADDRESSES.liveMarketId}`;
  const walletNft = `${PREPROD_ADDRESSES.smartWalletPolicy}77616c6c6574`;

  const mUtxo =
    marketUtxos.find((u) => u.amount.some((a) => a.unit === marketNft)) ??
    marketUtxos[0];
  const wUtxo =
    walletUtxos.find((u) => u.amount.some((a) => a.unit === walletNft)) ??
    walletUtxos[0];
  const sUtxo = settingsUtxos[0];
  const vUtxo = vestingUtxos[0];

  const [mDatumJson, wDatumJson, sDatumJson] = await Promise.all([
    fetchDatumJson(mUtxo?.data_hash),
    fetchDatumJson(wUtxo?.data_hash),
    fetchDatumJson(sUtxo?.data_hash),
  ]);

  const parsedSettings = parseSettingsDatum(sDatumJson);
  const parsedMarket = parseMarketDatum(mDatumJson);
  const parsedDepositor = parseSmartWalletDepositorDatum(wDatumJson);

  const verifiedUtxoCount =
    (mUtxo ? 1 : 0) +
    (wUtxo ? 1 : 0) +
    (sUtxo ? 1 : 0) +
    (vUtxo ? 1 : 0) +
    swapUtxos.length;

  if (verifiedUtxoCount === 0) return null;

  return {
    syncedAtMs: Date.now(),
    providerLabel,
    verifiedUtxoCount,
    settings:
      sUtxo && parsedSettings
        ? { txHash: sUtxo.tx_hash, ...parsedSettings }
        : undefined,
    market:
      mUtxo && parsedMarket
        ? {
            txHash: mUtxo.tx_hash,
            txIndex: mUtxo.output_index,
            ...parsedMarket,
          }
        : undefined,
    smartWallet: wUtxo
      ? {
          txHash: wUtxo.tx_hash,
          txIndex: wUtxo.output_index,
          lovelaceBalance: BigInt(
            wUtxo.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0",
          ),
          ...(parsedDepositor ?? {}),
        }
      : undefined,
    vesting: vUtxo
      ? {
          txHash: vUtxo.tx_hash,
          txIndex: vUtxo.output_index,
          lockedSflux: BigInt(
            vUtxo.amount.find((a) => a.unit === sfluxUnit)?.quantity ?? "0",
          ),
          lovelaceBalance: BigInt(
            vUtxo.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0",
          ),
        }
      : undefined,
    secondaryListingsCount: swapUtxos.length,
  };
}

async function fetchKoiosState(
  koiosBase: string,
): Promise<LivePreprodSnapshot | null> {
  type KoiosUtxo = {
    tx_hash: string;
    tx_index: number;
    address: string;
    value: string;
    inline_datum?: { bytes?: string; value?: PlutusJson } | null;
    asset_list?: Array<{
      policy_id: string;
      asset_name: string;
      quantity: string;
    }>;
  };

  const res = await fetch(`${koiosBase.replace(/\/$/, "")}/address_utxos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      _addresses: [
        PREPROD_ADDRESSES.bondMarket,
        PREPROD_ADDRESSES.smartWallet,
        PREPROD_ADDRESSES.settings,
        PREPROD_ADDRESSES.liveVesting,
        PREPROD_ADDRESSES.receiptSwap,
      ],
      _extended: true,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const utxos = (await res.json()) as KoiosUtxo[];
  if (!Array.isArray(utxos) || utxos.length === 0) return null;

  const sUtxo = utxos.find((u) => u.address === PREPROD_ADDRESSES.settings);
  const mUtxo = utxos.find(
    (u) =>
      u.address === PREPROD_ADDRESSES.bondMarket &&
      u.asset_list?.some(
        (a) =>
          a.policy_id === PREPROD_ADDRESSES.bondMarketPolicy &&
          a.asset_name === PREPROD_ADDRESSES.liveMarketId,
      ),
  );
  const wUtxo = utxos.find((u) => u.address === PREPROD_ADDRESSES.smartWallet);
  const vUtxo = utxos.find((u) => u.address === PREPROD_ADDRESSES.liveVesting);
  const swapUtxos = utxos.filter(
    (u) => u.address === PREPROD_ADDRESSES.receiptSwap,
  );

  const parsedSettings = parseSettingsDatum(sUtxo?.inline_datum?.value);
  const parsedMarket = parseMarketDatum(mUtxo?.inline_datum?.value);
  const parsedDepositor = parseSmartWalletDepositorDatum(
    wUtxo?.inline_datum?.value,
  );

  const lockedSfluxStr =
    vUtxo?.asset_list?.find(
      (a) =>
        a.policy_id === PREPROD_ADDRESSES.sfluxPolicy &&
        a.asset_name === PREPROD_ADDRESSES.sfluxAssetName,
    )?.quantity ?? "0";

  return {
    syncedAtMs: Date.now(),
    providerLabel: "Koios Preprod",
    verifiedUtxoCount: utxos.length,
    settings:
      sUtxo && parsedSettings
        ? { txHash: sUtxo.tx_hash, ...parsedSettings }
        : undefined,
    market:
      mUtxo && parsedMarket
        ? {
            txHash: mUtxo.tx_hash,
            txIndex: mUtxo.tx_index,
            ...parsedMarket,
          }
        : undefined,
    smartWallet: wUtxo
      ? {
          txHash: wUtxo.tx_hash,
          txIndex: wUtxo.tx_index,
          lovelaceBalance: BigInt(wUtxo.value || "0"),
          ...(parsedDepositor ?? {}),
        }
      : undefined,
    vesting: vUtxo
      ? {
          txHash: vUtxo.tx_hash,
          txIndex: vUtxo.tx_index,
          lockedSflux: BigInt(lockedSfluxStr),
          lovelaceBalance: BigInt(vUtxo.value || "0"),
        }
      : undefined,
    secondaryListingsCount: swapUtxos.length,
  };
}

/**
 * Fetches live Cardano Preprod UTxO state and Plutus inline datums from the
 * active external provider (Blockfrost -> Demeter -> Koios). Degrades cleanly
 * to `null` if offline or blocked by CORS/rate limits.
 */
export async function fetchPreprodProtocolState(): Promise<LivePreprodSnapshot | null> {
  const bfKey = (import.meta.env.VITE_BLOCKFROST_API_KEY ?? "").trim();
  const demeterKey = (import.meta.env.VITE_DEMETER_API_KEY ?? "").trim();
  const koiosUrl = (
    import.meta.env.VITE_KOIOS_URL ?? "https://preprod.koios.rest/api/v1"
  ).trim();

  if (bfKey) {
    try {
      const snap = await fetchBlockfrostStyleState(
        "https://cardano-preprod.blockfrost.io/api/v0",
        { project_id: bfKey },
        "Blockfrost Preprod",
      );
      if (snap) return snap;
    } catch {
      // Fall through to Koios backup
    }
  }

  if (demeterKey) {
    try {
      const snap = await fetchBlockfrostStyleState(
        `https://${demeterKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`,
        {},
        "Demeter Preprod",
      );
      if (snap) return snap;
    } catch {
      // Fall through to Koios backup
    }
  }

  if (koiosUrl) {
    try {
      return await fetchKoiosState(koiosUrl);
    } catch {
      return null;
    }
  }

  return null;
}
