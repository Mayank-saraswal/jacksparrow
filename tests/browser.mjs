import { build } from "vite";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
async function checkReportRoutines(page, width, capture) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const actions = () => page.evaluate(() => window.routineActions ?? []);
  const row = page.getByRole("article").filter({ hasText: /Version \d+/ });
  const control = (name) => row.getByRole("button", { name, exact: true });
  const combo = (name) => page.getByRole("combobox", { name, exact: true });
  const select = (label, value) => combo(label).selectOption(value);
  await page.goto("http://fixture.test/automations");
  await button("Test routine").press("Enter");
  await select("Report", "reply");
  await page.getByText(/Set up an email reply watch/).waitFor();
  assert(await button("Preview routine").isDisabled());
  await page.goto("http://fixture.test/automations?routines");
  await button("Test routine").waitFor();
  assert.equal(await combo("Report").count(), 0);
  await button("Test routine").click();
  await select("Report", "reply");
  const watch = combo("Reply watch");
  assert.deepEqual(await watch.locator("option").allTextContents(), ["Choose an active watch", "Launch plan"]);
  assert(await button("Preview routine").isDisabled());
  await watch.selectOption({ label: "Launch plan" });
  await select("Show reports in", "chat");
  assert.deepEqual(await actions(), []);
  if (width < 600) await page.setViewportSize({ width: 320, height: 760 });
  await capture("routine-test");
  await button("Preview routine").click();
  await control("Enable routine").waitFor();
  const reply = { skill: "reply", trigger: "after_reply", time: "09:00", zone: "UTC", watchId: "synthetic-watch-0", destination: "chat" };
  const id = "synthetic-routine";
  assert.deepEqual(await actions(), [{ action: "preview", spec: reply }]);
  assert.equal(await row.getByRole("status").filter({ hasText: "Sample only" }).textContent(),
    "Sample only\nLaunch plan · https://mail.google.com/mail/u/0/#inbox/launch.\nOne unread reply. No email will be sent.");
  assert.equal(await row.getByRole("link").getAttribute("href"), "https://mail.google.com/mail/u/0/#inbox/launch");
  assert.equal(await row.getByRole("button", { name: /^(Activate|Resume|Approve|Reject)$/ }).count(), 0);
  assert.doesNotMatch(await row.innerText(), /synthetic-|proof/);
  await capture("routine-preview");
  await control("Edit routine").click();
  assert.equal(await control("Enable routine").count(), 0);
  await select("Check for a report", "daily");
  await row.getByLabel("Daily at (UTC)").fill("15:45");
  await control("Preview routine").click();
  assert.deepEqual((await actions()).at(-1), {
    action: "preview", spec: { ...reply, trigger: "daily", time: "15:45" }, target: { id, version: 1 },
  });
  await control("Enable routine").press("Enter");
  assert.deepEqual((await actions()).at(-1), { action: "enable", id, version: 2, proof: "synthetic-proof-2" });
  assert.equal(await row.getByRole("link", { name: "Open private chat" }).getAttribute("href"), "/dashboard/c/reports");
  assert.equal(await control("Edit routine").count(), 0);
  await control("Pause").click();
  await control("Resume").click();
  await control("Pause").click();
  await control("Edit routine").click();
  assert.equal(await control("Resume").count(), 0);
  await select("Report", "upcoming");
  await select("Show reports in", "activity");
  await control("Preview routine").click();
  await row.getByText("Upcoming reminders").waitFor();
  assert.deepEqual((await actions()).slice(-4), [
    { action: "pause", id, version: 3 },
    { action: "resume", id, version: 4 },
    { action: "pause", id, version: 5 },
    { action: "preview", target: { id, version: 6 }, spec: { skill: "upcoming", trigger: "daily", time: "15:45", zone: "UTC", destination: "activity" } },
  ]);
  await row.getByText("Recent history").click();
  await row.getByText("Resumed · Dec 17", { exact: true }).waitFor();
  await capture("routine-history");
  await page.clock.setFixedTime(new Date("2026-12-17T11:50:00Z"));
  await control("Enable routine").click();
  await row.getByText(/Preview expired/).waitFor();
  assert.equal((await actions()).length, 7);
  await control("Edit routine").click();
  await control("Preview routine").waitFor();
  await control("Close editor").click();
  await control("Decline").click();
  assert.deepEqual((await actions()).at(-1), { action: "cancel", id, version: 7 });
  assert.equal(await row.getByRole("button").count(), 0);
  if (width < 600) await page.setViewportSize({ width, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-17T11:30:00Z"));
  await page.reload();
  await button("Test routine").click();
  await select("Report", "reply");
  await watch.selectOption({ label: "Launch plan" });
  await button("Preview routine").click();
  await control("Enable routine").waitFor();
  await page.evaluate(() => { window.revokeOnEnable = true; });
  await control("Enable routine").click();
  await row.getByRole("alert").filter({hasText: "source changed"}).waitFor();
  assert.equal((await actions()).length, 1);
  await page.evaluate(() => window.pauseRoutineWatch());
  await row.getByText(/watch is no longer available/).waitFor();
  assert.equal(await control("Enable routine").count(), 0);
  assert.equal(await row.getByRole("link").count(), 0);
  await control("Edit routine").click();
  assert(await control("Preview routine").isDisabled());
  await select("Report", "upcoming");
  assert(await control("Preview routine").isEnabled());
  assert.equal((await actions()).length, 1);
  await page.goto("http://fixture.test/activity?routines");
  await control("Stop run").waitFor();
  await control("Pause").waitFor();
  assert.equal(await row.getByRole("link", { name: "Open Gmail thread" }).getAttribute("href"),
    "https://mail.google.com/mail/u/0/#inbox/launch");
  assert.equal(await row.locator('a[href*="example.invalid"]').count(), 0);
  await control("Stop run").click();
  await control("Cancel routine").click();
  assert.deepEqual(await actions(), [{ action: "stop_run", id, version: 1 }, { action: "cancel", id, version: 2 }]);
  assert.equal(await page.evaluate(() => window.lastChange), undefined);
  console.log(width, "report previews, source selection, bound enablement, expiry and lifecycle passed");
}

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
        "@/app/actions/demo-login",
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
const dir = process.env.SCREEN_DIR??"docs/screens";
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
    page.setDefaultTimeout(16000);
    await page.clock.setFixedTime(new Date("2026-12-17T11:30:00Z"));
    let poll=0, key, recovery=false, offline=false;
    const observed={id:"33333333-3333-4333-8333-333333333333",version:2};
    const failures = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await page.route("**/*", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if(path==="/api/chat"&&route.request().method()==="GET"){
        const q=new URL(route.request().url()).searchParams
        if(q.has("resume")){
          if(offline)return route.fulfill({status:503});
          return route.fulfill({json:{items:recovery?[{...observed,state:"running",conversation:"fixture",canStop:true}]:[],next:null,task:null}});
        }
        assert.equal(q.get("requestId"),key)
        assert.equal(q.get("after"),"3")
        return poll++===0?route.fulfill({status:304}):route.fulfill({body:"Recovered response",headers:{"x-conversation-id":"fixture"}})
      }
      if(path==="/api/chat"&&route.request().method()==="DELETE"){
        const params=new URL(route.request().url()).searchParams;
        assert.equal(params.get("requestId"),observed.id);
        assert.equal(params.get("version"),"2");
        assert.equal(params.get("conversationId"),"fixture");
        recovery=false;
        return route.fulfill({status:409,headers:{"x-turn-state":"canceled"}});
      }
      if(path==="/api/chat"&&route.request().postDataJSON().redirect){
        const next=route.request().postDataJSON();
        assert.equal(next.conversationId,"fixture");
        assert.deepEqual(next.redirect,observed);
        assert.equal(next.draftRef,undefined);
        recovery=false;
        return route.fulfill({body:"Shorter summary ready",headers:{"x-conversation-id":"fixture"}});
      }
      if(path==="/api/chat"&&route.request().postDataJSON().messages[0].content==="Fetch result"){
        key=route.request().postDataJSON().requestId
        assert.match(key,/^[a-f0-9-]{36}$/)
        return route.fulfill({status:202,headers:{"x-turn-version":"3"}})
      }
      if(path==="/api/chat"&&route.request().postDataJSON().messages[0].content==="Capacity"){
        return route.fulfill({status:409,body:"private-provider-canary",headers:{"x-turn-state":"failed","x-turn-notice":"busy"}})
      }
      if(path==="/api/chat"&&route.request().postDataJSON().messages[0].content==="Slow request"){
        await new Promise(resolve=>setTimeout(resolve,1500))
        return route.abort()
      }
      if(path==="/api/chat" && route.request().postDataJSON().messages[0].content==="Draft email")return route.fulfill({body:"Draft for review · gmail · sample\n\nTo · person@example.test\nSubject · Launch plan\nBody · Can we meet on Friday?\n\nExpires 2026-12-18T11:30:00.000Z\n\nShould I send this email? Reply “yes, send it” or “haan bhej do” to confirm, or “no, cancel” to stop.\n\nDraft ref 11111111-1111-4111-8111-111111111111",headers:{"x-conversation-id":"fixture"}})
      if(path==="/api/chat"&&route.request().postDataJSON().draftRef)return route.fulfill({body:"Approved. I’ll confirm the outcome in Activity.",headers:{"x-conversation-id":"fixture"}})
      if (path === "/api/chat")
        return route.fulfill({
          body: "Reminder set for Dec 18, 2026, 9:00 AM (UTC).",
          headers: { "x-conversation-id": "fixture" },
        });
      const font = output.output.find(
        (entry) => entry.type === "asset" && entry.fileName.endsWith(".woff2") && path === "/" + entry.fileName,
      );
      if (font)
        return route.fulfill({ contentType: "font/woff2", body: Buffer.from(font.source) });
      if (path === "/app.js")
        return route.fulfill({ contentType: "text/javascript", body: js });
      if (/^\/(fonts|logo|images)\/[a-zA-Z0-9._-]+$/.test(path)) {
        const mime = {
          svg: "image/svg+xml",
          png: "image/png",
          webp: "image/webp",
          woff2: "font/woff2",
        }[path.split(".").pop()];
        return route.fulfill({
          contentType: mime,
          body: readFileSync("public" + path),
        });
      }
      return route.fulfill({
        contentType: "text/html",
        body:
          "<!doctype html><meta charset=utf-8><style>" +
          styles +
          '</style><div id="root"></div><script type="module" src="/app.js"></script>',
      });
    });
    const capture = async (key) => {
      await page.evaluate(() => document.fonts.ready);
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      await page.screenshot({ path: dir + "/" + name + "-" + key + ".png" });
    };
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("http://fixture.test/");
    await page.getByText("Sleep more, inbox less").waitFor();
    await page.getByRole("heading", { name: /that runs your inbox and calendar/ }).waitFor();
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: /Try it now/ }).getAttribute("href"), "/sign-up");
    assert.equal(await page.locator(".valley").count(), 0);
    await page.getByAltText("Hedwigs Inbox Feature").evaluate((img) => img.decode());
    const checkTypography = async () => {
      const result = await page.evaluate(async () => {
        await document.fonts.ready;
        const title = document.querySelector("h1");
        const input = title.querySelector("input");
        const label = document.querySelector(".classic-landing .font-mono");
        const families = [title, input, label].map((el) =>
          getComputedStyle(el).fontFamily.split(",")[0].replaceAll('"', ""),
        );
        const loaded = Array.from(document.fonts)
          .filter((font) => font.status === "loaded")
          .map((font) => font.family.replaceAll('"', ""));
        const box = input.getBoundingClientRect();
        return {
          families,
          loaded: families.every((family) => loaded.includes(family)),
          fits: title.scrollWidth <= title.clientWidth && box.left >= 0 && box.right <= innerWidth,
        };
      });
      assert.deepEqual(result, { families: ["Geist", "Geist", "Geist Mono"], loaded: true, fits: true });
    };
    await checkTypography();
    await capture("landing");
    if (width < 600) {
      await page.setViewportSize({ width: 320, height: 660 });
      await checkTypography();
      await capture("narrow-dark");
      await page.setViewportSize({ width, height });
    } else {
      await page.getByRole("link", { name: "Pricing", exact: true }).click();
      await page.waitForURL("**/#pricing");
    }
    await page.getByRole("link", { name: /see how it works/ }).click();
    await page.waitForURL("**/#features");
    await page.getByText("How does the AI keep me in control?").click();
    assert.equal(await page.locator("details[open]").count(), 1);
    await page.getByText("Can I use Hedwigs from my phone?").click();
    await page.getByText(/Telegram and WhatsApp are for optional notifications only/).waitFor();
    await page.goto("http://fixture.test/?planner=1");
    await page.getByText(/No account or app access needed/).waitFor();
    await page.goto("http://fixture.test/?planner");
    await page.getByText(/account sync are paused/).waitFor();
    await page.getByRole("button", { name: "Weekdays", exact: true }).click();
    await page.getByText(/Fri, Dec 18, 2026/).waitFor();
    await page.getByText(/Mon, Dec 21, 2026/).waitFor();
    await capture("planner");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download these 3 events" }).click();
    const file = await download;
    assert.equal(file.suggestedFilename(), "hedwigs-reminders.ics");
    const body = readFileSync(await file.path(), "utf8");
    assert.equal(body.match(/BEGIN:VEVENT/g)?.length, 3);
    assert(body.includes("DTSTART:20261221T083000Z"));
    await page
      .getByLabel("Plan reminders", { exact: true })
      .fill("Kal shaam 7 baje yaad dilana ki walk");
    await page.getByLabel("Preview reminders").click();
    await page.getByText("Download one event").waitFor();
    assert.equal(await page.locator('a[href^="/sign"]').count(), 0);
    console.log(
      name,
      "device-only planner, local times and calendar export passed",
    );
    await page.goto("http://fixture.test/?signed");
    await page.getByRole("link", { name: "Dashboard", exact: true }).waitFor();
    assert(await page.getByLabel("Continue to chat").isDisabled());
    await page.getByLabel("Ask Hedwigs").fill("Check my personal notes");
    assert(await page.getByLabel("Continue to chat").isEnabled());
    await page.getByLabel("Continue to chat").click();
    await page.waitForURL("http://fixture.test/dashboard");
    await page.getByLabel("Message Hedwigs").waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector("textarea")?.value === "Check my personal notes",
    );
    assert(
      await page.getByRole("button", { name: /Prep a meeting/ }).isDisabled(),
    );
    await page.reload();
    await page.getByText("Hello, Mayank.").waitFor();
    assert.equal(await page.getByLabel("Message Hedwigs").inputValue(), "");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    console.log(
      name,
      "original landing, local fonts, section links, FAQ and one-time private chat draft passed",
    );
    await page.goto("http://fixture.test/dashboard?mail=priorities")
    await page.waitForFunction(()=>document.querySelector("textarea")?.value==="Summarize my priority emails")
    assert.equal(await page.locator('a[href="/inbox"]').count(),0)
    await page.goto("http://fixture.test/dashboard");
    await page.getByText("Hello, Mayank.").waitFor();
    const composer = page.getByLabel("Message Hedwigs");
    const quick = page.getByRole("button", { name: /Prep a meeting/ });
    await page.getByText("Thursday, December 17", { exact: true }).waitFor();
    await page
      .locator(".letter-stamp img")
      .first()
      .evaluate((el) => el.decode());
    await capture("chat");
    await quick.focus();
    await page.keyboard.press("Enter");
    assert.equal(
      await composer.inputValue(),
      "Prepare me for my next meeting today",
    );
    assert(await composer.evaluate((el) => el === document.activeElement));
    assert(await page.getByLabel("Send", { exact: true }).isEnabled());
    await composer.fill("My unsent draft");
    assert(await quick.isDisabled());
    await composer.fill("");
    await page.getByLabel("Attach text file").setInputFiles({
      name: "budget.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("sample"),
    });
    const remove = page.getByRole("button", { name: "Remove budget.txt" });
    await remove.waitFor();
    assert(await quick.isDisabled());
    await remove.click();
    assert(await quick.isEnabled());
    if (width < 600) {
      await page.setViewportSize({ width: 320, height: 660 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.evaluate(() => document.documentElement.classList.add("dark"));
      await capture("chat-dark");
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      const drawer = page.getByRole("dialog", { name: "Hedwigs" });
      await drawer.waitFor();
      await capture("navigation-dark");
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "hidden" });
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Menu",
      );
      await page.evaluate(() =>
        document.documentElement.classList.remove("dark"),
      );
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
    await page.getByRole("button", { name: "Remind me" }).click();
    await page.getByLabel("Message Hedwigs").pressSequentially("call Mia");
    assert.equal(
      await composer.inputValue(),
      "Remind me tomorrow morning to call Mia",
    );
    await page.keyboard.press("Enter");
    await page.getByText(/Reminder set for/).waitFor();
    await composer.fill("Draft email")
    await composer.press("Enter")
    await page.getByText(/Should I send this email/).waitFor()
    assert.equal(await page.getByRole("button",{name:/^(Approve|Reject)$/}).count(),0)
    await capture("chat-permission")
    await composer.fill("haan bhej do")
    const request=page.waitForRequest("**/api/chat")
    await composer.press("Enter")
    assert.equal((await request).postDataJSON().draftRef,"11111111-1111-4111-8111-111111111111")
    await page.getByText(/confirm the outcome in Activity/).waitFor()
    await composer.fill("Fetch result")
    await composer.press("Enter")
    await page.getByText("Recovered response").waitFor()
    assert.equal(poll,2)
    await composer.fill("Capacity")
    await composer.press("Enter")
    await page.getByText(/The service is busy/).waitFor()
    assert.equal(await page.getByText("private-provider-canary").count(),0)
    await composer.fill("Slow request")
    await composer.press("Enter")
    await page.getByRole("button",{name:"Stop waiting"}).click()
    await page.getByText(/Couldn’t confirm a result/).waitFor()
    recovery=true;offline=true;
    await page.goto("http://fixture.test/dashboard?recover");
    const retry=page.getByRole("button",{name:"Reconnect"});
    await retry.waitFor();
    offline=false;await retry.click();
    const stop=page.getByRole("button",{name:"Stop request"});
    await stop.waitFor();
    await composer.fill("pehle wali rok do, sirf summary");
    await capture("steer");
    await composer.press("Enter");
    await page.getByText("Shorter summary ready").waitFor();
    assert.equal(recovery,false);
    recovery=true;await page.reload();
    await stop.click();
    await page.getByText("Stopped.",{exact:true}).waitFor();
    assert.equal(recovery,false);
    recovery=true;await page.reload();
    await stop.waitFor();
    await composer.fill("Is run ko stop karo");
    await composer.press("Enter");
    await page.getByText("Stopped.",{exact:true}).waitFor();
    assert.equal(recovery,false);
    console.log(name,"offline recovery, cold reload, exact stop and Hinglish redirect passed");
    if (width < 600) {
      await page.getByLabel("Menu", { exact: true }).click();
      await page.getByRole("dialog", { name: "Hedwigs" }).waitFor();
    }
    await page.getByText("Subscriptions", { exact: true }).click();
    await page.getByText("$58.97").waitFor();
    await capture("calendar");
    // Optionally sample the native CSS flip at 30 fps for the demo.
    const frames = width < 600 && process.env.CALENDAR_FRAMES;
    let index = 0;
    const record = async (seconds) => {
      const png = await page.screenshot();
      for (let n = 0; n < seconds * 30; n++)
        writeFileSync(
          frames + "/" + String(index++).padStart(3, "0") + ".png",
          png,
        );
    };
    if (frames) {
      mkdirSync(frames, { recursive: true });
      await page.addStyleTag({
        content: ".flip {animation-play-state: paused !important}",
      });
      await record(1);
    }
    async function finishTurn() {
      if (frames) {
        const flip = page.locator(".flip");
        for (let frame = 0; frame < 19; frame++) {
          await flip.evaluate((el, i) => {
            el.getAnimations()[0].currentTime = (i * 1000) / 30;
          }, frame);
          await record(1 / 30);
        }
        await flip.evaluate((el) => el.getAnimations()[0].finish());
      }
      await page.locator(".flip").waitFor({ state: "detached" });
    }
    await page.getByLabel("Next month").first().click();
    await page.getByText("$73.96").waitFor();
    await finishTurn();
    await page.getByText("January", { exact: false }).first().waitFor();
    if (frames) await record(1.5);
    await page.getByLabel("Previous month").first().click();
    await page.getByText("$58.97").waitFor();
    await finishTurn();
    if (frames) await record(1.2);
    await page.getByLabel("Sort renewals").selectOption("amount");
    await page.getByText("Add subscription").click();
    await page.getByLabel("Service name").fill("Test");
    await page.goto("http://fixture.test/automations");
    await page.getByText("New automation").click();
    await page.getByRole("button", { name: "Email reply" }).click();
    await page.getByLabel("What should I track?").fill("Interview with Maya");
    await page
      .getByLabel("Gmail thread link")
      .fill("https://mail.google.com/mail/u/0/#inbox/thread");
    await capture("automations");
    await page.getByRole("button", { name: "Job opening" }).click();
    const jobInput = page.getByLabel("Public job link");
    await page
      .getByLabel("What should I track?")
      .fill("Design role at Example");
    const saveWatch = page.getByRole("button", { name: "Save automation" });
    await jobInput.fill(
      "https://jobs.smartrecruiters.com.invalid/Example/744000168168919",
    );
    await saveWatch.click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Paste the full" })
      .waitFor();
    assert.equal(await page.evaluate(() => window.lastWatch), undefined);
    await jobInput.fill(
      "https://jobs.smartrecruiters.com/Example/744000168168919-senior-designer?ref=test",
    );
    await saveWatch.click();
    assert.deepEqual(await page.evaluate(() => window.lastWatch), {
      kind: "opening",
      goal: "Design role at Example",
      company: "Example",
      board: "smartrecruiters",
      jobId: "744000168168919",
    });
    await page
      .getByText("Greenhouse, Lever, Ashby or SmartRecruiters", { exact: true })
      .waitFor();
    assert.equal(
      await jobInput.getAttribute("aria-describedby"),
      "job-link-help",
    );
    const ashbyId = "fcd2c915-12cb-4457-be19-1fcacb92fada";
    await jobInput.fill("https://jobs.ashbyhq.com/Example/" + ashbyId);
    await saveWatch.click();
    assert.deepEqual(await page.evaluate(() => window.lastWatch), {
      kind: "opening",
      goal: "Design role at Example",
      company: "Example",
      board: "ashby",
      jobId: ashbyId,
    });
    await jobInput.evaluate((input) => input.blur());
    await capture("job-watch");
    await page.getByRole("button", { name: "Google Doc", exact: true }).click();
    await page.getByLabel("What should I track?").fill("Launch plan sign-off");
    await page
      .getByLabel("Google Doc link")
      .fill("https://docs.google.com/document/d/example_plan/edit");
    await page
      .getByLabel("Stop when this phrase appears")
      .fill("Ready for review");
    await capture("document-watch");
    await page.getByRole("button", { name: "GitHub release" }).click();
    await page
      .getByLabel("Public GitHub repository link")
      .fill("https://github.com/sample/project");
    await page.goto("http://fixture.test/activity");
    await page.getByRole("button", { name: "Discard draft" }).waitFor();
    if (width > 600) await page.getByLabel("Toggle theme").first().click();
    await page.getByText("Review the launch plan").waitFor();
    // A historical Telegram draft is visible for discard, never remote approval.
    await page.getByText(/request a new one in a private Hedwigs chat/).waitFor();
    assert.equal(await page.getByText(/original Telegram chat|Use Reply on|review draft\b/i).count(), 0);
    assert.equal(await page.getByRole("button",{name:/^(Approve|Reject)$/}).count(),0);
    await capture("activity");
    const recheck = page.getByRole("button", { name: "Check Calendar again" });
    await recheck.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await capture("calendar-check");
    if (width > 600) await recheck.press("Enter");
    else await recheck.click();
    assert.deepEqual(await page.evaluate(() => window.lastChange), {
      action: "recheck",
      id: "late-calendar",
      version: 4,
    });
    await page.goto("http://fixture.test/activity?sent");
    const sent = page.getByRole("button", { name: "Check Gmail Sent" });
    await sent.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.getByText("One check only. No resend.").waitFor();
    assert.equal(await recheck.count(), 0);
    await capture("sent-check");
    if (width > 600) await sent.press("Enter");
    else await sent.click();
    assert.deepEqual(await page.evaluate(() => window.lastChange), {
      action: "recheck",
      id: "late-email",
      version: 6,
    });
    await page.goto("http://fixture.test/activity?watch");
    await page.getByRole("status").filter({hasText:"Reply checks stopped"}).waitFor();
    const retryWatch=page.getByRole("button",{name:"Retry reply check"});
    await retryWatch.scrollIntoViewIfNeeded();
    await capture("watch-recovery");
    if(width>600)await retryWatch.press("Enter");else await retryWatch.click();
    assert.deepEqual(await page.evaluate(()=>window.lastChange),{action:"recheck",id:"reply-retry",version:2});
    await checkReportRoutines(page, width, capture);
    await page.goto("http://fixture.test/integrations");
    const cards = page.locator('[data-slot="card"]');
    await cards.getByText(/Show my OneDrive files/).waitFor();
    assert.equal(await cards.getByText(/Last synced/).count(), 0);
    for (const [label, id] of [
      ["Reconnect OneDrive", "onedrive"],
      ["Connect Outlook Calendar", "outlookcalendar"],
    ]) {
      const link = cards.getByRole("link", { name: label });
      assert.equal(
        await link.getAttribute("href"),
        `/api/integrations/${id}/connect`,
      );
    }
    const power = cards.filter({ hasText: "Power BI" });
    await power.getByText("Setup required").waitFor();
    assert.equal(await power.locator("a[href]").count(), 0);
    assert.equal(await cards.getByText(/Read-only/).count(), 3);
    await page.waitForFunction(() => {
      const icons = document.querySelectorAll('[data-slot="card"] img');
      return icons.length === 3 && [...icons].every((icon) => icon.naturalWidth);
    });
    await capture("microsoft");
    if (width < 600) {
      await page.setViewportSize({ width: 320, height });
      await capture("microsoft-small");
      await page.setViewportSize({ width, height });
    }
    console.log(name, "Microsoft read-only connection states passed");
    await page.goto("http://fixture.test/integrations?calendar-gap");
    await page.getByRole("status").filter({hasText:"Some changes couldn’t be verified"}).waitFor();
    await capture("calendar-gap");
    await page.getByRole("button",{name:"Resync",exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>window.resync),{plugin:"googlecalendar"});
    await page.goto("http://fixture.test/integrations?calendar-pending");
    await page.getByRole("status").filter({hasText:"Rechecking previously synced events"}).waitFor();
    await page.goto("http://fixture.test/integrations?developers");
    await cards.getByText(/Show my GitHub repositories/).waitFor();
    await cards.getByText("Connect your account to use Vercel.").waitFor();
    for (const [label, id] of [
      ["Reconnect GitHub", "github"],
      ["Connect Vercel", "vercel"],
    ]) {
      const link = cards.getByRole("link", { name: label });
      assert.equal(await link.getAttribute("href"), `/api/integrations/${id}/connect`);
      await link.focus();
      assert(await link.evaluate((a) => document.activeElement === a));
    }
    const railway = cards.filter({ hasText: "Railway" });
    await railway.getByText("Setup required").waitFor();
    assert.equal(await railway.locator("a[href]").count(), 0);
    assert.equal(await cards.getByText(/Read-only/).count(), 3);
    assert.equal(await cards.getByText(/Last synced/).count(), 0);
    await page.waitForFunction(() => {
      const icons = document.querySelectorAll('[data-slot="card"] img');
      return icons.length === 3 && [...icons].every((icon) => icon.naturalWidth);
    });
    await capture("developers");
    if (width < 600) {
      await page.setViewportSize({ width: 320, height });
      await capture("developers-small");
      await page.setViewportSize({ width, height });
    }
    console.log(name, "Developer read-only connection states passed");
    const changes = [];
    await page.route("**/api/integrations/*/key", async (route) => {
      const req = route.request();
      changes.push([req.url(), req.method(), req.postData() ? req.postDataJSON() : null]);
      await route.fulfill({ status: changes.length === 1 ? 400 : 204 });
    });
    await page.goto("http://fixture.test/integrations?cloud");
    await cards.getByText("Key saved").waitFor();
    assert.equal(await cards.getByRole("button", { name: /^Connect / }).count(), 7);
    assert.equal(await cards.getByRole("link").count(), 0);
    if (width < 600) await page.setViewportSize({ width: 320, height });
    await cards.getByRole("button", { name: "Connect Neon" }).press("Enter");
    const keyDialog = page.getByRole("dialog", { name: "Connect Neon" });
    const token = keyDialog.getByLabel("API key or token");
    assert.equal(await token.getAttribute("type"), "password");
    assert(await keyDialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= innerWidth));
    for (const key of ["invalid", "synthetic"]) {
      await keyDialog.getByLabel("Organization ID").fill("org-demo");
      await token.fill(key);
      await token.press("Enter");
      if (key === "invalid") {
        await keyDialog.getByRole("alert").waitFor();
        assert.equal(await token.inputValue(), "");
      }
    }
    await keyDialog.waitFor({ state: "hidden" });
    await cards.getByRole("button", { name: "Manage Supabase" }).click();
    const manage = page.getByRole("dialog", { name: "Manage Supabase" });
    assert.equal(await manage.getByLabel("Replacement API key").inputValue(), "");
    await manage.getByRole("button", { name: "Disconnect" }).click();
    await manage.waitFor({ state: "hidden" });
    await cards.getByText(/titles of notes Granola has summarized/).waitFor();
    const granolaButton = cards.getByRole("button", { name: "Connect Granola" });
    await granolaButton.press("Enter");
    const granola = page.getByRole("dialog", { name: "Connect Granola" });
    await granola.getByText(/Personal notes only/).waitFor();
    assert(await granola.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= innerWidth));
    const granolaKey = granola.getByLabel("API key or token");
    assert.equal(await granolaKey.getAttribute("type"), "password");
    await granolaKey.fill("grn_synthetic");
    await granolaKey.press("Enter");
    await granola.waitFor({ state: "hidden" });
    await granolaButton.press("Enter");
    assert.equal(await granolaKey.inputValue(), "");
    await granolaKey.press("Escape");
    await granola.waitFor({ state: "hidden" });
    const base = "http://fixture.test/api/integrations/";
    assert.deepEqual(changes, [
      [base + "neon/key", "POST", { orgId: "org-demo", token: "invalid" }],
      [base + "neon/key", "POST", { orgId: "org-demo", token: "synthetic" }],
      [base + "supabase/key", "DELETE", null],
      [base + "granola/key", "POST", { token: "grn_synthetic" }],
    ]);
    if (width < 600) await page.setViewportSize({ width, height });
    console.log(name, "Cloud connector key forms passed");
    await page.goto("http://fixture.test/settings");
    const optIn = page.getByRole("checkbox", {
      name: "Alert me when a scheduled email needs review",
    });
    assert.equal(await optIn.isChecked(), false);
    await capture("mail-preference");
    if (width > 600) await optIn.press("Space");
    else await optIn.click();
    assert.deepEqual(await page.evaluate(() => window.lastPreference), {
      scheduledMailAlerts: true,
    });
    await page.goto("http://fixture.test/activity?mail-review");
    const review = page.getByRole("link", { name: "Review in Scheduled" });
    await review.evaluate((el) => el.scrollIntoView({ block: "center" }));
    assert.equal(
      await page.getByText(/Private travel notes|private@example/).count(),
      0,
    );
    await capture("mail-review");
    await review.click();
    await page.getByText("Private travel notes").waitFor();
    const needs = page.getByRole("button", {
      name: "Needs review",
      exact: true,
    });
    const all = page.getByRole("button", { name: "All", exact: true });
    await page.getByRole("button", { name: "Older", exact: true }).click();
    await page.getByText("Earlier travel notes").waitFor();
    if (width > 600) await needs.press("Space");
    else await needs.click();
    await page.getByText("Private travel notes").waitFor();
    assert.equal(await needs.getAttribute("aria-pressed"), "true");
    assert.equal(
      await page.getByRole("button", { name: "Newer", exact: true }).count(),
      0,
    );
    const mark = page.getByRole("button", { name: "Mark reviewed" });
    if (width > 600) await mark.press("Enter");
    else await mark.click();
    assert.deepEqual(await page.evaluate(() => window.lastReview), {
      id: "held",
      version: 0,
      reviewed: true,
    });
    await page.getByText(/Nothing needs review/).waitFor();
    await all.click();
    await page.getByText(/^Reviewed /).waitFor();
    await page.getByText("Unconfirmed", { exact: true }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page
      .getByRole("main")
      .filter({ hasText: "Private travel notes" })
      .last()
      .screenshot({
        path: dir + "/" + name + "-mail-reviewed.png",
      });
    await page.getByRole("button", { name: "Undo review" }).click();
    assert.deepEqual(await page.evaluate(() => window.lastReview), {
      id: "held",
      version: 1,
      reviewed: false,
    });
    await needs.click();
    await mark.waitFor();
    await page
      .getByRole("main")
      .filter({ hasText: "Private travel notes" })
      .last()
      .screenshot({ path: dir + "/" + name + "-needs-review.png" });
    assert.equal(await page.getByRole("button", { name: "Retry" }).count(), 0);
    await page.goto("http://fixture.test/activity?mail-review");
    await page.getByRole("button", { name: "Mark read", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.lastRead), ["alert"]);
    console.log(
      name,
      "private scheduled email preference, mark read, review link, paging, Needs review filter, mark reviewed and undo passed",
    );
    console.log(
      name,
      "chat send, calendar, month totals, sorting, email, job, GitHub release and document watch forms, approval rendering, Calendar and Gmail Sent checks passed",
    );
    if (width > 600) {
      await page.setViewportSize({ width: 768, height: 900 });
      await page.goto("http://fixture.test/dashboard?workspace");
      await page.getByText("Reviews & reminders").waitFor();
      assert.equal(await page.getByText("Prep a meeting").count(), 0);
      assert.equal(await page.getByText("Calendar & Gmail").count(), 0);
      await page.getByRole("button", { name: /Plan my day/ }).click();
      assert.equal(await composer.inputValue(), "Show me today's brief");
      await page.getByRole("button", { name: /Catch me up/ }).click();
      assert.equal(await composer.inputValue(), "What needs my attention?");
      await page.setViewportSize({ width: 700, height: 760 });
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      const panel = page.getByRole("dialog", { name: "Hedwigs" });
      await panel.waitFor();
      await page.setViewportSize({ width: 768, height: 760 });
      await panel.waitFor({ state: "hidden" });
      assert.equal(await composer.inputValue(), "What needs my attention?");
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
    }
    console.log(
      name,
      "editable shortcuts, protected drafts, keyboard focus and responsive navigation passed",
    );
    assert.deepEqual(failures, []);
    await page.close();
  }
} finally {
  await browser.close();
}
