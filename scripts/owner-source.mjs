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
  for (const entry of [
    "src",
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
  ])
    add(entry);
  for (const path of [
    "app",
    "pages",
    "middleware.js",
    "middleware.ts",
    ".npmrc",
    ".vercelignore",
    ".env",
    ".env.local",
    ".env.production",
    ".env.production.local",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
  ])
    if (existsSync(path)) throw Error("Unexpected build input");
  return digest.digest("hex");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(ownerSource());
