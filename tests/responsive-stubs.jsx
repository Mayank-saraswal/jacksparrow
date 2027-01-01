import React from "react";
import { api as shared, useAuth as fixtureAuth } from "./browser-stubs.jsx";
export {
  default,
  getDemoLoginUrl,
  UserButton,
  useAuth,
  usePathname,
  useRouter,
  useRealtimeSync,
} from "./browser-stubs.jsx";

export const auth = async () => fixtureAuth();
export function redirect() {
  throw Error("Unexpected redirect");
}
export function OrganizationSwitcher() {
  return (
    <span className="text-xs">
      {fixtureAuth().orgId ? "Studio" : "Personal"}
    </span>
  );
}

const forbidden = {
  useMutation: () => ({
    mutate() {
      throw Error("Unexpected fixture mutation");
    },
  }),
};
const read = (data) => ({ useQuery: () => ({ data }) });
const events = [
  [14, 9, "Launch plan"],
  [15, 10, "Team check-in"],
  [16, 13, "Research"],
  [17, 9, "Design review"],
  [17, 12, "Team lunch"],
  [17, 15, "Launch recap"],
  [18, 11, "Weekly review"],
].map(([day, hour, title], i) => ({
  id: String(i),
  title,
  start: new Date(Date.UTC(2026, 11, day, hour)).toISOString(),
  end: new Date(Date.UTC(2026, 11, day, hour + 1)).toISOString(),
  location: "Studio",
  description: "Review the latest mockups together.",
  allDay: false,
  attendees: [],
}));
const calendars = [{ id: "primary", summary: "Primary" }];
if (location.search === "?multi")
  calendars.push({
    id: "studio",
    summary: "Long shared calendar name ".repeat(5),
  });
const threads = [
  ["Design review", "Maya", "assigned", "user_Asha"],
  ["Launch notes", "Ravi", "open", null],
  ["Request for a demo", "Kavi", "open", null],
  ["New templates", "Mira", "closed", "user_Mira"],
].map(([subject, from, status, assigneeUserId], i) => ({
  threadId: String(i + 1),
  subject,
  from,
  status,
  assigneeUserId,
}));
const items = [
  ["auth.sso_login", "Ira", "org", "studio"],
  ["member.invited", "Nila", "member", "alex"],
  ["integration.connected", "Ravi", "connector", "calendar"],
  ["thread.assigned", "Ira", "thread", "0021"],
  ["thread.closed", "Alex", "thread", "0019"],
  ["sso.enforced", "Nila", "org", "studio"],
  ["sso.connection_created", "Nila", "org", "studio"],
].map(([action, actor, targetType, targetId], i) => ({
  id: i,
  createdAt: new Date(Date.now() - i * 14400000),
  actorType: "user",
  actorUserId: "user_" + actor,
  action,
  targetType,
  targetId,
  meta: { source: "fixture", action },
}));

export const api = {
  useUtils: shared.useUtils,
  assistant: shared.assistant,
  chat: shared.chat,
  integrations: shared.integrations,
  calendar: {
    listCalendars: read(calendars),
    listEvents: read(events),
    createEvent: forbidden,
    updateEvent: forbidden,
    deleteEvent: forbidden,
    respondToInvite: forbidden,
  },
  sharedInbox: {
    list: read([
      { id: "studio", name: "Studio", openCount: 3 },
      { id: "press", name: "Press", openCount: 0 },
    ]),
    counts: read({ open: 3, unassigned: 2, mine: 1 }),
    threads: read(threads),
    thread: read({
      assignment: { status: "assigned", assigneeUserId: "user_Asha" },
      detail: {
        subject: "Design review",
        messages: [
          {
            id: "m",
            from: { name: "Maya", email: "maya@example.test" },
            bodyText: "Can we review the launch designs on Friday?",
          },
        ],
      },
      comments: [
        {
          id: "c",
          authorUserId: "user_Mira",
          body: "The new mockups are ready.",
        },
      ],
      events: [
        {
          id: "e",
          actorUserId: "user_Asha",
          kind: "assigned",
          createdAt: "2026-12-17T11:00:00Z",
        },
      ],
    }),
    act: forbidden,
    addComment: forbidden,
    reply: forbidden,
  },
  organization: {
    members: read([
      { userId: "user_Asha", isSelf: true },
      { userId: "user_Mira" },
    ]),
  },
  auditLog: {
    list: { useInfiniteQuery: () => ({ data: { pages: [{ items }] } }) },
    requestExport: forbidden,
  },
};
