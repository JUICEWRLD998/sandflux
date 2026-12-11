/**
 * Parameterized Plutus V3 script builders for Sandflux validators +
 * ContractsLibrary scripts (`settings`, `linear_vesting`, `smart_wallet`).
 */

import {
  applyParamsToScript,
  type PlutusScript,
  resolveScriptHash,
  serializePlutusScript,
} from "@meshsdk/core";
import {
  credentialToData,
  SETTINGS_TOKEN_NAME,
  type SettingsParams,
  settingsScript,
  settingsScriptAddress,
  vestingScript,
} from "@contracts-library/meshjs";

import { bundledBlueprint } from "./blueprint.generated.js";
import {
  type AssetClass,
  type Blueprint,
  type Credential,
  LANGUAGE_VERSION,
  type SettingsDeployment,
  type SettingsRef,
} from "./types.js";

export { bundledBlueprint };

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

export function findValidator(blueprint: Blueprint, suffix: string): string {
  const v = blueprint.validators.find(
    (entry) => entry.title === suffix || entry.title.endsWith(`.${suffix}`),
  );
  if (!v) {
    const known = blueprint.validators.map((entry) => entry.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return v.compiledCode;
}

function requireBlueprint(bp?: Blueprint | null): Blueprint {
  const resolved = bp ?? bundledBlueprint;
  if (!resolved) {
    throw new Error(
      "No blueprint bundled. Run `just build` from the repository root first.",
    );
  }
  return resolved;
}

export function linearVestingHash(): string {
  const s = vestingScript();
  return resolveScriptHash(s.code, s.version);
}

// --------------------------- ContractsLibrary Settings -----------------------

export function protocolSettingsParams(
  deployment: SettingsDeployment,
): SettingsParams {
  const auth: Credential = { kind: "key", hash: deployment.authKeyHash };
  return {
    seedUtxo: deployment.seedUtxo,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: deployment.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

/** Untyped `ContractsLibrary/settings` script holding `ProtocolSettings`. */
export function protocolSettingsScript(
  deployment: SettingsDeployment,
): PlutusScript {
  return settingsScript(protocolSettingsParams(deployment));
}

export function protocolSettingsRef(
  deployment: SettingsDeployment,
  networkId: 0 | 1 = 0,
): SettingsRef {
  const script = protocolSettingsScript(deployment);
  return {
    policyId: resolveScriptHash(script.code, script.version),
    tokenName: SETTINGS_TOKEN_NAME,
    address: settingsScriptAddress(script, networkId),
  };
}

// ----------------------------- Sandflux Validators ---------------------------

export function receiptAuthScript(
  vestingHash = linearVestingHash(),
  bp?: Blueprint,
): PlutusScript {
  const raw = findValidator(requireBlueprint(bp), "receipt_auth.mint");
  return {
    code: applyParamsToScript(raw, [vestingHash], "Mesh"),
    version: LANGUAGE_VERSION,
  };
}

export function bondMarketScript(
  params: {
    settingsPolicy: string;
    settingsTokenName?: string;
    linearVestingHash?: string;
    receiptAuthHash: string;
  },
  bp?: Blueprint,
): PlutusScript {
  const raw = findValidator(requireBlueprint(bp), "bond_market.spend");
  return {
    code: applyParamsToScript(
      raw,
      [
        params.settingsPolicy,
        params.settingsTokenName ?? SETTINGS_TOKEN_NAME,
        params.linearVestingHash ?? linearVestingHash(),
        params.receiptAuthHash,
      ],
      "Mesh",
    ),
    version: LANGUAGE_VERSION,
  };
}

export function receiptSwapScript(
  params: {
    settingsPolicy: string;
    settingsTokenName?: string;
    receiptAuthHash: string;
  },
  bp?: Blueprint,
): PlutusScript {
  const raw = findValidator(requireBlueprint(bp), "receipt_swap.spend");
  return {
    code: applyParamsToScript(
      raw,
      [
        params.settingsPolicy,
        params.settingsTokenName ?? SETTINGS_TOKEN_NAME,
        params.receiptAuthHash,
      ],
      "Mesh",
    ),
    version: LANGUAGE_VERSION,
  };
}

export function bondProceedsDepositorScript(
  params: {
    wallet: Credential;
    walletTokenName: string;
    bondMarketHash: string;
    quoteAsset: AssetClass;
  },
  bp?: Blueprint,
): PlutusScript {
  const raw = findValidator(
    requireBlueprint(bp),
    "bond_proceeds_depositor.withdraw",
  );
  return {
    code: applyParamsToScript(
      raw,
      [
        credentialToData(params.wallet),
        params.walletTokenName,
        params.bondMarketHash,
        params.quoteAsset.policy,
        params.quoteAsset.name,
      ],
      "Mesh",
    ),
    version: LANGUAGE_VERSION,
  };
}

export function scriptHashOf(script: PlutusScript): string {
  return resolveScriptHash(script.code, script.version);
}

export function scriptAddressOf(
  script: PlutusScript,
  networkId: 0 | 1 = 0,
): string {
  return serializePlutusScript(script, undefined, networkId).address;
}
