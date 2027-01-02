import { createHash } from "node:crypto";

// Digests of independently verified private monthly contracts. Do not substitute
// keys, rates, feature switches or a deployment-supplied allowlist here.
/** @type {readonly string[]} */
const approved = [];

/** @param {string | undefined} raw */
export function approvedGateway(raw) {
  return (
    !!raw &&
    raw.length <= 8192 &&
    approved.includes(createHash("sha256").update(raw).digest("hex"))
  );
}
