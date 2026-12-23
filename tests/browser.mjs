import { build } from "vite";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
const stub = resolve("tests/browser-stubs.jsx");
const output = await build({
  configFile: false,
  oxc: { jsx: { runtime: "automatic" } },
  publicDir: false,
  logLevel: "error",
  resolve: {
    alias: [
      ...[
        "next/link",
        "next/image",
        "next/navigation",
        "@clerk/nextjs",
        "@/trpc/react",
        "@/hooks/use-realtime-sync",
      ].map((find) => ({ find, replacement: stub })),
      { find: "@", replacement: resolve("src") },
    ],
  },
  build: {
    write: false,
    rollupOptions: { input: "tests/browser.jsx" },
    cssCodeSplit: false,
  },
});
const js = output.output.find((x) => x.type === "chunk").code;
const styles = output.output.find((x) => x.fileName.endsWith(".css")).source;
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ??
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
const dir = "docs/screens";
mkdirSync(dir, { recursive: true });
try {
  for (const [width, height, name] of [
    [1366, 850, "desktop"],
    [390, 844, "mobile"],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      timezoneId: "UTC",
    });
    page.setDefaultTimeout(5500);
    await page.clock.setFixedTime(new Date("2026-12-17T11:30:00Z"));
    page.on("pageerror", (error) => console.error(error.message));
    await page.route("**/*", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/chat")
        return route.fulfill({
          body: "Reminder set for Dec 18, 2026, 9:00 AM (UTC).",
          headers: { "x-conversation-id": "fixture" },
        });
      if (path === "/app.js")
        return route.fulfill({ contentType: "text/javascript", body: js });
      if (path === "/font")
        return route.fulfill({
          contentType: "font/woff2",
          body: readFileSync(
            "node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2",
          ),
        });
      if (path === "/logo/FIRE_SVG_Animated.svg")
        return route.fulfill({
          contentType: "image/svg+xml",
          body: readFileSync("public" + path),
        });
      return route.fulfill({
        contentType: "text/html",
        body:
          "<!doctype html><meta charset=utf-8><style>" +
          styles +
          '@font-face{font-family:Geist;src:url(/font)} :root{--font-geist-sans:Geist}body{font-family:Geist,sans-serif}</style><div id="root"></div><script type="module" src="/app.js"></script>',
      });
    });
    const capture = async (key) => {
      await page.evaluate(() => document.fonts.ready);
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      await page.screenshot({ path: dir + "/" + name + "-" + key + ".png" });
    };
    await page.goto("http://fixture.test/dashboard");
    await page.getByText("Hello, Mayank.").waitFor();
    await capture("chat");
    await page.getByText("Set a reminder").click();
    await page.getByLabel("Message Hedwigs").pressSequentially("call Mia");
    await page.keyboard.press("Enter");
    await page.getByText(/Reminder set for/).waitFor();
    if (width < 600) await page.getByLabel("Menu").click();
    await page.getByText("Subscriptions", { exact: true }).click();
    await page.getByText("$58.97").waitFor();
    await capture("calendar");
    await page.getByLabel("Next month").first().click();
    await page.getByText("$73.96").waitFor();
    await page.waitForTimeout(750);
    await page.getByLabel("Previous month").first().click();
    await page.getByText("$58.97").waitFor();
    await page.waitForTimeout(730);
    await page.getByLabel("Sort renewals").selectOption("amount");
    await page.getByText("Add subscription").click();
    await page.getByLabel("Service name").fill("Test");
    await page.goto("http://fixture.test/activity");
    await page.getByRole("button", { name: "Approve" }).waitFor();
    if (width > 600) await page.getByLabel("Toggle theme").first().click();
    await capture("activity");
    console.log(
      name,
      "chat send, calendar, month totals, sorting, new form and approval rendering passed",
    );
    await page.close();
  }
} finally {
  await browser.close();
}
