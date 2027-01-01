import { build } from "vite";
import { chromium } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
// The optional integration fixture supplies the real handler and disposable
// database. The standalone component check uses only local fake responses.
/** @param {(request: Request) => Promise<Response>} serve */
export async function runPrivacyBrowser(serve) {
  const entry = resolve("tests/privacy-ui.jsx");
  const bundle = await build({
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
    build: {
      write: false,
      rollupOptions: { input: entry },
      cssCodeSplit: false,
    },
  });
  assert("output" in bundle);
  const css = bundle.output.find((x) => x.fileName.endsWith(".css"));
  const script = bundle.output.find((x) => x.type === "chunk");
  assert(css?.type === "asset" && script?.type === "chunk");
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
      /** @type {string[]} */
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      /** @type {string[]} */
      const actions = [];
      const origin = "http://localhost";
      await p.route("**/*", async (route) => {
        const request = route.request();
        if (request.url() === origin + "/settings/account")
          return route.fulfill({
            contentType: "text/html",
            body: '<main class="mx-auto w-full max-w-2xl px-6 py-12"></main>',
          });
        if (
          request.url() !== origin + "/api/account/export" ||
          request.method() !== "POST"
        )
          return route.abort();
        const data = request.postDataJSON();
        actions.push(data.action);
        if (actions.length === 3) {
          // Simulate the same user opening a newer preview in another tab.
          const replacement = await serve(
            new Request(request.url(), {
              method: "POST",
              headers: await request.allHeaders(),
              body: JSON.stringify({ version: 2, action: "preview" }),
            }),
          );
          assert.equal(replacement.status, 200);
        }
        const response = await serve(
          new Request(request.url(), {
            method: "POST",
            headers: await request.allHeaders(),
            body: request.postData(),
          }),
        );
        if (actions.length === 3) assert.equal(response.status, 409);
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: await response.text(),
        });
      });
      await p.goto(origin + "/settings/account");
      await p.addStyleTag({
        content: Buffer.from(css.source).toString("utf8"),
      });
      await p.addScriptTag({
        content: script.code,
        type: "module",
      });
      /** @param {string} name */
      const button = (name) => p.getByRole("button", { name });
      const preview = button("Preview personal data");
      const confirm = button("Confirm and download JSON");
      assert.equal(await confirm.count(), 0);
      await preview.press("Enter");
      await p.getByText(/Total records 2 · Text fields withheld 1/).waitFor();
      assert.equal(await p.getByText("Fictional personal message").count(), 0);
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
      if (process.env.SCREEN_DIR)
        await p.screenshot({
          path: resolve(
            process.env.SCREEN_DIR,
            "personal-export-" + width + ".png",
          ),
          fullPage: true,
        });
      await button("Dismiss").press("Enter");
      assert.deepEqual(actions, ["preview"]);
      await preview.press("Enter");
      await confirm.press("Enter");
      await p.getByText(/no longer valid/).waitFor();
      await preview.press("Enter");
      const downloaded = p.waitForEvent("download");
      await confirm.press("Enter");
      const file = await downloaded;
      assert.equal(file.suggestedFilename(), "hedwigs-personal-v2.json");
      const json = readFileSync(await file.path(), "utf8");
      assert.equal(JSON.parse(json).version, 2);
      assert(json.includes("Fictional personal message"));
      assert(!json.includes("sentinel"));
      await file.delete();
      assert.deepEqual(actions, [
        "preview",
        "preview",
        "download",
        "preview",
        "download",
      ]);
      const schedule = button("Schedule deletion");
      assert(await schedule.isDisabled());
      await button("Request export").press("Enter");
      await p.getByText(/Preparing your export/).waitFor();
      /** @param {string} step */
      const advance = (step) =>
        p.evaluate((value) => {
          if (!("advance" in window) || typeof window.advance !== "function")
            throw Error("Missing fixture");
          window.advance(value);
        }, step);
      await advance("ready");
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
      await advance("partial");
      await p.getByText(/Deletion is incomplete/).waitFor();
      assert.equal(await button("Cancel deletion").count(), 0);
      assert.deepEqual(errors, []);
      console.log(
        width,
        "keyboard preview, dismiss, stale confirmation, JSON download, inventory, schedule, cancel and incomplete state passed",
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const file = JSON.stringify({
    version: 2,
    pages: [
      {
        kind: "messages",
        records: [{ body: "Fictional personal message" }, { body: null }],
      },
    ],
  });
  let revision = 0;
  await runPrivacyBrowser(async (request) => {
    const body = await request.json();
    assert.equal(body.version, 2);
    if (body.action === "preview")
      return Response.json({
        version: 2,
        scope: "personal-direct",
        ticket: String(++revision),
        expires: new Date(Date.now() + 600000).toISOString(),
        bytes: Buffer.byteLength(file),
        total: 2,
        counts: {
          messages: 2,
          memory: 0,
          preferences: 0,
          settings: 0,
          runs: 0,
          tasks: 0,
        },
        redacted: 1,
      });
    if (body.ticket !== String(revision))
      return new Response(null, { status: 409 });
    assert.deepEqual(body, {
      version: 2,
      action: "download",
      ticket: String(revision),
      confirm: "EXPORT_PERSONAL_DATA",
    });
    return new Response(file, {
      headers: { "content-type": "application/json" },
    });
  });
}
