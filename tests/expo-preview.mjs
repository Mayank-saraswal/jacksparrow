import { chromium } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const dir = resolve(process.env.EXPO_WEB_DIR ?? "mobile/dist-web");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ??
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    timezoneId: "UTC",
    isMobile: true,
    hasTouch: true,
  });
  await page.clock.setFixedTime(new Date("2026-12-17T11:30:00Z"));
  const failures = [];
  page.on("pageerror", (e) => {
    failures.push(e.message);
    console.log(e.message);
  });
  page.setDefaultTimeout(16000);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "fixture.test") return route.abort();
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    if (path.endsWith(".js") || path === "/index.html")
      return route.fulfill({
        body: readFileSync(dir + path),
        contentType: path.endsWith(".js") ? "text/javascript" : "text/html",
      });
    return route.fulfill({ status: 404 });
  });
  const capture = async (name) => {
    await page.waitForTimeout(180);
    await page.screenshot({ path: (process.env.SCREEN_DIR??"docs/screens")+"/expo-" + name + ".png" });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  };
  await page.goto("https://fixture.test");
  await page.getByText("Hello, Mayank.").waitFor();
  await capture("chat");
  const input = page.getByPlaceholder("Message Hedwigs");
  const prep = page.getByLabel("Prep a meeting", { exact: true });
  await prep.tap();
  assert.equal(
    await input.inputValue(),
    "Prepare me for my next meeting today",
  );
  assert(await input.evaluate((el) => el === document.activeElement));
  await input.fill("Test");
  assert(await prep.isDisabled());
  await input.fill("");
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 670 });
  await input.blur();
  await capture("chat-dark");
  const reminder = await page
    .getByLabel("Remind me", { exact: true })
    .boundingBox();
  const field = await input.boundingBox();
  assert(
    reminder && field && reminder.y + reminder.height <= field.y,
    "Reminder shortcut must clear the composer",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await input.fill("Test");
  await page.getByLabel("Send", { exact: true }).click();
  await page.getByText(/This is a local preview/).waitFor();
  for(const content of ["no, cancel","haan bhej do"]){
    await input.fill("Preview a draft")
    await page.getByLabel("Send",{exact:true}).click()
    await page.getByText(/Should I send this email/).last().waitFor()
    assert.equal(await page.getByText(/^(Approve|Reject)$/).count(),0)
    if(content==="no, cancel")await capture("permission")
    await input.fill(content)
    await page.getByLabel("Send",{exact:true}).click()
    await page.getByText(content==="no, cancel"?/Sample canceled/:/No permission was granted/).waitFor()
  }
  await page.getByText("Renewals", { exact: true }).click();
  await page.getByText("$58.97").waitFor();
  await capture("calendar");
  await page.getByLabel("Next month").first().click();
  await page.getByText("$73.96").waitFor();
  await page.waitForTimeout(810);
  await page.getByText("Activity", { exact: true }).last().click();
  await page.getByText("Discard draft", { exact: true }).waitFor();
  await page.getByText(/request a new one in a private Hedwigs chat/).waitFor();
  assert.equal(await page.getByText(/original Telegram chat|Use Reply on|review draft\b/i).count(), 0);
  assert.equal(await page.getByText(/^(Approve|Reject)$/).count(),0);
  await capture("activity");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const latest = page.getByText("Proposed times for Friday");
  async function checkReviewContrast(dark) {
    for (const label of [
      latest,
      page.getByText("To studio@example.test +2 more"),
    ]) {
      const { contrast, darkPaper } = await label.evaluate((element) => {
        const luminance = (color) => {
          const [r, g, b] = color
            .match(/[0-9]+/g)
            .slice(0, 3)
            .map((n) => {
              const channel = Number(n) / 255;
              return channel <= 0.04045
                ? channel / 12.92
                : ((channel + 0.055) / 1.055) ** 2.4;
            });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        let parent = element;
        while (
          parent &&
          getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)"
        )
          parent = parent.parentElement;
        const ink = luminance(getComputedStyle(element).color);
        const paper = luminance(getComputedStyle(parent).backgroundColor);
        return {
          contrast:
            (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05),
          darkPaper: paper < 0.5,
        };
      });
      assert(
        contrast >= 4.5,
        "Review text contrast was " + contrast.toFixed(2),
      );
      assert.equal(
        darkPaper,
        dark,
        "The review surface should follow the active theme",
      );
    }
  }
  assert.equal(await latest.count(), 0);
  await button("Review scheduled mail").tap();
  await latest.waitFor();
  await page.getByText("To studio@example.test +2 more").waitFor();
  await page.getByText(/Scheduled · Dec 16, 2026, 11:30 AM/).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: /send|approve|cancel|mark read/i })
      .count(),
    0,
  );
  await page.getByText(/^Reviewed /).waitFor();
  await capture("mail-review");
  await checkReviewContrast(false);
  const marks = button("Mark reviewed");
  assert.equal(await marks.count(), 2);
  await marks.first().tap();
  await page
    .getByText("Preview only. Connect your account to save reviews.")
    .waitFor();
  await button("Undo review").tap();
  assert.equal(
    await page
      .getByText("Preview only. Connect your account to save reviews.")
      .count(),
    2,
  );
  assert.equal(await marks.count(), 2);
  await button("Refresh scheduled mail").tap();
  await latest.waitFor();
  await button("Older").tap();
  await page.getByText("No subject").waitFor();
  assert.equal(await latest.count(), 0);
  assert.equal(await button("Older").count(), 0);
  await button("Needs review").tap();
  await latest.waitFor();
  assert.equal(await button("Undo review").count(), 0);
  assert.equal(await page.getByText("Revised itinerary").count(), 0);
  assert.equal(await button("Newer").count(), 0);
  await capture("needs-review");
  await button("Older").tap();
  await page.getByText("No subject").waitFor();
  await button("Newer").tap();
  await latest.waitFor();
  assert.equal(await button("Undo review").count(), 0);
  await button("All").tap();
  await page.getByText("Revised itinerary").waitFor();
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 670 });
  await capture("mail-review-dark");
  await checkReviewContrast(true);
  await button("Older").tap();
  await page.getByText("No subject").waitFor();
  await button("Refresh scheduled mail").tap();
  await latest.waitFor();
  await button("Back to Activity").tap();
  await button("Review scheduled mail").waitFor();
  assert.equal(await latest.count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await button("Review scheduled mail").tap();
  await latest.waitFor();
  await checkReviewContrast(false);
  // React Native Web drives AppState from the page visibility event.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await latest.waitFor({ state: "detached" });
  await page.evaluate(() => {
    delete document.visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await button("Review scheduled mail").waitFor();
  assert.equal(await latest.count(), 0);
  await page.getByText("Check Calendar again", { exact: true }).click();
  await page
    .getByText(/Preview only. Connect your account to save changes/)
    .waitFor();
  await page.getByText(/Tap to refresh/).click();
  await page.getByText(/Tap to refresh/).waitFor({ state: "hidden" });
  await page.getByText(/Reply checks stopped/).waitFor();
  const retry = page.getByRole("button", { name: "Retry reply check" });
  await retry.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await capture("watch-recovery");
  await retry.click();
  await page.getByText(/Preview only. Connect your account to save changes/).waitFor();
  await page.getByText(/Tap to refresh/).click();
  await page.getByText(/Tap to refresh/).waitFor({ state: "hidden" });
  const sent = page.getByText("Check Gmail Sent", { exact: true });
  await sent.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await capture("sent-check");
  await sent.click();
  await page
    .getByText(/Preview only. Connect your account to save changes/)
    .waitFor();
  await page.getByText("Watches", { exact: true }).click();
  await page.getByText("Answer in chat").click();
  await page.getByText(/Did you mean 5:00 AM/).waitFor();
  await page.getByText("Watches", { exact: true }).click();
  await page.getByText("New reminder").click();
  await page.getByPlaceholder("Remind me to…").waitFor();
  await page.getByText("Profile", { exact: true }).click();
  await page.getByText("Personalization").waitFor();
  await page.getByText("Activity only", { exact: true }).waitFor();
  await page.getByText(/Link Telegram or WhatsApp in web settings for notifications only/).waitFor();
  const warning = page.getByText(/Tap to refresh/);
  if (await warning.isVisible()) await warning.click();
  await warning.waitFor({ state: "hidden" });
  const alertToggle = page.getByText("Enable scheduled email alerts", {
    exact: true,
  });
  await alertToggle.waitFor();
  await capture("mail-preference");
  await alertToggle.click();
  await page
    .getByText(/Preview only. Connect your account to save changes/)
    .waitFor();
  assert.deepEqual(failures, []);
  console.log(
    "Expo web preview · offline chat, month flip, approval preview, offline Gmail and Calendar check guards, original reminder conversation, reminder form and scheduled mail paging, Needs review filter, offline review and undo guards, theme contrast, dismissal, background privacy and opt-in preference passed",
  );
} finally {
  await browser.close();
}
