import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { releasePolicy } from "./release-policy.mjs";
const release = releasePolicy(process.env);
if (release.stage === "owner-test") {
  const json = (name) =>
    JSON.parse(readFileSync(".next/" + name + ".json", "utf8"));
  const allowed = ["/", "/api/chat", "/_app", "/_error", "/_document"];
  const pages = json("server/pages-manifest");
  for (const code of ["/404", "/500"])
    if (pages[code] === "pages/" + code.slice(1) + ".html") delete pages[code];
  assert.deepEqual(Object.keys(pages).sort(), allowed.sort());
  assert.deepEqual(json("server/app-paths-manifest"), {});
  const m = json("server/middleware-manifest");
  assert.deepEqual(m.middleware, {});
  assert.deepEqual(m.functions, {});
  assert.deepEqual(json("routes-manifest").dynamicRoutes, []);
  const built = json("required-server-files").config.env;
  assert.equal(built.HEDWIGS_BUILD_STAGE, release.stage);
  assert.equal(built.HEDWIGS_BUILD_SHA, release.revision);
  assert.equal(built.HEDWIGS_OWNER_SEAL, release.seal);
  for (const dir of [".next/static", ".next/server"]) {
    for (const file of readdirSync(dir, { recursive: true }).filter((f) =>
      f.endsWith(".js"),
    )) {
      const js = readFileSync(dir + "/" + file, "utf8");
      if (
        /\/api\/(?:inngest|webhooks|trpc|assistant)|getUserMedia|llm\.corsair\.dev|api\.openai\.com|api\.inngest\.com/.test(
          js,
        )
      )
        throw Error("Unexpected surface " + file);
    }
  }
  console.log("Owner-only Next artifact verified", release.revision);
}
