import type { Service, Task } from "./client";
const now = new Date();
const subscriptions: [string, number, number][] = [
  ["Notion", 2, 1200],
  ["Google One", 6, 299],
  ["Spotify", 18, 1299],
  ["Figma", 21, 1600],
  ["Dropbox", 24, 1199],
  ["Netflix", 28, 1799],
];
const tasks: Task[] = subscriptions.map(([goal, day, cents], i) => ({
  id: String(i),
  goal,
  kind: "subscription",
  version: 0,
  timeZone: "UTC",
  state: "waiting_for_event",
  paused: false,
  wakeAt: null,
  expiresAt: new Date(+now + 365 * 86400000),
  scope: {
    cents,
    at: new Date(
      Date.UTC(now.getFullYear(), now.getMonth() - 1, day, 9),
    ).toISOString(),
  },
}));
tasks.unshift({
  id: "question",
  goal: "Call Mira",
  kind: "reminder",
  conversationId: "time-question",
  version: 0,
  timeZone: "UTC",
  state: "waiting_for_event",
  paused: false,
  wakeAt: null,
  expiresAt: new Date(+now + 900000),
  scope: { source: "Choose AM or PM in chat", stop: "reply or 15 minutes" },
});
tasks.unshift({
  id: "reply-retry",
  kind: "reply",
  goal: "Watch for Ravi’s reply",
  version: 2,
  state: "waiting_for_event",
  timeZone: "UTC",
  paused: false,
  wakeAt: null,
  expiresAt: new Date(Date.now() + 86400000),
  scope: { source: "gmail", stop: "first inbound reply" },
  watchStatus: "Reply checks stopped after repeated failures. No complete check yet.",
  canRetryWatch: true,
});
tasks.unshift({
  id: "late-email",
  kind: "approval",
  goal: "Send launch notes to Maya",
  version: 6,
  state: "failed",
  timeZone: "UTC",
  paused: false,
  wakeAt: null,
  expiresAt: new Date(Date.now() + 86400000),
  scope: {},
  result: "Email send uncertain.",
  canCheckSent: true,
});
tasks.unshift({
  id: "late-calendar",
  kind: "approval",
  goal: "Design sync",
  version: 4,
  state: "failed",
  timeZone: "UTC",
  paused: false,
  wakeAt: null,
  expiresAt: new Date(Date.now() + 86400000),
  scope: {},
  result: "Booking outcome uncertain.",
  canCheckBooking: true,
});
export const preview: Service = {
  async load() {
    return {
      history: [],
      drafts: [
        {
          id: "preview",
          summary: "Send design notes",
          channel: "telegram",
          conversationId: "tg-sample",
          account: "Gmail · Studio",
          draftPayload: {
            to: ["studio@example.test"],
            subject: "Design review",
            body: "Hi Maya, Thursday at 2 works for me.",
          },
          expiresAt: new Date(+now + 86400000),
        },
      ],
      feed: {
        tasks,
        events: [
          {
            id: "demo",
            delivery: "in_app",
            message: "The design team replied to your proposal.",
          },
        ],
        prefs: null,
      },
    };
  },
  async setMailReview() {
    throw Error("Preview only");
  },
  async reviewMail(before, filter) {
    const rows = before
      ? [["", "archive@example.test"] as const]
      : ([
          ["Proposed times for Friday", "maya@example.test"],
          ["Revised itinerary", "trips@example.test"],
          ["Notes from our design review", "studio@example.test"],
        ] as const);
    return {
      items: rows
        .map(([subject, recipient], i) => ({
          id: recipient,
          subject,
          recipient,
          recipientCount: i === 2 ? 3 : 1,
          reviewedAt: i === 1 ? now : null,
          reviewVersion: i === 1 ? 1 : 0,
          sendAt: new Date(+now - (before ? 10 : i + 1) * 86400000),
        }))
        .filter((item) => filter !== "needsReview" || !item.reviewedAt),
      nextCursor: before ? null : "older",
    };
  },
  async settings() {
    return { links: [], memories: [], apps: [] };
  },
  async history(id) {
    if (id === "time-question")
      return [
        { role: "user", content: "Remind me tomorrow at 5 to call Mira" },
        {
          role: "assistant",
          content: "Did you mean 5:00 AM or 5:00 PM (UTC)?",
        },
      ];
    return [];
  },
  async mutate() {
    throw Error("Preview only");
  },
  async chat({ text, draftRef }, show) {
    // Offline fixture only. No RPC or live permission state exists here.
    const sample = "11111111-1111-4111-8111-111111111111";
    if (text === "Preview a draft") {
      show(
        "Draft for review · Offline sample\n\nTo · studio@example.test\nSubject · Launch plan\nBody · Can we meet on Friday?\n\nShould I send this email? Reply “haan bhej do” or “no, cancel”.\n\nDraft ref " +
          sample,
      );
      return "preview";
    }
    if (draftRef === sample) {
      show(
        text === "no, cancel"
          ? "Sample canceled. Nothing was sent."
          : "Preview only. No permission was granted and nothing was sent.",
      );
      return "preview";
    }
    show(
      "This is a local preview. Connect your Hedwigs server to run tasks and keep your history.",
    );
    return "preview";
  },
  async live(signal) {
    if (!signal.aborted)
      await new Promise<void>((r) =>
        signal.addEventListener("abort", () => r(), { once: true }),
      );
  },
};
