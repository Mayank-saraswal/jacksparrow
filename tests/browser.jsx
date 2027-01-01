import React from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import "@/app/landing.css";
import { Landing } from "@/app/_components/landing";
import Layout from "@/app/(app)/layout";
import { IntegrationsList } from "@/app/(app)/integrations/_components/integrations-list";
import { DashboardChat } from "@/app/(app)/dashboard/_components/dashboard-chat";
import Subscriptions from "@/app/(app)/subscriptions/page";
import Automations from "@/app/(app)/automations/page";
import { Personal } from "@/app/(app)/settings/_components/personal";
import { ScheduledList } from "@/app/(app)/scheduled/_components/scheduled-list";
import { ToastProvider } from "@/app/_components/toast";
import Activity from "@/app/(app)/activity/page";
localStorage.setItem("hedwigs_tour_completed", "1");
const route = location.pathname;
createRoot(document.getElementById("root")).render(
  route === "/" ? (
    <Landing
      signedIn={location.search === "?signed"}
      planner={location.search.startsWith("?planner")}
      maintenance={location.search === "?planner"}
    />
  ) : (
    <Layout>
      {route === "/integrations" ? (
        <main className="mx-auto w-full max-w-3xl px-6 py-12 sm:py-16">
          <h1 className="mb-8 text-2xl font-bold">Connectors</h1>
          <IntegrationsList />
        </main>
      ) : route === "/settings" ? (
        <main className="mx-auto max-w-2xl p-5">
          <Personal />
        </main>
      ) : route === "/scheduled" ? (
        <ToastProvider>
          <main className="mx-auto max-w-3xl px-4 py-8">
            <ScheduledList reviewOnly={location.search === "?review=1"} />
          </main>
        </ToastProvider>
      ) : route === "/automations" ? (
        <Automations />
      ) : route === "/subscriptions" ? (
        <Subscriptions />
      ) : route === "/activity" ? (
        <Activity />
      ) : (
        <DashboardChat firstName="Mayank" conversationId={location.search.includes("recover")?"fixture":undefined} />
      )}
    </Layout>
  ),
);
