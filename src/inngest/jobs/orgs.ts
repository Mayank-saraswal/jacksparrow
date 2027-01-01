import { inngest } from "../client";
import { latest, mirrorOrg, update } from "@/server/privacy/membership";

export const clerkOrgSync = inngest.createFunction(
  { id: "clerk-org-sync", retries: 3, triggers: { event: "clerk/org.sync" } },
  async ({ event, step }) =>
    step.run("versioned-org", () => mirrorOrg(event.data)),
);
export const clerkMembershipSync = inngest.createFunction(
  {
    id: "clerk-membership-sync",
    retries: 3,
    triggers: { event: "clerk/membership.sync" },
  },
  async ({ event, step }) => {
    const data = update.safeParse(event.data).data;
    if (!data || !(await latest(data))) return { skipped: true };
    await step.sendEvent("seats-sync", {
      name: "billing/seats.sync",
      data: { orgId: data.orgId },
    });
    return { current: true };
  },
);
