import React from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import Layout from "@/app/(app)/layout";
import { ToastProvider } from "@/app/_components/toast";
import { AgentDock } from "@/app/_components/agent-dock";
import Dashboard from "@/app/(app)/dashboard/page";
import { DashboardChat } from "@/app/(app)/dashboard/_components/dashboard-chat";
import Activity from "@/app/(app)/activity/page";
import Automations from "@/app/(app)/automations/page";
import Connectors from "@/app/(app)/integrations/page";
import Settings from "@/app/(app)/settings/page";
import Source from "@/app/(app)/inbox/page";
import Billing from "@/app/(app)/settings/billing/page";
import Security from "@/app/(app)/settings/organization/security/page";
import Analytics from "@/app/(app)/settings/organization/analytics/page";
import Account from "@/app/(app)/settings/account/page";
import Calendar from "@/app/(app)/calendar/page";
import Scheduled from "@/app/(app)/scheduled/page";
import Subscriptions from "@/app/(app)/subscriptions/page";
import Team from "@/app/(app)/team/page";
import Audit from "@/app/(app)/settings/organization/audit/page";

// Reuse the offline Clerk, navigation and tRPC fixtures via the Vite alias.
import { api as shared } from "./browser-stubs.jsx";
import { api as workspace } from "./responsive-stubs.jsx";
export * from "./responsive-stubs.jsx";
export { default } from "./responsive-stubs.jsx";
export const currentUser = async () => ({ firstName: "Mayank" });
const query = (data) => ({ useQuery: () => ({ data }) });
const fixture = {
  ...workspace,
  assistant: { list: shared.assistant.list, memories: query([]), memoryScope: query({ workspace: false }) },
  inbox: {
    getThread: query({
      threadId: "demo",
      subject: "Review the launch plan",
      messages: [
        {
          id: "mail",
          fromName: "Maya",
          fromEmail: "maya@example.test",
          to: "mira@example.test",
          date: "2026-12-17T07:30Z",
          bodyText: "Can we review the design notes tomorrow?",
        },
      ],
    }),
  },
  billing: {
    getState: query({
      plan: "free",
      status: "active",
      usage: { ai_action: 0 },
      limits: { aiActionsPerMonth: 10 },
    }),
  },
  analytics: {
    timeseries: query(
      [12, 13, 14, 15, 16].map((day, i) => ({
        metric: "emails_sent",
        date: "2026-12-" + day,
        value: [5, 7, 6, 8, 10][i],
      })),
    ),
  },
};
export const api = new Proxy(fixture, {
  get(target, key) {
    if (!target[key]) return shared[key];
    if (key === "useUtils") return target[key];
    return new Proxy(target[key], {
      get: (resource, operation) => resource[operation] ?? shared[key][operation],
    });
  },
});

const history = Array.from({ length: 36 }, (_, i) => [
  { role: "user", content: "Review the launch plan, revision " + (i + 1) },
  { role: "assistant", content: "Mira checked the design notes." },
]).flat();
history.push(
  { role: "user", content: "Review the schedule and include the source." },
  {
    role: "assistant",
    content: [
      "The review is on Friday.",
      "| Team | Document |\n| --- | --- |\n| Studio | " + "draft".repeat(25) + " |",
      "```txt\n" + "source-".repeat(25) + "\n```",
      "[Open review notes](https://example.test/notes)",
    ].join("\n\n"),
  },
);
const pages = {
  "/dashboard": Dashboard,
  "/calendar": Calendar,
  "/inbox": Source,
  "/settings/billing": Billing,
  "/settings/organization/security": Security,
  "/settings/organization/analytics": Analytics,
  "/integrations": Connectors,
  "/scheduled": Scheduled,
  "/settings": Settings,
  "/settings/account": Account,
  "/team": Team,
  "/settings/organization/audit": Audit,
};
const client = {
  "/activity": Activity,
  "/automations": Automations,
  "/subscriptions": Subscriptions,
}[location.pathname];
const children = client ? (
  React.createElement(client)
) : location.pathname === "/dashboard/c/0" ? (
  <div className="flex min-h-0 flex-1 flex-col">
    <DashboardChat firstName="Mayank" conversationId="0" initialMessages={history} />
  </div>
) : (
  await pages[location.pathname]({
    searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(location.search))),
  })
);
createRoot(document.getElementById("root")).render(
  <ToastProvider>
    <Layout>{children}</Layout>
    <AgentDock />
  </ToastProvider>,
);
