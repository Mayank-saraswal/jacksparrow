import React from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import Layout from "@/app/(app)/layout";
import { DashboardChat } from "@/app/(app)/dashboard/_components/dashboard-chat";
import Subscriptions from "@/app/(app)/subscriptions/page";
import Automations from "@/app/(app)/automations/page";
import Activity from "@/app/(app)/activity/page";
localStorage.setItem("hedwigs_tour_completed", "1");
const route = location.pathname;
createRoot(document.getElementById("root")).render(
  <Layout>
    {route === "/automations" ? (
      <Automations />
    ) : route === "/subscriptions" ? (
      <Subscriptions />
    ) : route === "/activity" ? (
      <Activity />
    ) : (
      <DashboardChat firstName="Mayank" />
    )}
  </Layout>,
);
