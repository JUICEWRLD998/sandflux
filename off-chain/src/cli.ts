/**
 * Sandflux CLI status helper (`just -f off-chain/Justfile dev`).
 */

import { hasBundledBlueprint, receiptAuthScript, scriptHashOf } from "./index.js";
import { loadEnv } from "./node.js";

async function main() {
  console.log("Sandflux Off-Chain SDK");
  console.log("  Blueprint bundled:", hasBundledBlueprint());
  if (hasBundledBlueprint()) {
    console.log("  receipt_auth policy:", scriptHashOf(receiptAuthScript()));
  }
  const env = loadEnv();
  if (!env.ok) {
    console.log("  Environment incomplete. Missing:", env.missing.join(", "));
  } else {
    console.log("  Network:", env.env.network, "| Provider:", env.env.provider.kind);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
