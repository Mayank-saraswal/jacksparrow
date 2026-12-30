import React from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import { BotDesk as Web } from "@/app/(app)/dashboard/_components/bot-desk";
import { BotDesk as Mobile } from "../mobile/src/BotDesk";
import { service } from "../mobile/src/client";
const api = service(
  location.origin,
  async () => "fixture",
  window.fetch.bind(window),
);
const selected = new URLSearchParams(location.search).get("room") ?? "roster";
createRoot(document.getElementById("root")).render(
  location.pathname === "/expo" ? (
    <Mobile
      api={api.bots}
      chat={api.chat}
      initial={selected}
      close={() => location.assign("/expo")}
    />
  ) : (
    <Web
      selected={selected}
      result={new URLSearchParams(location.search).get("result") ?? undefined}
    />
  ),
);
