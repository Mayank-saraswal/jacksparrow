import { Inngest } from "inngest";

const stage = process.env.HEDWIGS_BUILD_STAGE;

export const inngest = new Inngest({
  id: "hedwigs",
  ...(stage === "active" || stage === "verify"
    ? { isDev: false, appVersion: process.env.HEDWIGS_BUILD_SHA }
    : {}),
  // A staged health check must never publish events or register workers.
  ...(stage === "verify"
    ? {
        fetch: async (): Promise<Response> => {
          throw new Error("Hedwigs maintenance");
        },
      }
    : {}),
});
