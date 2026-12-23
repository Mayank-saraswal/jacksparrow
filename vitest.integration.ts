import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Real loopback Postgres with mocked external providers.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["tests/*.integration.ts"],
    environment: "node",
  },
});
