export type BotRole = "analyst" | "writer" | "planner";
export type BotProfile = {
  id: string;
  name: string;
  role: BotRole | "primary";
  revision: number;
  enabled: boolean;
  gmail: boolean;
  reminders: boolean;
};
export type Room = {
  id: string;
  name: string;
  kind: "direct" | "group";
  lead: string;
  members: string[];
  revision: number;
  open: boolean;
  unread: boolean;
  busy: boolean;
};
export type Roster = { bots: BotProfile[]; rooms: Room[]; workspace: boolean };
export type Timeline = {
  room: Room;
  turns: {
    id: string;
    seq: string;
    version?: number | null;
    text: string;
    actor: string;
    result: string | null;
    state: string;
  }[];
};
type ProfileFields = {
  name: string;
  role: BotRole;
  gmail: boolean;
  reminders: boolean;
};
export type BotChange =
  | ({ action: "create" } & ProfileFields)
  | ({
      action: "edit";
      id: string;
      revision: number;
      enabled: boolean;
    } & ProfileFields)
  | { action: "group"; name: string; members: string[] }
  | { action: "members"; id: string; revision: number; members: string[] }
  | { action: "seen"; id: string; revision: number; seq: string };

export function routeBots(
  profiles: Pick<BotProfile, "name" | "id">[],
  lead: string,
  group: boolean,
  text: string,
) {
  // Only leading handles typed by the user can address a Bot. Names are
  // unique within this roster. No routing from context, URLs or child output.
  const selected: string[] = [];
  let goal = text;
  while (goal.startsWith("@")) {
    const mention = /^@([a-z][a-z0-9_-]{0,23})\s+/i.exec(goal);
    if (!group || !mention || selected.length === 2) return;
    const profile = profiles.find(
      (p) => p.name.toLowerCase() === mention[1]!.toLowerCase(),
    );
    if (!profile || selected.includes(profile.id)) return;
    selected.push(profile.id);
    goal = goal.slice(mention[0].length);
  }
  if (!goal.trim() || (selected.length > 1 && selected.includes(lead))) return;
  return {
    goal,
    recipients: selected.length ? selected : [lead],
    speaker: selected.length === 1 ? selected[0]! : lead,
  };
}
