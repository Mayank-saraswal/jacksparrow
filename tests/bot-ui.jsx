import React from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import { BotDesk as Web } from "@/app/(app)/dashboard/_components/bot-desk";
import { BotDesk as Mobile } from "../mobile/src/BotDesk";
import { MemoryPane as WebNotes } from "@/app/(app)/settings/_components/memory-pane";
import { MemoryPane as PhoneNotes } from "../mobile/src/MemoryPane";
import { service } from "../mobile/src/client";
const api = service(
  location.origin,
  async () => "fixture",
  window.fetch.bind(window),
);
function MemoryHarness() {
  const [rows, set] = React.useState([]);
  const change = (action, input, done) => {
    const row = rows.find((r) => r.id === input.id);
    if (input.id && row?.version !== input.version)
      throw Error("Lost revision");
    if (action === "assistant.forget") set([]);
    else
      set([
        {
          ...row,
          ...input,
          id: "example",
          sourceAt: new Date("2026-12-30"),
          source: "settings/fixture",
          validFrom: "2025-01-01",
          validUntil: "2025-04-01",
          version: (input.version ?? 0) + 1,
          audience: row?.audience ?? input.audience,
          available: true,
          status: "confirmed",
          job: "done",
        },
      ]);
    done();
  };
  const props = { rows, pending: false, workspace: false };
  return (
    <div style={{ margin: "auto", maxWidth: 610, padding: 20, width: "100%" }}>
      {location.pathname === "/expo" ? (
        <PhoneNotes
          {...props}
          mutate={change}
          confirm={(q, go) => window.confirm(q) && go()}
        />
      ) : (
        <WebNotes
          {...props}
          save={(v, d) => change("assistant.remember", v, d)}
          forget={(v, d) => change("assistant.forget", v, d)}
        />
      )}
    </div>
  );
}
const selected = new URLSearchParams(location.search).get("room") ?? "roster";
createRoot(document.getElementById("root")).render(
  selected === "memory" ? (
    <MemoryHarness />
  ) : location.pathname === "/expo" ? (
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
