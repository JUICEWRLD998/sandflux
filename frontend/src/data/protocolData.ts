/**
 * Coherent protocol state & verified blueprint manifest for Sandflux Preprod.
 * All script hashes match compiled `blueprint/plutus.json` and
 * `@contracts-library/meshjs` v0.2.0 verbatim.
 */

export type MarketItem = {
  id: string;
  marketIdHex: string;
  protocolName: string;
  payoutTicker: string;
  quoteTicker: string;
  spotRefAda: number; // Reference spot price in ADA for discount comparison
  totalCapacity: bigint;
  remainingCapacity: bigint;
  maxPayoutPerTx: bigint;
  minPrice: bigint; // scaled by 1e12 (1 ADA = 1_000_000_000_000)
  maxPrice: bigint;
  lastPrice: bigint;
  decayPerSec: bigint;
  bumpPerUnit: bigint;
  lastFillTimeMs: number;
  vestingDurationMs: number;
  recoveryGraceMs: number;
  marketCloseTimeMs: number;
  treasuryWalletName: string;
  treasuryPolicyId: string;
  treasuryMofN: string;
  treasuryPeriodCapAda: number;
  treasuryPeriodSpentAda: number;
  treasuryTotalRaisedLovelace: bigint;
  treasuryFillCount: number;
  recentFills: Array<{
    timeOffsetSec: number;
    priceAda: number;
    payoutQty: number;
    txHash: string;
    isOnChain: boolean;
  }>;
};

export type ReceiptBond = {
  bondId: string;
  ticker: string;
  protocolName: string;
  totalQty: bigint;
  claimedQty: bigint;
  startTimeMs: number;
  endTimeMs: number;
  recoveryTimeMs: number;
  paidAda: number;
  ownerLabel: string;
  listedOnSecondary: boolean;
  vestingAddress: string;
  isOnChain: boolean;
};

export type SecondaryListing = {
  listingId: string;
  bondId: string;
  ticker: string;
  protocolName: string;
  remainingVestingQty: bigint;
  totalQty: bigint;
  startTimeMs: number;
  endTimeMs: number;
  askLovelace: bigint;
  spotRefAda: number;
  sellerLabel: string;
  isOwnListing: boolean;
};

export type AttackScenario = {
  id: string;
  code: string;
  title: string;
  validator: string;
  endpoint: string;
  description: string;
  mutationDiff: string[];
  expectedTrace: string[];
  exUnits: { mem: number; cpu: number };
};

export const CONTRACTS_MANIFEST = {
  network: "Cardano Preprod (networkId = 0)",
  compiler: "Aiken v1.1.24 (Plutus V3)",
  contractsLibraryVersion: "@contracts-library/meshjs v0.2.0 / contracts-library-aiken v0.1.0",
  validators: [
    {
      name: "bond_market",
      source: "Sandflux (Custom)",
      endpoints: "mint, spend",
      sizeBytes: 6179,
      blueprintHash: "e00aadbd864cb43c703280bdb8b94d2c17d96a874d350ed2ae87e4b3",
      role: "Oracle-free Sequential Dutch Auction POL bond markets (Preprod addr_test1wrsq...lnvu)",
    },
    {
      name: "receipt_auth",
      source: "Sandflux (Custom)",
      endpoints: "mint, withdraw, publish",
      sizeBytes: 2332,
      blueprintHash: "d26029a7b4bde57ca583c4adcf330a43f529217da9a8d873991aea03",
      role: "Liquid Vesting Receipt NFTs + withdraw-0 beneficiary auth (registered on Preprod)",
    },
    {
      name: "receipt_swap",
      source: "Sandflux (Custom)",
      endpoints: "spend",
      sizeBytes: 2337,
      blueprintHash: "52b92fba2a75964bdf892fe9e3d09851865c1c7bf49161ea415ada84",
      role: "Trustless secondary OTC orderbook (Preprod addr_test1wpft...8eh0)",
    },
    {
      name: "bond_proceeds_depositor",
      source: "Sandflux (Custom Hook)",
      endpoints: "withdraw, publish",
      sizeBytes: 2319,
      blueprintHash: "579ecabf10aff8ad7e87e46326ac992a54828521fc5c54770bc7b869",
      role: "Stateful smart_wallet depositor tracking { total_raised, fill_count }",
    },
    {
      name: "linear_vesting",
      source: "ContractsLibrary v0.2.0 (Unmodified)",
      endpoints: "spend",
      sizeBytes: 1883,
      blueprintHash: "22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1",
      role: "Per-bond zero-contention linear token vesting schedule",
    },
    {
      name: "smart_wallet",
      source: "ContractsLibrary v0.2.0 (Unmodified)",
      endpoints: "mint, spend",
      sizeBytes: 4120,
      blueprintHash: "f0cd3344ed702991ef9cdae10436970503657e43ee762b0d7a29958f",
      role: "Governed issuer POL treasury (Preprod addr_test1wrcv...5856)",
    },
    {
      name: "lovelace_spending_period_limit",
      source: "ContractsLibrary v0.2.0 (Unmodified)",
      endpoints: "withdraw, publish",
      sizeBytes: 2140,
      blueprintHash: "7d402047d952ffc277a90a23053155cef3da368c2d9f9241ac9c78c4",
      role: "Registered smart_wallet spender enforcing periodic ADA spend caps",
    },
    {
      name: "settings",
      source: "ContractsLibrary v0.2.0 (Unmodified)",
      endpoints: "mint, spend",
      sizeBytes: 2890,
      blueprintHash: "50bd161a4473463ce59b4ac93ad88c2294a22ea2b1cbfd39f31f213e",
      role: "Timelocked ProtocolSettings governance (Preprod addr_test1wpgt...eye0)",
    },
  ],
};

export function createInitialMarkets(nowMs: number): MarketItem[] {
  return [
    {
      id: "sflux-ada-pol",
      marketIdHex: "51ecb66d6765e53a01ad21d2d28ae24c88b66ab28960f55818781a1d",
      protocolName: "Sandflux Genesis Treasury (Live Preprod)",
      payoutTicker: "sFLUX",
      quoteTicker: "ADA",
      spotRefAda: 0.92,
      totalCapacity: 50_000n,
      remainingCapacity: 49_950n,
      maxPayoutPerTx: 5_000n,
      minPrice: 400_000_000_000n, // 0.4000 ADA
      maxPrice: 1_500_000_000_000n, // 1.5000 ADA
      lastPrice: 842_400_000_000n, // 0.8424 ADA (exact live Preprod post-fill bump)
      decayPerSec: 200_000_000n,
      bumpPerUnit: 1_000_000_000n,
      lastFillTimeMs: nowMs - 120_000,
      vestingDurationMs: 300_000,
      recoveryGraceMs: 86_400_000,
      marketCloseTimeMs: nowMs + 14 * 86_400_000,
      treasuryWalletName: "sFLUX POL Smart Wallet",
      treasuryPolicyId: "f0cd3344ed702991ef9cdae10436970503657e43ee762b0d7a29958f",
      treasuryMofN: "1-of-1 Preprod Admin (M-of-N Ready)",
      treasuryPeriodCapAda: 500,
      treasuryPeriodSpentAda: 0,
      treasuryTotalRaisedLovelace: 38_629_500n,
      treasuryFillCount: 1,
      recentFills: [
        { timeOffsetSec: -120, priceAda: 0.7924, payoutQty: 50, txHash: "de939b62ed9cd691a796bb7524fa24b8a57c73a7e53fea85327b585d6750af0c", isOnChain: true },
      ],
    },
    {
      id: "lenfi-pol-ada",
      marketIdHex: "c19f44d28b3e6011a7c5d290441f8a22bc90331e77aa1234567890cd",
      protocolName: "Harbor DAO Liquidity Bond",
      payoutTicker: "HBR",
      quoteTicker: "ADA",
      spotRefAda: 1.45,
      totalCapacity: 25_000n,
      remainingCapacity: 21_400n,
      maxPayoutPerTx: 2_500n,
      minPrice: 950_000_000_000n,
      maxPrice: 2_100_000_000_000n,
      lastPrice: 1_360_000_000_000n,
      decayPerSec: 450_000_000n,
      bumpPerUnit: 140_000_000n,
      lastFillTimeMs: nowMs - 95_000,
      vestingDurationMs: 600_000,
      recoveryGraceMs: 86_400_000,
      marketCloseTimeMs: nowMs + 7 * 86_400_000,
      treasuryWalletName: "Harbor DAO Smart Wallet",
      treasuryPolicyId: "51a3e91f8c204d9981ab442c0e77d19b3a44c80122ef9081a7b6c5d4",
      treasuryMofN: "3-of-5 Signers",
      treasuryPeriodCapAda: 2500,
      treasuryPeriodSpentAda: 320,
      treasuryTotalRaisedLovelace: 4_741_200_000n,
      treasuryFillCount: 4,
      recentFills: [
        { timeOffsetSec: -1500, priceAda: 1.39, payoutQty: 1400, txHash: "aa12bc34de56f7890123456789abcdef0123456789abcdef0123456789ab01", isOnChain: false },
        { timeOffsetSec: -620, priceAda: 1.34, payoutQty: 1200, txHash: "bb23cd45ef67a890123456789abcdef0123456789abcdef0123456789ab02", isOnChain: false },
        { timeOffsetSec: -95, priceAda: 1.36, payoutQty: 1000, txHash: "cc34de56fa78b90123456789abcdef0123456789abcdef0123456789ab03", isOnChain: false },
      ],
    },
  ];
}

export function createInitialBonds(nowMs: number): ReceiptBond[] {
  return [
    {
      bondId: "b4b2d4d5d817a47cf5e5a54657f05ec497ce4b0200e4c00c1d45b620",
      ticker: "sFLUX",
      protocolName: "Sandflux Genesis Treasury (Live Preprod Bond)",
      totalQty: 50n,
      claimedQty: 0n,
      startTimeMs: nowMs - 110_000,
      endTimeMs: nowMs + 190_000,
      recoveryTimeMs: nowMs + 86_590_000,
      paidAda: 39.62,
      ownerLabel: "Live Preprod Receipt NFT",
      listedOnSecondary: false,
      vestingAddress: "addr_test1zq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvd5kt2dtkqh5370ted9getlqhkyjl8ykqsqunqqc829kcsq79gw8z",
      isOnChain: true,
    },
    {
      bondId: "29f0a4b81c6d3e72901f4a5b6c7d8e9f0123456789abcdef01234567",
      ticker: "HBR",
      protocolName: "Harbor DAO Liquidity Bond",
      totalQty: 250n,
      claimedQty: 0n,
      startTimeMs: nowMs - 320_000,
      endTimeMs: nowMs - 10_000, // Fully vested and ready for 100% claim + optional NFT burn!
      recoveryTimeMs: nowMs + 86_390_000,
      paidAda: 318.0,
      ownerLabel: "Connected Preprod Wallet",
      listedOnSecondary: false,
      vestingAddress: "addr_test1zqjduku08k7u960henh234wgm6nx7xglx5xfd9nrva4ghv8x2m91",
      isOnChain: false,
    },
  ];
}

export function createInitialListings(nowMs: number): SecondaryListing[] {
  return [
    {
      listingId: "otc-01",
      bondId: "67a9f2d3e14b805c9a12d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0",
      ticker: "sFLUX",
      protocolName: "Sandflux Genesis Treasury",
      remainingVestingQty: 1_000n,
      totalQty: 1_000n,
      startTimeMs: nowMs - 90_000,
      endTimeMs: nowMs + 210_000,
      askLovelace: 780_000_000n, // 780 ADA for 1,000 sFLUX (0.78 ADA/sFLUX vs 0.92 spot = -15.2%!)
      spotRefAda: 0.92,
      sellerLabel: "addr_test1qp8m...4x9a",
      isOwnListing: false,
    },
    {
      listingId: "otc-02",
      bondId: "f120b9c8d7e6a543210fedcba9876543210fedcba9876543210fedcb",
      ticker: "HBR",
      protocolName: "Harbor DAO Liquidity Bond",
      remainingVestingQty: 600n,
      totalQty: 800n,
      startTimeMs: nowMs - 240_000,
      endTimeMs: nowMs + 360_000,
      askLovelace: 735_000_000n, // 735 ADA for 600 HBR (1.225 ADA/HBR vs 1.45 spot = -15.5%!)
      spotRefAda: 1.45,
      sellerLabel: "addr_test1qrz3...9k2c",
      isOwnListing: false,
    },
  ];
}

export const ATTACK_SCENARIOS: AttackScenario[] = [
  {
    id: "s1-wide-window",
    code: "S1",
    title: "Validity-Range Price Gaming",
    validator: "bond_market.spend",
    endpoint: "BuyBond",
    description:
      "Attacker widens the transaction validity range to 450,000 ms (> settings.max_tx_window_ms = 300,000 ms) attempting to game Dutch auction decay.",
    mutationDiff: [
      "- tx.validity_range = [1_050_000, 1_150_000]  // 100s window (valid)",
      "+ tx.validity_range = [1_050_000, 1_500_000]  // 450s window (> 300s cap)",
    ],
    expectedTrace: [
      "Evaluating script: bond_market.spend (e00aadbd...87e4b3)",
      "Reading ContractsLibrary/settings ref input: max_tx_window_ms = 300000",
      "FAIL: expect valid_until - valid_from <= settings.max_tx_window_ms",
      "Ledger status: Phase-2 Plutus V3 validation REJECTED (0 lovelace spent)",
    ],
    exUnits: { mem: 575_659, cpu: 185_852_927 },
  },
  {
    id: "s2-backdate-vesting",
    code: "S2",
    title: "Vesting Backdate & Beneficiary Spoof",
    validator: "bond_market.spend + receipt_auth.mint",
    endpoint: "BuyBond",
    description:
      "Attacker replaces VestingDatum.beneficiary with their own pubKeyHash and sets start_time = valid_from - 60s to unlock tokens immediately without a Receipt NFT.",
    mutationDiff: [
      "- vesting.beneficiary = Script(receipt_auth_hash)",
      "+ vesting.beneficiary = VerificationKey(attacker_pkh)",
      "- vesting.start_time  = valid_until",
      "+ vesting.start_time  = valid_from - 60_000",
    ],
    expectedTrace: [
      "Evaluating script: bond_market.spend (e00aadbd...87e4b3)",
      "Comparing output[3] inline VestingDatum against expected_vesting...",
      "FAIL: vd == expected_vesting evaluated to False (beneficiary & start_time mismatch)",
      "Ledger status: Phase-2 Plutus V3 validation REJECTED",
    ],
    exUnits: { mem: 1_259_925, cpu: 422_654_200 },
  },
  {
    id: "s3-short-quote",
    code: "S3",
    title: "Underpay SDA Quote by 1 Lovelace",
    validator: "bond_market.spend",
    endpoint: "BuyBond",
    description:
      "Attacker builds an otherwise valid atomic 4-contract BuyBond transaction, but shorts the issuer's smart_wallet deposit by exactly 1 lovelace.",
    mutationDiff: [
      "- smart_wallet.out_lovelace = 5_000_000 + issuer_net",
      "+ smart_wallet.out_lovelace = 5_000_000 + issuer_net - 1",
    ],
    expectedTrace: [
      "Evaluating script: bond_market.spend (e00aadbd...87e4b3)",
      "Computed ceiling quote_amount_ceil(100, decayed_price) = 95_000_000 lovelace",
      "Protocol fee (250 bps ceil) = 2_375_000 | Required issuer_net = 92_625_000",
      "FAIL: out_quote - in_quote >= issuer_net (92_624_999 < 92_625_000)",
      "Ledger status: Phase-2 Plutus V3 validation REJECTED",
    ],
    exUnits: { mem: 1_190_888, cpu: 395_663_284 },
  },
  {
    id: "s5-cross-nft-theft",
    code: "S5",
    title: "Cross-NFT Vesting Claim Theft (Double Satisfaction)",
    validator: "receipt_auth.withdraw + linear_vesting.spend",
    endpoint: "ClaimBond",
    description:
      "Attacker spends Alice's linear_vesting UTxO (bond_id = A) while presenting their own Receipt NFT (bond_id = B) in tx.inputs to satisfy withdraw-0.",
    mutationDiff: [
      "  tx.inputs[0] = linear_vesting UTxO (stake = Inline(VerificationKey(bond_A)))",
      "+ tx.inputs[1] = attacker wallet holding Receipt NFT (receipt_auth, bond_B)",
      "  tx.withdrawals = { Script(receipt_auth): 0 }",
    ],
    expectedTrace: [
      "Evaluating script: linear_vesting.spend (22de5b9b...a8bb1) -> delegates to Script(receipt_auth)",
      "Evaluating script: receipt_auth.withdraw (d26029a7...91aea03)",
      "Checking tx.inputs for Receipt NFT (d26029a7...91aea03, bond_A)...",
      "FAIL: inputs_hold_nft(tx.inputs, own_hash, bond_A) == False",
      "Ledger status: Phase-2 Plutus V3 validation REJECTED",
    ],
    exUnits: { mem: 184_210, cpu: 62_910_440 },
  },
];
