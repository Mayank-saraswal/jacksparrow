import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Page } from "playwright";

// Adapter deliberately restricted to a fixed offline catalog fixture. Never
// accept arbitrary pages, selectors, JavaScript, text input or URL arguments.
const action = z
  .object({
    kind: z.literal("expand"),
    target: z.literal("Show details"),
    observation: z.string().uuid(),
  })
  .strict();
const origin = "https://catalog.invalid/";
export async function catalogSession(
  page: Page,
  owner: string,
  signal: AbortSignal,
) {
  const button = page.getByRole("button", {
    name: "Show details",
    exact: true,
  });
  let nonce = "",
    snapshot = "",
    used = false;
  const stop = () => {
    used = true;
    void page
      .context()
      .close()
      .catch(() => undefined);
  };
  signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, 10000);
  async function inspect(user: string) {
    if (
      signal.aborted ||
      used ||
      !owner ||
      owner !== user ||
      page.url() !== origin ||
      page.context().pages().length !== 1
    )
      throw Error("Stopped");
    if (
      (await page
        .locator("input,textarea,iframe,form,[contenteditable],a")
        .count()) ||
      (await button.count()) !== 1 ||
      !(await button.isVisible()) ||
      !(await button.isEnabled())
    )
      throw Error("Handoff required");
    return page.locator("body").ariaSnapshot({ timeout: 1000 });
  }
  return {
    async observe(user: string) {
      snapshot = await inspect(user);
      nonce = randomUUID();
      return { observation: nonce, tree: snapshot };
    },
    async act(user: string, input: unknown) {
      const command = action.parse(input);
      const previous = nonce;
      nonce = "";
      if (
        previous !== command.observation ||
        snapshot !== (await inspect(user)) ||
        used ||
        signal.aborted
      )
        throw Error("Stale observation");
      used = true;
      await button.click({ timeout: 1500 });
      if (
        signal.aborted ||
        page.url() !== origin ||
        !(await page
          .getByText("Delivery on Friday", { exact: true })
          .isVisible())
      )
        throw Error("Unverified");
      return { status: "verified" as const, tool: "expand", calls: 1 };
    },
    async close() {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      used = true;
      await page.context().close();
    },
  };
}
