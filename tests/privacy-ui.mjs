import { build } from "vite";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const entry = resolve("tests/privacy-ui.jsx");
const { output } = await build({
  configFile: false,
  oxc: { jsx: { runtime: "automatic" } },
  publicDir: false,
  logLevel: "error",
  resolve: {
    alias: [
      { find: "@/trpc/react", replacement: entry },
      { find: "@/app/_components/toast", replacement: entry },
      { find: "@", replacement: resolve("src") },
    ],
  },
  build: { write: false, rollupOptions: { input: entry }, cssCodeSplit: false },
});
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ??
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
try {
  for (const width of [390, 1280]) {
    const p = await browser.newPage({
      viewport: { width, height: 844 },
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (route) => route.abort());
    await p.setContent(
      '<main class="mx-auto w-full max-w-2xl px-6 py-12"></main>',
    );
    await p.addStyleTag({
      content: output.find((x) => x.fileName.endsWith(".css")).source,
    });
    await p.addScriptTag({
      content: output.find((x) => x.type === "chunk").code,
      type: "module",
    });
    const button = (name) => p.getByRole("button", { name });
    const schedule = button("Schedule deletion");
    assert(await schedule.isDisabled());
    await button("Request export").press("Enter");
    await p.getByText(/Preparing your export/).waitFor();
    await p.evaluate(() => window.advance("ready"));
    assert.equal(
      await p
        .getByRole("link", { name: "Download personal JSON" })
        .getAttribute("href"),
      "/api/account/export?ticket=fixture",
    );
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    const email = p.getByLabel("Confirm primary email");
    await email.fill("fiction@example.test");
    await schedule.press("Enter");
    await p.getByText(/Work is paused/).waitFor();
    assert.equal(await email.count(), 0);
    await button("Cancel deletion").press("Enter");
    assert.equal(await email.inputValue(), "");
    await p.evaluate(() => window.advance("partial"));
    await p.getByText(/Deletion is incomplete/).waitFor();
    assert.equal(await button("Cancel deletion").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      width,
      "keyboard export, scope, schedule, cancel and incomplete state passed",
    );
    await p.close();
  }
} finally {
  await browser.close();
}
