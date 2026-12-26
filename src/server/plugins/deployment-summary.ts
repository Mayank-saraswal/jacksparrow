import { z } from "zod";
import {
  deploymentStates,
  isVercelProjectName,
} from "../../lib/developer-request";

const project = z.string().refine(isVercelProjectName);
const state = z.enum(deploymentStates);
const explainLatest = z.literal(true);
// A present but undefined selector must never silently become an unscoped read.
export const vercelInput = z.union([
  z.strictObject({ project, state }),
  z.strictObject({ project, explainLatest }),
  z.strictObject({ project }),
  z.strictObject({ state }),
  z.strictObject({ explainLatest }),
  z.strictObject({}),
]);

export const deploymentSummary = z.object({
  // A project selector must match the provider's name exactly.
  name: z
    .string()
    .min(1)
    .max(1024)
    .refine((value) => value.trim() === value),
  state,
  // Milliseconds, not Unix seconds. Vercel launched after 2001.
  created: z.int().min(1_000_000_000_000).max(253_402_300_799_999),
});

export const latestDeploymentPage = z
  .strictObject({
    deployments: z.array(deploymentSummary).max(1),
    ignoredBuildStep: z.boolean(),
  })
  .refine(
    (page) =>
      !page.ignoredBuildStep || page.deployments[0]?.state === "CANCELED",
  );
