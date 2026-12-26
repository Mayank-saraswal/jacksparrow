import { z } from "zod";
import {
  deploymentStates,
  deploymentTargets,
  isVercelBranchName,
  isVercelCommitSha,
  isVercelProjectName,
  vercelDeploymentIdPattern,
} from "../../lib/developer-request";

const state = z.enum(deploymentStates);
const environment = z.enum(deploymentTargets);
const branch = z.string().refine(isVercelBranchName);
const commitSha = z.string().refine(isVercelCommitSha);
export const deploymentId = z.string().regex(vercelDeploymentIdPattern);
// A present but undefined selector must never silently become an unscoped read.
const scope = {
  project: z.string().refine(isVercelProjectName).exactOptional(),
  branch: branch.exactOptional(),
  commitSha: commitSha.exactOptional(),
  target: environment.exactOptional(),
};
export const vercelInput = z.union([
  z.strictObject({
    deploymentId,
    project: scope.project,
    checkPromotion: z.literal(true).exactOptional(),
  }),
  z.strictObject({ ...scope, state: state.exactOptional() }),
  z.strictObject({ ...scope, explainLatest: z.literal(true) }),
]);

export const deploymentSummary = z.object({
  // A project selector must match the provider's name exactly.
  name: z
    .string()
    .min(1)
    .max(1024)
    .refine((value) => value.trim() === value),
  state,
  verifiedBranch: branch.optional(),
  verifiedCommitSha: commitSha.optional(),
  environment: environment.optional(),
  // Milliseconds, not Unix seconds. Vercel launched after 2001.
  created: z.int().min(1_000_000_000_000).max(253_402_300_799_999),
});

// Only the owner-checked detail path can supply production promotion evidence.
export const productionStage = z.enum(["STAGED", "ROLLING", "PROMOTED"]);
export const singleDeploymentPage = z
  .strictObject({
    deploymentId,
    deployment: deploymentSummary,
    ignoredBuildStep: z.boolean(),
    verifiedPromotion: productionStage.optional(),
  })
  .refine(
    ({ deployment, verifiedPromotion }) =>
      !verifiedPromotion ||
      (deployment.state === "READY" && deployment.environment === "production"),
  )
  .refine(
    (page) => !page.ignoredBuildStep || page.deployment.state === "CANCELED",
  );

const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const latestIdentity = z.strictObject({
  project: digest,
  deployment: digest,
});
export const latestDeploymentPage = z
  .strictObject({
    deployments: z.array(deploymentSummary).max(1),
    ignoredBuildStep: z.boolean(),
    identity: latestIdentity.exactOptional(),
  })
  .refine((page) => !page.identity || page.deployments.length === 1)
  .refine(
    (page) =>
      !page.ignoredBuildStep || page.deployments[0]?.state === "CANCELED",
  );
