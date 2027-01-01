// SCREEN_DIR=/tmp/hedwigs-responsive node tests/responsive.mjs
// Bundle the app's real pages and styles in memory. All requests are intercepted.
import { build } from "vite";
import { chromium } from "playwright";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const dir =
  process.env.SCREEN_DIR ?? mkdtempSync(join(tmpdir(), "hedwigs-responsive-"));
mkdirSync(dir, { recursive: true });
const stub = resolve("tests/responsive-stubs.jsx");
const { output } = await build({
  configFile: false,
  envDir: false,
  oxc: { jsx: { runtime: "automatic" } },
  publicDir: false,
  logLevel: "error",
  resolve: {
    alias: [
      ...[
        "next/link",
        "next/image",
        "next/navigation",
        "@clerk/nextjs/server",
        "@clerk/nextjs",
        "@/app/actions/demo-login",
        "@/trpc/react",
        "@/hooks/use-realtime-sync",
      ].map((find) => ({ find, replacement: stub })),
      { find: "@", replacement: resolve("src") },
    ],
  },
  build: {
    write: false,
    rollupOptions: { input: "tests/responsive.jsx" },
    cssCodeSplit: false,
  },
});
const js = output.find((x) => x.type === "chunk").code;
const css = output.find((x) => x.fileName.endsWith(".css")).source;
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ??
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
  args: [
    "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND",
  ],
});
const errors = [],
  denied = [];
const origin = "http://fixture.test";
async function fixture(r) {
  const u = new URL(r.request().url()),
    path = u.pathname;
  if (u.origin === origin && r.request().method() === "GET") {
    if (path === "/app.js")
      return r.fulfill({ contentType: "text/javascript", body: js });
    if (
      /^\/(fonts|images|logo)\/[a-zA-Z0-9_-]+\.(woff2|png|webp|svg)$/.test(path)
    )
      return r.fulfill({
        contentType: {
          woff2: "font/woff2",
          png: "image/png",
          webp: "image/webp",
          svg: "image/svg+xml",
        }[path.split(".").pop()],
        body: readFileSync("public" + path),
      });
    if (["/calendar", "/team", "/settings/organization/audit"].includes(path))
      return r.fulfill({
        contentType: "text/html",
        headers: {
          "content-security-policy":
            "connect-src 'none'; img-src 'self' data:; font-src 'self' data:; script-src 'self'; frame-src 'none'",
        },
        body:
          "<!doctype html><meta charset=utf-8><style>" +
          css +
          '</style><div id="root"></div><script type="module" src="/app.js"></script>',
      });
  }
  denied.push(path);
  return r.abort();
}

// An overflow-hidden ancestor can clip a control even when body fits and
// Playwright's default click can silently scroll it into view. Test both edges first.
async function reachable(control, minWidth = 20) {
  await control.waitFor();
  const bounds = await control.evaluate(async (el) => {
    await document.fonts.ready;
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      width: r.width,
      hit: [r.left + 3, r.right - 3].every((x) =>
        el.contains(document.elementFromPoint(x, r.top + r.height / 2)),
      ),
      fits:
        document.body.scrollWidth <= innerWidth &&
        r.right <= innerWidth &&
        r.left >= 0,
    };
  });
  assert(
    bounds.hit && bounds.fits && bounds.width >= minWidth,
    control.toString() + " clipped " + JSON.stringify(bounds),
  );
  return bounds;
}
async function focused(control) {
  await control
    .page()
    .waitForFunction(
      (el) => document.activeElement === el,
      await control.elementHandle(),
    );
}

async function check(width, height) {
  const p = await browser.newPage({
    viewport: { width, height },
    timezoneId: "UTC",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(18000);
  p.on("pageerror", (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  await p.clock.setFixedTime(new Date("2026-12-17T11:30:00Z"));
  await p.route("**/*", fixture);
  const screenshot = (key) =>
    p.screenshot({
      path: join(dir, width + "-" + key + ".png"),
      animations: "disabled",
    });
  const button = (name) => p.getByRole("button", { name, exact: true });
  const dialog = p.getByRole("dialog");
  const close = async () => {
    await p.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  };
  const review = p.getByRole("button", { name: /Design review/ });
  await p.goto(origin + "/calendar");
  await review.evaluate(
    (el) => (el.closest(".overflow-y-auto").scrollTop = 6 * 48),
  );
  const create = button("New event");
  const week = await reachable(create);
  await screenshot("calendar-week");
  await button("Day").click();
  await p.getByText("December 17, 2026", { exact: true }).waitFor();
  const day = await reachable(create);
  await screenshot("calendar-day");
  await create.click();
  await dialog.getByText("New event").waitFor();
  await close();
  await review.click();
  await dialog.getByText("Edit event").waitFor();
  await close();
  if (width === 320) {
    await p.goto(origin + "/calendar?multi");
    await p.getByLabel("Calendar", { exact: true }).selectOption("studio");
    await reachable(create);
    await screenshot("calendar-multi");
  }
  await p.goto(origin + "/team?workspace");
  await reachable(review);
  await screenshot("team");
  await review.press("Enter");
  await p.getByText("The new mockups are ready.").waitFor();
  const reply = await reachable(p.getByLabel("Write a reply"), 180);
  await screenshot("team-thread");
  const back = p.getByRole("button", { name: /Back to threads/ });
  if (width < 1280) {
    assert(await review.isHidden());
    await focused(back);
    await back.press("Enter");
    await focused(review);
    await reachable(review);
  } else {
    await reachable(review);
    assert(await back.isHidden());
  }
  await p.goto(origin + "/settings/organization/audit?workspace");
  const details = button("Details").first();
  const audit = await reachable(details);
  assert(
    await p
      .getByText(/org:studio/)
      .first()
      .isVisible(),
  );
  await screenshot("audit");
  await details.click();
  await dialog.getByText("Event meta").waitFor();
  await dialog.getByText(/"source": "fixture"/).waitFor();
  await screenshot("audit-detail");
  await close();
  await focused(details);
  console.log(JSON.stringify({ width, week, day, reply, audit }));
  await p.close();
}
try {
  for (const [width, height] of [
    [1366, 850],
    [390, 844],
    [320, 660],
  ])
    await check(width, height);
} finally {
  await browser.close();
}
assert.deepEqual(errors, []);
assert.deepEqual(denied, []);
console.log(
  "Responsive controls passed at 1366, 390 and 320 pixels. Screens in",
  dir,
);
