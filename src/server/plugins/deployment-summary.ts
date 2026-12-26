import { z } from "zod";
import { deploymentStates } from "../../lib/developer-request";

export const deploymentSummary = z.object({
  name: z.string().trim().min(1).max(1024),
  state: z.enum(deploymentStates),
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
