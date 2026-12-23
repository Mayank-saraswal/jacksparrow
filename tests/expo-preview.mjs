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
  page.setDefaultTimeout(7000);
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
    await page.screenshot({ path: "docs/screens/expo-" + name + ".png" });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  };
  await page.goto("https://fixture.test");
  await page.getByText("Hello, Mayank.").waitFor();
  await capture("chat");
  await page.getByPlaceholder("Message Hedwigs").fill("Test");
  await page.getByLabel("Send", { exact: true }).click();
  await page.getByText(/This is a local preview/).waitFor();
  await page.getByText("Renewals", { exact: true }).click();
  await page.getByText("$58.97").waitFor();
  await capture("calendar");
  await page.getByLabel("Next month").first().click();
  await page.getByText("$73.96").waitFor();
  await page.waitForTimeout(810);
  await page.getByText("Activity", { exact: true }).last().click();
  await page.getByText("Approve", { exact: true }).waitFor();
  await capture("activity");
  await page.getByText("Watches", { exact: true }).click();
  await page.getByText("Answer in chat").click();
  await page.getByText(/Did you mean 5:00 AM/).waitFor();
  await page.getByText("Watches", { exact: true }).click();
  await page.getByText("New reminder").click();
  await page.getByPlaceholder("Remind me to…").waitFor();
  await page.getByText("Profile", { exact: true }).click();
  await page.getByText("Personalization").waitFor();
  assert.deepEqual(failures, []);
  console.log(
    "Expo web preview · offline chat, month flip, approval preview, original reminder conversation, reminder form and preferences passed",
  );
} finally {
  await browser.close();
}
