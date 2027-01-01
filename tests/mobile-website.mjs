// SCREEN_DIR=/tmp/mobile-web node tests/mobile-website.mjs
// Add --interaction for synthetic long-thread gestures. Also add --webkit for Playwright WebKit.
// No physical device or live server.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, webkit } from "playwright";
import { build } from "vite";

const dir = process.env.SCREEN_DIR ?? mkdtempSync(join(tmpdir(), "hedwigs-web-"));
mkdirSync(dir, { recursive: true });
const input = resolve("tests/mobile-website.jsx");
const { output } = await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: "error",
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: [
      ...[
        "next/link",
        "next/image",
        "next/navigation",
        "@clerk/nextjs/server",
        "@clerk/nextjs",
        "@/trpc/react",
        "@/hooks/use-realtime-sync",
      ].map((find) => ({ find, replacement: input })),
      { find: "@", replacement: resolve("src") },
    ],
  },
  build: { write: false, rollupOptions: { input }, cssCodeSplit: false },
});
const css = output.find((file) => file.fileName.endsWith(".css")).source;
const js = output.find((file) => file.isEntry).code;
const interaction = process.argv.includes("--interaction");
const useWebKit = process.argv.includes("--webkit");
assert(!useWebKit || interaction, "Use --webkit with --interaction");
const browser = useWebKit
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({
      executablePath:
        process.env.CHROMIUM_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
      args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"],
    });

const origin = "https://fixture.test";
const failures = [];
const draft = "11111111-1111-4111-8111-111111111111";
const bots = [
  { id: "lead", name: "Hedwigs", role: "primary" },
  { id: "analyst", name: "Mira", role: "analyst" },
].map((bot) => ({ ...bot, enabled: true, revision: 1 }));
const rooms = [
  { id: "bot-group", name: "Design team", kind: "group", lead: "lead", members: ["lead", "analyst"] },
  { id: "bot-direct", name: "Mira", kind: "direct", lead: "analyst", members: ["analyst"] },
].map((room) => ({ ...room, revision: 3, open: true }));

async function intercept(route, posts) {
  const req = route.request();
  const { origin: host, pathname: path, searchParams: query } = new URL(req.url());
  if (host === origin && req.method() === "GET") {
    if (req.isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        headers: {
          "content-security-policy":
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:",
        },
        body: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-visual"><style>${css}</style><div id="root"></div><script type="module" src="/app.js"></script></html>`,
      });
    if (path === "/app.js") return route.fulfill({ contentType: "text/javascript", body: js });
    if (/^\/(fonts|images|logo)\/[\w-]+\.(woff2|png|webp|svg)$/.test(path))
      return route.fulfill({
        contentType: { woff2: "font/woff2", png: "image/png", webp: "image/webp", svg: "image/svg+xml" }[
          path.split(".").pop()
        ],
        body: readFileSync("public" + path),
      });
    if (path === "/api/chat" && query.has("resume"))
      return route.fulfill({ json: { items: [], next: null, task: null } });
    if (path === "/api/bots") {
      const room = rooms.find(({ id }) => id === query.get("room"));
      const turns = [
        {
          id: "one",
          seq: "1",
          actor: "Mira",
          text: "Check the agenda.",
          state: "completed",
          result: "The team review starts at 11.",
        },
      ];
      return route.fulfill({ json: room ? { room, turns } : { workspace: false, bots, rooms } });
    }
  }
  if (host === origin && path === "/api/chat" && req.method() === "POST") {
    const body = req.postDataJSON();
    posts.push(body);
    const headers = { "x-conversation-id": "0" };
    if (body.messages[0].content === "Prepare an email")
      return route.fulfill({
        headers,
        body:
          "Draft for review · gmail · Studio\n\nTo · mira@example.test\nSubject · Design review\nBody · Can we meet on Friday at 11?\n\nExpires 2026-12-18T11:30:00.000Z\n\nShould I send this email? Reply “yes, send it” or “haan bhej do” to confirm, or “no, cancel” to stop.\n\nDraft ref " +
          draft,
      });
    if (body.messages[0].content === "no, cancel")
      return route.fulfill({ headers, body: "Canceled. Nothing was sent." });
    if (body.messages[0].content === "Check availability")
      return route.fulfill({
        status: 409,
        body: "internal-canary",
        headers: { "x-turn-state": "failed", "x-turn-notice": "busy" },
      });
  }
  failures.push("Unexpected request " + req.method() + " " + path);
  return route.abort();
}

// Check geometry before Playwright gets a chance to auto-scroll a covered
// control into view. Test both edges against overlays and clipped ancestors.
async function hit(locator, min = 44) {
  await locator.waitFor();
  const box = await locator.evaluate((el) => {
    const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
    const { offsetTop, height: available } = visualViewport;
    return {
      left,
      top,
      width,
      height,
      visible: left >= 0 && right <= innerWidth && top >= offsetTop && bottom <= offsetTop + available,
      clear: [left + 4, right - 4].every((x) => el.contains(document.elementFromPoint(x, top + height / 2))),
    };
  });
  assert(
    box.visible && box.clear && box.width >= min && box.height >= min,
    locator + " " + JSON.stringify(box),
  );
}

// Reproduce a panned visual viewport: dvh and the layout viewport do not shrink.
async function keyboard(page, open) {
  await page.evaluate((show) => {
    const viewport = window.visualViewport;
    for (const [key, value] of Object.entries({ height: 406, offsetTop: 12 })) {
      if (show) Object.defineProperty(viewport, key, { configurable: true, value });
      else delete viewport[key];
    }
    viewport.dispatchEvent(new Event("resize"));
  }, open);
  await page.waitForFunction(
    (show) => Boolean(document.querySelector(".app-shell[data-keyboard]")) === show,
    open,
  );
  assert.equal(await page.locator("nav[aria-label=Primary]").isVisible(), !open);
}

// The application buffers the terminal stream until its receipt is complete.
// Deliver chunks separately and inspect the actual UI before and after commit.
async function longThread({ page, chat, log, button, settle, capture, posts, close, width, height }) {
  const message = "कल सुबह ६ बजे की बात याद रखना।\nPehle poori report dekhna,\nफिर मुझसे पूछना।";
  const stay = async () => {
    await settle();
    assert.equal(await chat.inputValue(), message);
    assert.equal(new URL(page.url()).pathname, "/dashboard/c/0");
    assert.equal(await log.evaluate((el) => el.scrollTop), 0);
    await hit(chat);
    await hit(button("Send"));
  };
  await page.goto(origin + "/dashboard/c/0");
  await chat.waitFor();
  await log.getByRole("link", { name: "Open review notes" }).waitFor();
  await settle();
  assert(await log.evaluate((el) => el.scrollHeight > 3 * el.clientHeight && el.scrollTop > 0));
  await chat.focus();
  await keyboard(page, true);
  await log.evaluate((el) => {
    el.scrollTop = 0;
  });
  await settle();
  await chat.fill(message);
  await stay();
  await chat.evaluate((el) => {
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "पूछ" }));
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        bubbles: true,
        isComposing: true,
        cancelable: true,
      }),
    );
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "पूछना" }));
    // On WebKit a composition-confirming Enter can follow compositionend.
    const commit = new KeyboardEvent("keydown", {
      key: "Enter",
      code: "Enter",
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(commit, "keyCode", { value: 229 });
    el.dispatchEvent(commit);
  });
  await settle();
  assert.equal(posts.length, 0, "IME must not send");
  await stay();
  await capture("draft-ime");
  await chat.blur();
  await keyboard(page, false);
  await button("Menu").tap();
  await page.getByRole("dialog", { name: "Hedwigs" }).waitFor();
  await close("Menu");
  await chat.focus();
  await stay();
  await page.setViewportSize({ width: height, height: width });
  await stay();
  await page.setViewportSize({ width, height });
  await stay();
  const meta = await page.locator('meta[name="viewport"]').getAttribute("content");
  assert.doesNotMatch(meta, /user-scalable=no|maximum-scale=1(?:[, ]|$)/);
  if (!useWebKit) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.6 });
    await page.waitForFunction(() => visualViewport.scale > 1.4);
    assert.equal(await page.locator(".app-shell[data-keyboard]").count(), 0);
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await cdp.detach();
  } else {
    await page.evaluate(() => {
      const v = visualViewport;
      Object.defineProperty(v, "scale", { configurable: true, value: 1.6 });
      Object.defineProperty(v, "height", { configurable: true, value: 360 });
      v.dispatchEvent(new Event("resize"));
    });
    await settle();
    assert.equal(await page.locator(".app-shell[data-keyboard]").count(), 0);
    await page.evaluate(() => {
      delete visualViewport.scale;
      delete visualViewport.height;
      visualViewport.dispatchEvent(new Event("resize"));
    });
  }
  await stay();
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    const target = "Stream the fixture";
    let id;
    const chunks = new TextEncoder();
    window.fetch = async (resource, options) => {
      const url = new URL(resource, location.href);
      if (url.origin === location.origin && url.pathname === "/api/chat") {
        const body = options?.method === "POST" ? JSON.parse(options.body) : null;
        if (body?.messages?.[0]?.content === target && body.conversationId === "0") {
          id = body.requestId;
          return new Response(null, {
            status: 202,
            headers: {
              "x-conversation-id": "0",
              "x-can-stop": "1",
              "x-turn-state": "running",
              "x-turn-version": "1",
              "x-request-id": id,
            },
          });
        }
        if (id && url.searchParams.get("requestId") === id && options?.method !== "POST") {
          const first = "One verified ",
            last = "result.";
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(chunks.encode(first));
                window.finishSynthetic = () => {
                  controller.enqueue(chunks.encode(last));
                  controller.close();
                };
              },
            }),
            {
              headers: {
                "x-conversation-id": "0",
                "x-request-id": id,
                "x-turn-state": "completed",
                "x-turn-version": "2",
                "x-turn-bytes": String(chunks.encode(first + last).length),
              },
            },
          );
        }
      }
      return original(resource, options);
    };
  });
  await chat.fill("Stream the fixture");
  await button("Send").tap();
  const stop = button("Stop request");
  await stop.waitFor();
  await page.waitForFunction(() => typeof window.finishSynthetic === "function");
  await hit(stop);
  await chat.focus();
  await keyboard(page, true);
  await log.evaluate((el) => {
    el.scrollTop = 0;
  });
  await settle();
  await chat.fill(message);
  await stay();
  await hit(stop);
  await hit(button("Stop and send instead"));
  await capture("stream-scrollback");
  await page.evaluate(() => window.finishSynthetic());
  await log.getByText("One verified result.", { exact: true }).waitFor();
  await stay();
  await stop.waitFor({ state: "hidden" });
  assert.equal(await button("Send").isEnabled(), true);
  await keyboard(page, false);
  await chat.fill("Prepare an email");
  await chat.press("Enter");
  const preview = log.getByRole("status").filter({ hasText: "Should I send this email?" });
  await preview.waitFor();
  await settle();
  await hit(preview, 20);
  assert.match(await preview.innerText(), /mira@example.test[\s\S]*Design review[\s\S]*Friday at 11/);
  assert(await chat.evaluate((el) => el === document.activeElement));
  await keyboard(page, true);
  await chat.fill("no, cancel");
  await settle();
  await hit(chat);
  await hit(button("Send"));
  await log.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await hit(preview, 20);
  await capture("review-focus");
  await button("Send").tap();
  await log.getByText("Canceled. Nothing was sent.").waitFor();
  assert.equal(posts.length, 2);
  assert.equal(posts[1].draftRef, draft);
  await keyboard(page, false);
  await hit(button("Menu"));
  assert.deepEqual(failures, []);
  console.log(
    width,
    useWebKit ? "WebKit, simulated pinch" : "Chromium, CDP page scale",
    "long thread passed",
  );
}

async function check(width, height) {
  const mobile = width < 768;
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: "reduce",
    timezoneId: "UTC",
    serviceWorkers: "block",
  });
  const posts = [];
  page.on("pageerror", (e) => {
    console.error(e.message);
    failures.push(e.message);
  });
  await page.route("**/*", (route) => intercept(route, posts));
  await page.clock.setFixedTime(new Date("2026-12-17T11:30:00Z"));
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const chat = page.getByLabel("Message Hedwigs");
  const log = page.getByRole("log", { name: "Conversation" });
  const nav = page.getByRole("navigation", { name: "Primary" });
  const dialog = page.getByRole("dialog");
  const close = async (trigger) => {
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    // The dialog leaves the accessibility tree before the backdrop finishes
    // closing. Hit tests should run after the exit transition.
    await page.evaluate(async () => {
      const finite = document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime));
      await Promise.allSettled(finite.map((a) => a.finished));
    });
    await settle();
    await page.waitForFunction(
      (button) => button === document.activeElement,
      await button(trigger).elementHandle(),
      { timeout: 2000 },
    );
  };
  async function settle() {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
  }
  async function capture(label) {
    await settle();
    const clip = await page.evaluate(() => {
      const { offsetTop: y, height } = visualViewport;
      return { x: 0, y, width: innerWidth, height };
    });
    await page.screenshot({ path: join(dir, width + "-" + label + ".png"), animations: "disabled", clip });
    assert.deepEqual(failures, []);
    assert.equal(clip.width, width);
    const wide = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "body,.app-shell,.app-content,main,[role=log],[role=dialog],.letter-home,.letter-composer,.letter-footer",
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.tagName, el.className, el.scrollWidth, el.clientWidth]),
    );
    assert.deepEqual(wide, [], label + " horizontal overflow " + JSON.stringify(wide));
    console.log(width, label);
  }

  if (interaction) {
    await longThread({ page, chat, log, button, settle, capture, posts, close, width, height });
    await page.close();
    return;
  }
  await page.goto(origin + "/dashboard");
  await chat.waitFor();
  await capture("home");
  await hit(chat);
  await hit(button("Send"));
  await hit(page.locator("label.letter-attach"));
  assert(await button("Send").isDisabled());
  const history = page.getByRole("link", { name: "Friday’s design review" });
  if (mobile) {
    await page.getByRole("button", { name: /Prep a meeting/ }).tap();
    assert.equal(await chat.inputValue(), "Prepare me for my next meeting today");
    await keyboard(page, true);
    await capture("compose-keyboard-emulated");
    await hit(chat);
    await hit(button("Send"));
    await keyboard(page, false);
    await chat.fill("");
    if (width === 390) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34 } });
      await page.evaluate(() => document.documentElement.classList.add("dark"));
      await capture("safe-area-dark");
      assert((await button("Menu").boundingBox()).y >= 47);
      const tab = await nav.getByRole("link").first().boundingBox();
      assert(tab.y + tab.height <= height - 34);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: {} });
      await cdp.detach();
      await page.evaluate(() => document.documentElement.classList.remove("dark"));
    }
    await hit(button("Menu"));
    await hit(page.getByRole("link", { name: "New chat" }));
    assert.equal(await nav.getByRole("link").count(), 5);
    for (const link of await nav.getByRole("link").all()) await hit(link);
    assert.equal(await nav.locator("[aria-current=page]").getAttribute("href"), "/dashboard");
    await button("Menu").press("Enter");
    await page.getByRole("dialog", { name: "Hedwigs" }).waitFor();
    await capture("menu");
    await close("Menu");
    await button("Menu").tap();
  } else {
    assert(await nav.isHidden());
    assert(await button("Menu").isHidden());
    assert(await page.getByRole("complementary").isVisible());
  }
  for (const href of ["/calendar", "/team", "/subscriptions", "/scheduled", "/settings/billing"])
    assert(await page.locator('a[href="' + href + '"]').isVisible(), href);
  await history.click();
  const source = page.getByRole("link", { name: "Open review notes" });
  await source.waitFor();
  await capture("history");
  await hit(source, mobile ? 44 : 14);
  assert(
    await log
      .locator("pre")
      .evaluate((el) => el.scrollWidth <= el.clientWidth || getComputedStyle(el).overflowX === "auto"),
  );
  assert.equal(await source.getAttribute("href"), "https://example.test/notes");
  assert.equal(await source.getAttribute("rel"), "noreferrer");
  await hit(chat);
  await hit(button("Send"));
  assert(await log.evaluate((el) => el.scrollHeight > 3 * el.clientHeight && el.scrollTop > 0));
  if (mobile) {
    await chat.focus();
    await keyboard(page, true);
    await settle();
    await hit(source);
    await log.evaluate((el) => {
      el.scrollTop = 0;
    });
    await settle();
    await chat.fill("Summarize the earlier notes.\n".repeat(8));
    await capture("keyboard-emulated");
    assert.equal(await log.evaluate((el) => el.scrollTop), 0);
    await hit(chat);
    await hit(button("Send"));
    const name = "fictional-meeting-notes-".repeat(4) + ".txt";
    await page
      .getByLabel("Attach text file")
      .setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("Sample only") });
    const remove = button("Remove " + name);
    await hit(remove);
    await hit(button("Send"));
    await remove.click();
    await keyboard(page, false);
  }
  await chat.fill("Prepare an email");
  await chat.press("Enter");
  const preview = log.getByRole("status").filter({ hasText: "Should I send this email?" });
  await preview.waitFor();
  await capture("approval");
  await hit(preview, 20);
  assert.match(
    await preview.innerText(),
    /To · mira@example.test\nSubject · Design review\nBody · Can we meet on Friday at 11\?/,
  );
  assert.equal(await page.getByRole("button", { name: /^(Approve|Reject)$/ }).count(), 0);
  assert.equal(await page.getByText(draft).count(), 0);
  await chat.fill("no, cancel");
  await button("Send").click();
  await log.getByText("Canceled. Nothing was sent.").waitFor();
  assert.equal(posts[1].draftRef, draft);
  assert.equal(posts[1].conversationId, "0");
  assert.equal(posts[0].attachment, undefined);
  await chat.fill("Check availability");
  await chat.press("Enter");
  await page.getByRole("alert").filter({ hasText: "service is busy" }).waitFor();
  await capture("error");
  await hit(page.getByRole("alert"), 16);
  await hit(chat);
  assert.equal(await chat.inputValue(), "Check availability");
  assert.equal(await page.getByText("internal-canary").count(), 0);
  assert.deepEqual(
    posts.map((post) => post.draftRef),
    [undefined, draft, undefined],
  );

  await page.locator('main a[href="/dashboard?room=roster"]').click();
  await button("New group").waitFor();
  await capture("bots");
  await page.getByRole("link", { name: /Design team/ }).click();
  await log.getByText("The team review starts at 11.").waitFor();
  await button("@Mira").click();
  const message = page.getByLabel("Your message");
  assert.equal(await message.inputValue(), "@Mira ");
  await capture("group");
  if (mobile) {
    await message.focus();
    await keyboard(page, true);
    await hit(message);
    await hit(button("Send message"));
    await keyboard(page, false);
  }

  if (width === 390) {
    await page.goto(origin + "/dashboard?room=bot-direct");
    await page.getByText("Private · analyst").waitFor();
    await page.getByRole("link", { name: "Open reply" }).waitFor();
    await capture("private");
  }
  const select = async (path, heading) => {
    const links = mobile ? nav : page.getByRole("complementary");
    await links.locator('a[href="/' + path + '"]').click();
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    if (mobile) assert.equal(await nav.locator("[aria-current=page]").getAttribute("href"), "/" + path);
    await capture(path);
  };
  await select("activity", "Activity");
  await hit(button("Discard draft"), 20);
  await page.getByRole("link", { name: "Review the launch plan" }).click();
  await page.getByText("Can we review the design notes tomorrow?").waitFor();
  await hit(button("Reply"), mobile ? 44 : 20);
  await capture("email-source");
  if (mobile) {
    const priority = page.getByRole("group", { name: "Priority" }).getByRole("button");
    assert.equal(await priority.count(), 4);
    for (const control of await priority.all()) await hit(control);
    await button("Reply").press("Enter");
    const body = dialog.getByLabel("Message body");
    await body.waitFor();
    assert.equal(await dialog.getByLabel("To", { exact: true }).inputValue(), "maya@example.test");
    assert.equal(await dialog.getByLabel("Subject").inputValue(), "Re: Review the launch plan");
    await body.fill("Friday works for me.");
    await keyboard(page, true);
    await body.scrollIntoViewIfNeeded();
    await hit(body);
    await capture("reply-keyboard-emulated");
    // Only inspect reachability. Never invoke a send, scheduling or save operation.
    for (const name of ["Send", "Send later", "Save draft"]) {
      const action = dialog.getByRole("button", { name, exact: true });
      await action.scrollIntoViewIfNeeded();
      await hit(action);
    }
    await keyboard(page, false);
    await close("Reply");
  }
  await select("automations", "Automations");
  await button("Test routine").click();
  await button("Preview routine").waitFor();
  await capture("routine");
  await select("integrations", "Connectors");
  for (const name of ["Pending", "Ask AI"]) {
    await hit(button(name), mobile ? 44 : 20);
    await button(name).click();
    await dialog.getByRole("heading", { name: name === "Pending" ? "Pending actions" : "Ask AI" }).waitFor();
    await capture(name === "Pending" ? "pending" : "ask");
    if (mobile) {
      await hit(dialog.getByRole("button", { name: "Close" }));
      if (name === "Ask AI") {
        await dialog.getByLabel("Message Hedwigs").focus();
        await keyboard(page, true);
        await capture("ask-keyboard-emulated");
        await hit(dialog.getByLabel("Message Hedwigs"));
        await hit(dialog.getByLabel("Send message"));
        await keyboard(page, false);
      }
    }
    await close(name);
  }
  await select("settings", "Personal settings");
  const memory = page.getByLabel("Memory text");
  await memory.evaluate((el) => el.closest("section").scrollIntoView({ block: "start" }));
  await capture("memory");
  await hit(memory, 20);
  await page.getByRole("link", { name: /Export or manage deletion/ }).click();
  await button("Preview personal data").waitFor();
  await capture("account");
  if (mobile) assert.equal(await nav.locator("[aria-current=page]").getAttribute("href"), "/settings");
  const paths = [
    "subscriptions",
    "scheduled",
    "calendar",
    "team?workspace",
    "settings/organization/audit?workspace",
  ];
  if (width === 390)
    paths.push(
      "settings/billing",
      "settings/organization/security?workspace",
      "settings/organization/analytics?workspace",
    );
  for (const path of paths) {
    await page.goto(origin + "/" + path);
    await page.locator(".app-content").waitFor();
    if (path === "calendar") {
      await hit(button("New event"), 20);
      await page
        .getByRole("button", { name: /Design review/ })
        .evaluate((el) => (el.closest(".overflow-y-auto").scrollTop = 7 * 48));
    }
    if (path.startsWith("team")) {
      await page.getByRole("button", { name: /Design review/ }).click();
      await hit(page.getByLabel("Write a reply"), 20);
    }
    if (path.includes("audit")) await hit(button("Details").first(), mobile ? 44 : 16);
    await capture(path.split("?")[0].split("/").pop());
    if (path === "calendar" && mobile) {
      await button("New event").click();
      const title = dialog.getByLabel("Event title");
      await title.fill("Weekly design review");
      await keyboard(page, true);
      await capture("event-keyboard-emulated");
      await hit(title);
      await hit(dialog.getByRole("button", { name: "Close" }));
      await keyboard(page, false);
      await close("New event");
    }
  }
  await page.close();
}
try {
  for (const [width, height] of [[390, 844], [360, 740], [430, 932], ...(interaction ? [] : [[1366, 850]])])
    await check(width, height);
} finally {
  await browser.close();
}
console.log("Mobile website checks passed.", dir);
