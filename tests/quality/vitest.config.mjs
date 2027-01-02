import { resolve } from "node:path";
const root = process.env.EVAL_SOURCE;
if (!root) throw Error("Use manual evaluation runner");
export default {
  envDir: false,
  cacheDir: resolve(process.env.EVAL_DIR, process.env.ARM),
  resolve: {
    alias: {
      "@": resolve(root, "src"),
      "eval-client": resolve(root, "generated/prisma/index.js"),
    },
  },
  server: { fs: { allow: [process.cwd(), root] } },
  test: {
    include: ["tests/quality/capture.spec.mjs"],
    environment: "node",
    hookTimeout: 60000,
    fileParallelism: false,
    pool: "forks",
    watch: false,
  },
};
