import React from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import { AccountData } from "@/app/(app)/settings/account/_components/account-data";

// This file acts as the Vite alias for the two client services below.
// Only a synthetic account may be used by this browser harness.
const normal = { version: "abc" };
let deletion = normal,
  file = null;
export const useToast = () => ({ toast: () => {} });
const mock = (fn) => ({
  useMutation: ({ onSuccess }) => ({
    mutate(input) {
      fn(input);
      onSuccess();
    },
  }),
});
const account = {
  deletionStatus: { useQuery: () => ({ data: deletion }) },
  exportStatus: { useQuery: () => ({ data: file }) },
  exportData: mock(() => {
    file = { state: "queued" };
  }),
  requestDeletion: mock((input) => {
    if (
      input.version !== "abc" ||
      input.confirmEmail !== "fiction@example.test"
    )
      throw Error("Missing proof");
    deletion = {
      ticket: "deletion",
      deletionScheduledAt: "2030-01-01",
      cancelable: true,
    };
  }),
  cancelDeletion: mock((input) => {
    if (input.ticket !== "deletion") throw Error("Wrong ticket");
    deletion = normal;
    file = null;
  }),
};
export const api = {
  useUtils: () => ({ account: { invalidate: render } }),
  account,
};
const root = createRoot(document.querySelector("main"));
function render() {
  root.render(<AccountData />);
}
window.advance = (state) => {
  if (state === "ready") file = { state, id: "fixture", expires: "2030-01-01" };
  else deletion = { deletionScheduledAt: "2030-01-01", reason: "identity" };
  render();
};
render();
