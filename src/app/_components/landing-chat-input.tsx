"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Drawer } from "@base-ui/react/drawer";
import { Tabs } from "@base-ui/react/tabs";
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
  const [picked, setPicked] = useState("");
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
      <div className="valley-ideas" role="group" aria-label="Draft starters">
        {ideas.map(([Icon, label, prompt]) => (
          <button
            type="button"
            key={label}
            disabled={leaving || (!!input.trim() && input !== picked)}
            onClick={() => {
              setPicked(prompt);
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

function Navigation({ planner }: { planner: boolean }) {
  return (
    <>
      <a href="#features">How it works</a>
      <a href="#integrations">Connectors</a>
      {!planner && <a href="#pricing">Pricing</a>}
      <a href="#faq">FAQ</a>
    </>
  );
}

export function HomeMenu({
  signedIn,
  planner,
}: {
  signedIn: boolean;
  planner: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="valley-menu">
      <nav aria-label="Main navigation">
        <Navigation planner={planner} />
      </nav>
      <Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="right">
        <Drawer.Trigger aria-label="Open menu">
          <List size={25} />
        </Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Backdrop className="valley-shade" />
          <Drawer.Viewport className="valley-viewport">
            <Drawer.Popup className="valley valley-sheet">
              <header>
                <Drawer.Title>Hedwigs</Drawer.Title>
                <Drawer.Close aria-label="Close menu">
                  <X size={24} />
                </Drawer.Close>
              </header>
              <nav aria-label="Main navigation" onClick={() => setOpen(false)}>
                <Navigation planner={planner} />
                <Link
                  className="valley-button"
                  href={
                    planner ? "#request" : signedIn ? "/dashboard" : "/sign-up"
                  }
                >
                  {planner
                    ? "Plan reminders"
                    : signedIn
                      ? "Open chat"
                      : "Get started"}
                </Link>
              </nav>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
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
  return (
    <Tabs.Root className="valley-sample" defaultValue={0}>
      <Tabs.List
        className="valley-examples"
        aria-label="Example requests"
        activateOnFocus
      >
        {examples.map((example, i) => (
          <Tabs.Tab key={example.title} value={i}>
            {example.title}
          </Tabs.Tab>
        ))}
        <Tabs.Indicator className="valley-indicator" />
      </Tabs.List>
      {examples.map((example, i) => (
        <Tabs.Panel className="valley-dialog" key={example.title} value={i}>
          <div>{example.request}</div>
          <p>{example.answer}</p>
          <small>{example.source}</small>
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}
