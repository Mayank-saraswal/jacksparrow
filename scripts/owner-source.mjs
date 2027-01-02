import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

// A fast-forward or a merge can change the commit ID without changing the
// reviewed program. Require the operator's independent hash of build inputs.
// Do not depend on the build machine retaining .git or on its file modes.
export function ownerSource() {
  const digest = createHash("sha256");
  /** @param {string} path */
  function add(path) {
    const file = lstatSync(path);
    if (file.isDirectory()) {
      for (const child of readdirSync(path).sort()) add(path + "/" + child);
    } else if (file.isFile()) {
      digest.update(
        JSON.stringify([
          path,
          createHash("sha256").update(readFileSync(path)).digest("hex"),
        ]) + "\n",
      );
    } else throw Error("Unexpected source entry");
  }
  const inputs = [
    "src",
    "patches",
    ".gitignore",
    ".github/workflows",
    "scripts",
    "prisma",
    "public",
    "docs/fresh-neon.sha256",
    "package.json",
    "bun.lock",
    "tsconfig.json",
    "next.config.js",
    "postcss.config.js",
    "eslint.config.js",
    "vercel.json",
  ];
  for (const entry of inputs) add(entry);

  // These paths do not supply executable inputs to the test build. In
  // particular api/, root middleware, alternate lockfiles and bunfig are
  // not allowed. Vercel may discover functions outside Next's manifest.
  const allowed = new Set([
    ...inputs,
    ".agents",
    ".dockerignore",
    ".env.example",
    ".firecrawl",
    ".git",
    ".github",
    ".kiro",
    ".next",
    ".vercel",
    ".vscode",
    "Dockerfile",
    "components.json",
    "docker-compose.yml",
    "docs",
    "entrypoint.sh",
    "generated",
    "hedwigs-integration",
    "hubspot-project",
    "mobile",
    "next-env.d.ts",
    "node_modules",
    "prettier.config.js",
    "railway.json",
    "scratch.ts",
    "skills-lock.json",
    "start-database.sh",
    "tests",
    "tsconfig.tsbuildinfo",
    "vitest.config.ts",
    "vitest.integration.ts",
  ]);
  if (
    readdirSync(".").some(
      (name) => !allowed.has(name) && !name.endsWith(".md"),
    ) ||
    existsSync(".vercel/output/functions") ||
    existsSync("public/_functions")
  )
    throw Error("Unexpected build input");
  return digest.digest("hex");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(ownerSource());
