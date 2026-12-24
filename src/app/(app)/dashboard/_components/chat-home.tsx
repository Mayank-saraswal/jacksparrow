import { useEffect, useState } from "react";
import Image from "next/image";
import { useAuth } from "@clerk/nextjs";
import {
  ArrowUpLeft,
  BellSimple,
  CalendarDots,
  EnvelopeSimple,
  ListChecks,
  SunHorizon,
} from "@phosphor-icons/react";

const personal = [
  [
    SunHorizon,
    "Plan my day",
    "Calendar & Gmail",
    "Show me today's brief with Calendar and Gmail",
  ],
  [
    CalendarDots,
    "Prep a meeting",
    "Next meeting today",
    "Prepare me for my next meeting today",
  ],
  [
    EnvelopeSimple,
    "Catch me up",
    "Inbox priorities",
    "Show me today's brief with Gmail",
  ],
] as const;
const workspace = [
  [SunHorizon, "Plan my day", "Reviews & reminders", "Show me today's brief"],
  [ListChecks, "Catch me up", "Open tasks", "What needs my attention?"],
] as const;
const reminder = [
  BellSimple,
  "Remind me",
  "Tomorrow morning",
  "Remind me tomorrow morning to ",
] as const;

export function ChatWelcome({ firstName }: { firstName: string }) {
  const [date, setDate] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      const now = new Date();
      setDate(
        now.toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
        }),
      );
      const next = new Date(now);
      next.setHours(24, 0, 0, 0);
      clearTimeout(timer);
      timer = setTimeout(refresh, +next - +now + 50);
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return (
    <div className="letter-greeting">
      <div className="min-w-0">
        <p>
          <SunHorizon size={20} aria-hidden />
          {date}
        </p>
        <h1>Hello, {firstName}.</h1>
      </div>
      <div className="letter-flight" aria-hidden>
        <svg viewBox="0 0 160 88" fill="none">
          <path
            stroke="currentColor"
            strokeDasharray="4 5"
            strokeLinecap="round"
            strokeWidth="1.5"
            d="M3 69C30 76 86 40 63 32C42 25 49 93 139 25"
          />
        </svg>
        <div className="letter-stamp">
          <Image
            src="/images/valley.webp"
            width={256}
            height={110}
            sizes="140px"
            alt=""
          />
          <Image
            unoptimized
            src="/logo/hedwigs.svg"
            width={66}
            height={53}
            alt=""
          />
        </div>
      </div>
    </div>
  );
}

export function ChatShortcuts({
  onPick,
  locked,
}: {
  onPick: (prompt: string) => void;
  locked: boolean;
}) {
  const { orgId } = useAuth();
  const choices = [...(orgId ? workspace : personal), reminder];
  return (
    <section className="letter-starts" aria-label="Quick starts">
      <h2>{locked ? "Clear your draft to use a shortcut" : "Quick starts"}</h2>
      {choices.map(([Icon, title, detail, prompt]) => (
        <button
          key={title}
          type="button"
          disabled={locked}
          onClick={() => onPick(prompt)}
        >
          <Icon aria-hidden size={20} />
          <span>{title}</span>
          <small>{detail}</small>
          <ArrowUpLeft size={17} aria-hidden />
        </button>
      ))}
    </section>
  );
}
