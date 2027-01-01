import React from "react";
export default function Anchor({
  href,
  children,
  prefetch,
  unoptimized,
  fill,
  priority,
  ...props
}) {
  return href ? (
    <a href={href} {...props}>
      {children}
    </a>
  ) : (
    <img
      {...props}
      style={
        fill
          ? { width: "100%", height: "100%", position: "absolute", inset: 0 }
          : undefined
      }
    />
  );
}
export const SignInButton = ({ children }) => children;
export const getDemoLoginUrl = () => { throw Error("Demo login disabled"); };
export const usePathname = () => location.pathname;
export const useRouter = () => ({ push: (href) => location.assign(href) });
export const UserButton = () => (
  <span className="grid size-7 place-items-center rounded-full bg-orange-200 text-xs font-semibold text-orange-900">
    M
  </span>
);
export const OrganizationSwitcher = () => (
  <span className="text-xs">Personal</span>
);
export const useAuth = () => ({
  userId: "fixture",
  orgId: location.search === "?workspace" ? "studio" : null,
});
export const useRealtimeSync = () => undefined;
const items = [
  ["Notion", 2, 1200],
  ["Google One", 6, 299],
  ["Spotify", 18, 1299],
  ["Figma", 21, 1600],
  ["Dropbox", 24, 1199],
  ["Netflix", 28, 1799],
];
const tasks = items.map(([goal, day, cents], i) => ({
  id: String(i),
  kind: "subscription",
  state: "waiting_for_event",
  goal,
  timeZone: "UTC",
  expiresAt: new Date("2027-11-01"),
  updatedAt: new Date(),
  scope: {
    source: "clock",
    at: new Date(Date.UTC(2026, 11, day, 9)).toISOString(),
    cents,
  },
}));
if (location.pathname === "/activity") {
  const email = location.search === "?sent";
  tasks.unshift({
    id: email ? "late-email" : "late-calendar",
    kind: "approval",
    goal: email ? "Send launch notes to Maya" : "Design sync",
    version: email ? 6 : 4,
    state: "failed",
    timeZone: "UTC",
    updatedAt: new Date(),
    wakeAt: null,
    expiresAt: new Date(Date.now() + 86400000),
    scope: {},
    result: email ? "Email send uncertain." : "Booking outcome uncertain.",
    canCheckBooking: !email,
    canCheckSent: email,
  });
}
if (location.pathname === "/activity" && location.search === "?watch") tasks.unshift({
  id: "reply-retry",
  updatedAt: new Date(),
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
const review =
  location.pathname === "/activity" && location.search === "?mail-review";
if (review)
  tasks.unshift({
    id: "review",
    kind: "mail_review",
    goal: "Review scheduled email",
    result: "Check Gmail Sent before sending again.",
    state: "failed",
    updatedAt: new Date(),
    scope: {},
    version: 1,
  });

// Browser fixtures only. The report tests exercise the real controls and
// refetch cycle, with synthetic server previews and no connector access.
let routineRevision = 0;
function subscribeRoutines(refresh) {
  window.addEventListener("fixture-routines", refresh);
  return () => window.removeEventListener("fixture-routines", refresh);
}
function refetchRoutines() {
  routineRevision++;
  window.dispatchEvent(new Event("fixture-routines"));
  return Promise.resolve();
}
function fixtureRoutine(input) {
  const { action } = input;
  window.routineActions ??= [];
  window.routineActions.push(input);
  const previous = tasks.find((t) => t.kind === "routine");
  const target = action === "preview" ? input.target : input;
  if (target && (target.id !== previous?.id || target.version !== previous.version))
    throw Error("Wrong routine or stale version");
  if (action === "enable" && input.proof !== previous.routine.preview.proof)
    throw Error("Unbound preview");
  const version = (previous?.version ?? 0) + 1;
  const spec = input.spec ?? previous.routine.spec;
  const draft = action === "preview";
  const state = draft ? "waiting_for_approval" : action === "cancel" ? "canceled" : "waiting_for_event";
  const status = {
    preview: "Tested draft", enable: "Enabled", cancel: "Canceled",
    pause: "Paused", resume: "Resumed", stop_run: "Run stopped",
  }[action];
  const row = {
    id: "synthetic-routine",
    kind: "routine",
    version, state,
    goal: spec.skill === "upcoming" ? "Upcoming reminders" : "Unread reply report",
    paused: action === "pause",
    conversationId: !draft && spec.destination === "chat" ? "reports" : null,
    expiresAt: new Date(Date.now() + 30 * 86400000),
    updatedAt: new Date(),
    timeZone: spec.zone,
    scope: {},
    routine: {
      spec, status,
      revision: (previous?.routine.revision ?? 0) + Number(draft),
      history: [status + " · Dec 17", ...(previous?.routine.history ?? [])],
      preview: draft ? {
        text: spec.skill === "upcoming"
          ? "Sample only\n2 reminders in the next 24 hours."
          : "Sample only\nLaunch plan · https://mail.google.com/mail/u/0/#inbox/launch.\nOne unread reply. No email will be sent.",
        proof: "synthetic-proof-" + version,
        until: new Date(Date.now() + 900000).toISOString(),
      } : undefined,
    },
  };
  if (previous) tasks.splice(tasks.indexOf(previous), 1);
  tasks.unshift(row);
  return row;
}
if (location.search === "?routines") {
  tasks.unshift(...["Launch plan", "Paused watch", "Finished watch"].map((goal, i) => ({
    goal, kind: "reply", id: "synthetic-watch-" + i, version: 1,
    state: i === 2 ? "completed" : "waiting_for_event",
    paused: i === 1, updatedAt: new Date(), expiresAt: new Date(Date.now() + 86400000),
    scope: { source: "gmail", stop: "first inbound reply" },
  })));
  if (location.pathname === "/activity") {
    const row = fixtureRoutine({
      action: "preview",
      spec: { skill: "reply", watchId: "synthetic-watch-0", trigger: "after_reply", time: "09:00", zone: "UTC", destination: "chat" },
    });
    row.state = "running";
    row.routine.status = "Working";
    row.routine.preview = undefined;
    row.conversationId = "reports";
    row.result = "One unread reply · https://mail.google.com/mail/u/0/#inbox/launch\n[Untrusted](https://example.invalid)";
    window.routineActions = [];
  }
  window.pauseRoutineWatch = () => {
    tasks.find((task) => task.id === "synthetic-watch-0").paused = true;
    refetchRoutines();
  };
}
const data = {
  "integrations.getSyncStatus": { googlecalendar: { backfilledAt:new Date(),recheck:location.search === "?calendar-gap"?"incomplete":"pending" }},
  "integrations.status": location.search.startsWith("?calendar-") ? [{plugin:"googlecalendar",state:"connected"}] : location.search === "?cloud" ? [
    { plugin: "supabase", state: "key_saved" },
    ...["neon", "cloudflare", "higgsfield", "sentry", "pagerduty", "stripe", "granola"].map(
      (plugin) => ({ plugin, state: "not_connected" }),
    ),
  ] : location.search === "?developers" ? [
    { plugin: "github", state: "connected" },
    { plugin: "vercel", state: "not_connected" },
    { plugin: "railway", state: "missing_credentials" },
  ] : [
    { plugin: "onedrive", state: "connected" },
    { plugin: "outlookcalendar", state: "not_connected" },
    { plugin: "powerbi", state: "missing_credentials" },
  ],
  "feed.getInsights": [
    {
      id: "first",
      label: "urgent",
      threadId: "demo",
      title: "Review the launch plan",
      sender: "Maya",
      reason: "Feedback due tomorrow.",
      timestamp: new Date(),
    },
  ],
  "assistant.list": {
    tasks,
    events: review
      ? [
          {
            id: "alert",
            taskId: "review",
            message:
              "A scheduled email needs review. Check Gmail Sent before sending again.",
            delivery: "in_app",
          },
        ]
      : [{ id: "1", message: "The design team replied to your proposal." }],
  },
  "pending.list":
    location.pathname === "/activity"
      ? [
          {
            id: "9",
            channel:"telegram",
            conversationId:"tg-sample",
            account: "Gmail · Studio",
            kind: "send_email",
            draftPayload: {
              to: ["studio@example.test"],
              subject: "Design review",
              body: "Hi Maya, Thursday at 2 works for me. See you then!",
            },
            expiresAt: new Date("2026-12-18T14:00Z"),
          },
        ]
      : [],
  "chat.getConversations": [
    "Friday’s design review",
    "Research for the Berlin trip",
    "Plan my week",
  ].map((title, i) => ({ id: String(i), title })),
};
let reviewVersion = 0;
function subscribeReview(refresh) {
  window.addEventListener("fixture-review", refresh);
  return () => window.removeEventListener("fixture-review", refresh);
}
const nested = (path = []) =>
  new Proxy(() => undefined, {
    get: (_, name) =>
      name === "useQuery"
        ? (input) => {
            if (path.join(".") === "assistant.list") {
              React.useSyncExternalStore(subscribeRoutines, () => routineRevision);
              return { data: data["assistant.list"], refetch: refetchRoutines };
            }
            if (path.join(".") === "scheduling.webReviewPage") {
              const version = React.useSyncExternalStore(
                subscribeReview,
                () => reviewVersion,
              );
              const item = {
                id: "held",
                to: ["private@example.test"],
                subject: "Private travel notes",
                status: "uncertain",
                error:
                  "Check Gmail Sent and the connected account before rescheduling.",
                reviewVersion: version,
                reviewedAt: version % 2 ? new Date() : null,
                sendAt: new Date().toISOString(),
              };
              const filtered = input.filter === "needsReview";
              const older = input.before === "held";
              const items = older
                ? [
                    {
                      ...item,
                      id: "earlier",
                      subject: "Earlier travel notes",
                      reviewedAt: new Date(),
                    },
                  ]
                : filtered && item.reviewedAt
                  ? []
                  : [item];
              return {
                data: {
                  items,
                  nextCursor: !older && !filtered ? "held" : null,
                },
              };
            }
            return { data: data[path.join(".")] };
          }
        : name === "useMutation"
          ? (options) => ({
              error: path.join(".") === "assistant.routine" && window.staleRoutine
                ? { message: "This routine or its source changed. Refresh and test again." }
                : null,
              mutate(input) {
                if (path.join(".") === "assistant.routine") {
                  if (input.action === "enable" && window.revokeOnEnable) {
                    window.staleRoutine = true;
                    return options.onError();
                  }
                  return options.onSuccess(fixtureRoutine(input));
                }
                if (path.join(".") === "scheduling.setReviewed") {
                  window.lastReview = input;
                  if (input.version === reviewVersion) reviewVersion++;
                  window.dispatchEvent(new Event("fixture-review"));
                }
                if (path.join(".") === "assistant.preferences")
                  window.lastPreference = input;
                if (path.join(".") === "integrations.resync") window.resync = input;
                if (path.join(".") === "assistant.seen")
                  window.lastRead = input;
                if (path.join(".") === "assistant.change")
                  window.lastChange = input;
                if (path.join(".") === "assistant.add")
                  window.lastWatch = input.spec;
              },
            })
          : name === "useUtils"
            ? () => nested()
            : nested([...path, name]),
  });
export const api = nested();
