// A saved method is inert. This allowlist is the only executable surface.
export type ReportSpec = {
  skill: "upcoming" | "reply";
  trigger: "daily" | "after_reply";
  time: string; // HH:mm, 24-hour. Use 09:00 for the event-only form.
  zone: string;
  destination: "activity" | "chat";
  watchId?: string; // required only for the reply skill
};
export type RoutineAction =
  | {
      action: "preview";
      spec: ReportSpec;
      target?: { id: string; version: number };
    }
  | { action: "enable"; id: string; version: number; proof: string }
  | {
      action: "pause" | "resume" | "cancel" | "stop_run";
      id: string;
      version: number;
    };
export type RoutineView = {
  spec: ReportSpec;
  revision: number;
  preview?: { text: string; proof: string; until: string };
  history: string[];
  status: string;
};
