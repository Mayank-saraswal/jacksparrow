import { chromium } from "playwright";
import assert from "node:assert/strict";
import { catalogSession } from "../src/server/agent/browser-session.ts";
const url = "https://catalog.invalid/";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
  args: [
    "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND",
  ],
});
try {
  for (const scenario of [
    "success",
    "changed",
    "other tenant",
    "login",
    "stop",
    "unapproved",
    "external",
  ]) {
    const ctx = await browser.newContext({
      serviceWorkers: "block",
      acceptDownloads: false,
      permissions: [],
    });
    const abort = new AbortController();
    await ctx.route("**/*", (route) =>
      route.request().url() === url && route.request().isNavigationRequest()
        ? route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; form-action 'none'"><h1>Delivery</h1><button onclick="this.innerText='Delivery on Friday'">Show details</button>`,
          })
        : route.abort(),
    );
    const page = await ctx.newPage();
    await page.goto(url);
    const s = await catalogSession(page, "owner", abort.signal);
    try {
      const { observation, tree } = await s.observe("owner");
      assert.match(tree, /Show details/);
      const act = { observation, kind: "expand", target: "Show details" };
      if (scenario === "changed")
        await page
          .locator("h1")
          .evaluate((el) => (el.textContent = "New offer"));
      if (scenario === "login")
        await page.evaluate(() =>
          document.body.append(document.createElement("input")),
        );
      if (scenario === "other tenant")
        await assert.rejects(s.act("other", act));
      if (scenario === "stop") abort.abort();
      if (scenario === "unapproved") act.target = "Pay";
      if (scenario === "external")
        await assert.rejects(page.goto("https://outside.invalid/"));
      if (scenario === "success")
        assert.equal((await s.act("owner", act)).status, "verified");
      await assert.rejects(s.act("owner", act));
      console.log("pass", scenario);
    } finally {
      await s.close();
    }
  }
} finally {
  await browser.close();
}
