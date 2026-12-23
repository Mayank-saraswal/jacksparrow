"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowUp,
  BellSimple,
  SunHorizon,
  EnvelopeSimple,
  List,
  X,
} from "@phosphor-icons/react";
import { stashLandingDraft } from "@/lib/landing-draft";

const ideas = [
  [
    SunHorizon,
    "Plan my day",
    "Plan my day around my calendar and highlight any urgent emails.",
  ],
  [BellSimple, "Remind me", "Remind me tomorrow morning to "],
  [
    EnvelopeSimple,
    "Catch me up",
    "Summarize my unread emails and flag anything that needs a reply.",
  ],
] as const;

export function LandingChatInput({ signedIn }: { signedIn: boolean }) {
  const [input, setInput] = useState("");
  const [error, setError] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();
  function start() {
    if (leaving) return;
    if (input.trim() && !stashLandingDraft(input.trim())) {
      setError(true);
      return;
    }
    if (!input.trim()) {
      ref.current?.focus();
      return;
    }
    setLeaving(true);
    router.push(signedIn ? "/dashboard" : "/sign-up");
  }
  return (
    <form
      className="valley-form"
      onSubmit={(event) => {
        event.preventDefault();
        start();
      }}
    >
      <div className="valley-compose">
        <textarea
          aria-label="Ask Hedwigs"
          placeholder="What can I take off your plate?"
          ref={ref}
          value={input}
          maxLength={16000}
          rows={2}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              start();
            }
          }}
        />
        <div className="valley-actions">
          <span>
            {leaving
              ? "Opening chat…"
              : input.trim()
                ? signedIn
                  ? "Review in chat before sending"
                  : "Sign in to review your draft"
                : ""}
          </span>
          <button
            type="submit"
            disabled={leaving}
            aria-label="Continue to chat"
          >
            <ArrowUp weight="bold" size={23} />
          </button>
        </div>
      </div>
      {error && (
        <p role="alert">
          Your browser blocked temporary storage. Copy your message and{" "}
          <Link href={signedIn ? "/dashboard" : "/sign-in"}>open chat</Link>.
        </p>
      )}
      <div className="valley-ideas">
        {ideas.map(([Icon, label, prompt]) => (
          <button
            type="button"
            key={label}
            onClick={() => {
              setInput(prompt);
              ref.current?.focus();
            }}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}
      </div>
    </form>
  );
}

export function HomeMenu() {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="valley-menu"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <button
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="home-navigation"
        onClick={() => setOpen(!open)}
      >
        {open ? <X size={25} /> : <List size={25} />}
      </button>
      <nav
        id="home-navigation"
        aria-label="Main navigation"
        data-open={open}
        onClick={() => setOpen(false)}
      >
        <a href="#features">How it works</a>
        <a href="#integrations">Connectors</a>
        <a href="#pricing">Pricing</a>
        <a href="#faq">FAQ</a>
      </nav>
    </div>
  );
}

const examples = [
  {
    title: "Start the day",
    request: "What needs my attention?",
    answer:
      "Your design review starts at 11. The agenda is ready, but Maya still needs your feedback on the mockups.",
    source: "Gmail and Google Calendar",
  },
  {
    title: "Follow up",
    request: "Let me know when Maya replies about the launch.",
    answer:
      "Maya replied. She confirmed Thursday for the launch and asked for the final slides.",
    source: "Gmail reply watch",
  },
  {
    title: "Review a draft",
    request: "Draft a note confirming Thursday.",
    answer:
      "Hi Maya, Thursday works for me. I’ll bring the updated mockups to our review.",
    source: "Draft for Maya · Waiting for your approval",
  },
] as const;
export function SampleConversation() {
  const [index, setIndex] = useState(0);
  const pick = examples[index]!;
  return (
    <div className="valley-sample">
      <div className="valley-examples">
        {examples.map((example, i) => (
          <button
            type="button"
            aria-pressed={i === index}
            key={example.title}
            onClick={() => setIndex(i)}
          >
            {example.title}
          </button>
        ))}
      </div>
      <div className="valley-dialog" aria-live="polite">
        <div>{pick.request}</div>
        <p>{pick.answer}</p>
        <small>{pick.source}</small>
      </div>
    </div>
  );
}
