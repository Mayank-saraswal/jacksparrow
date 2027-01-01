import React from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import Layout from "@/app/(app)/layout";
import { ToastProvider } from "@/app/_components/toast";
import CalendarPage from "@/app/(app)/calendar/page";
import TeamPage from "@/app/(app)/team/page";
import AuditPage from "@/app/(app)/settings/organization/audit/page";

localStorage.setItem("hedwigs_tour_completed", "1");
const Page = {
  "/calendar": CalendarPage,
  "/team": TeamPage,
  "/settings/organization/audit": AuditPage,
}[location.pathname];
const page = await Page();
createRoot(document.getElementById("root")).render(
  <Layout>
    <ToastProvider>{page}</ToastProvider>
  </Layout>,
);
