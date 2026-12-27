import { z } from "zod";
import type { CloudPlugin } from "@/lib/cloud-request";

const key = z.strictObject({
  // Provider tokens go into HTTP headers. Reject whitespace and controls.
  token: z
    .string()
    .max(4096)
    .regex(/^[!-~]+$/),
  orgId: z
    .string()
    .regex(/^[\w-]{1,128}$/)
    .optional(),
});

function validate(id: CloudPlugin, input: unknown) {
  const result = key.safeParse(input);
  if (!result.success) throw Error("Invalid connector key");
  const { token, orgId } = result.data;
  if (
    (id === "neon") !== (orgId !== undefined) ||
    (id === "higgsfield" && !/^[^:]+:[^:]+$/.test(token)) ||
    (id === "granola" && !/^grn_[\w.-]+$/.test(token)) ||
    (id === "stripe" && !/^rk_(?:test|live)_[\w-]+$/.test(token))
  )
    throw Error("Invalid connector key");
  return result.data;
}

// Store the provider scope together with its key in the encrypted account.
export function encodeCloudKey(id: CloudPlugin, input: unknown) {
  return JSON.stringify(validate(id, input));
}

export function decodeCloudKey(id: CloudPlugin, value: string) {
  try {
    return validate(id, JSON.parse(value));
  } catch {
    // A JSON parser error can include part of the credential.
    throw Error("Invalid connector key");
  }
}
