import Link from "next/link";
import { LandingHeader } from "./site-header";
import { ReminderPlannerPage } from "./reminder-planner-page";
import {
  ArrowRight,
  CalendarBlank,
  Sparkle,
  MagnifyingGlass,
  ChatCircleDots,
  Check,
  ShieldCheck,
  MoonStars,
} from "@phosphor-icons/react/dist/ssr";

import { Reveal } from "./reveal";
import { Frame, SectionRule } from "./landing-frame";
import { AsciiSignal } from "./ascii-signal";
import { WorkflowAnimation } from "./workflow-animation";
import { LandingChatInput } from "./landing-chat-input";
import { TrustedBy } from "./trusted-by";

const FEATURES = [
  {
    index: 1,
    label: "Triage",
    icon: Sparkle,
    title: "Priority that sorts itself",
    body: "Every email is scored the moment it lands — urgent, important, or noise — so your Important tab only holds what truly matters.",
  },
  {
    index: 2,
    label: "Agent",
    icon: ChatCircleDots,
    title: "An assistant that drafts, never sends",
    body: "Ask it to reply, schedule, or follow up. It drafts the action and waits — nothing leaves your account until you approve it.",
  },
  {
    index: 3,
    label: "Calendar",
    icon: CalendarBlank,
    title: "Mail and calendar, one surface",
    body: "Accept invites from the thread, see your week without leaving the inbox, and book meetings in a keystroke.",
  },
  {
    index: 4,
    label: "Search",
    icon: MagnifyingGlass,
    title: "Find anything, instantly",
    body: "Hybrid search blends semantic recall with live mailbox lookups, so the right thread surfaces in under a second.",
  },
];

const STATS = [
  { value: "+2 hrs", label: "of sleep reclaimed each day" },
  { value: "2×", label: "faster through the inbox" },
  { value: "4 hrs", label: "saved every week" },
];

const FAQS = [
  {
    q: "How does the AI keep me in control?",
    a: "Every write action — sending mail, creating events, RSVPs — becomes a pending action you approve. The assistant can draft, but it can never act on your behalf without a tap.",
  },
  {
    q: "Which accounts can I connect?",
    a: "Gmail, Outlook, and Google Calendar today, connected securely through Corsair with tokens encrypted per user. More integrations land every month.",
  },
  {
    q: "Can I command it from my phone?",
    a: "Yes. Link Telegram or WhatsApp and message the bot — it drafts the same approvable actions and posts confirmation back to the chat.",
  },
  {
    q: "Is it keyboard-first?",
    a: "Completely. A command palette, single-key shortcuts, and an undo stack let you fly through your inbox without touching the mouse.",
  },
];

export function Landing({
  signedIn,
  planner = false,
  maintenance = false,
}: {
  signedIn: boolean;
  planner?: boolean;
  maintenance?: boolean;
}) {
  if (planner) return <ReminderPlannerPage maintenance={maintenance} />;
  const primaryHref = signedIn ? "/dashboard" : "/sign-up";

  return (
    <div className="classic-landing dark bg-background text-foreground">
      <LandingHeader signedIn={signedIn} />
      <main className="overflow-x-hidden">
        {/* Announcement bar */}
        <div className="mx-auto max-w-[1112px] px-4 pt-3 md:px-14">
          <Reveal>
            <div className="group border-border/60 text-foreground relative overflow-hidden rounded-[10px] border bg-gradient-to-r from-neutral-50 to-neutral-100 px-4 py-2.5 text-center text-[13px] font-medium tracking-wide dark:from-neutral-950 dark:to-neutral-900">
              <div className="relative z-10">
                <span className="opacity-90">
                  Introducing your AI chief of staff. It works your inbox so you
                  can sleep.{" "}
                </span>
                <Link
                  href={primaryHref}
                  className="inline-block bg-gradient-to-r from-[#FF4C00] to-[#ff8c00] bg-clip-text font-semibold text-transparent transition-opacity hover:opacity-80"
                >
                  Try it now →
                </Link>
              </div>
            </div>
          </Reveal>
        </div>

        {/* Hero */}
        <section className="relative z-0">
          <div className="fc-blueprint pointer-events-none absolute inset-0 z-0 opacity-50" />
          <div className="fc-sunrise pointer-events-none absolute inset-x-0 top-0 z-0 h-[520px]" />
          <div className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[600px] overflow-hidden opacity-60 mix-blend-screen">
            <AsciiSignal className="absolute inset-0 size-full" />
          </div>

          <Frame className="relative z-10 mx-auto max-w-[1112px]">
            <div className="mx-auto flex max-w-3xl flex-col items-center px-6 pt-16 pb-16 text-center sm:pt-24">
              <Reveal>
                <span className="group inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#E8E8E8] bg-white py-1 pr-1 pl-3 text-sm font-medium text-[#262626] shadow-sm transition-colors hover:border-[rgba(0,0,0,0.2)]">
                  Sleep more, inbox less
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#262626] text-white transition-colors group-hover:bg-[#FF4C00]">
                    <ArrowRight className="h-3 w-3" weight="bold" />
                  </div>
                </span>
              </Reveal>

              <Reveal delay={80}>
                <h1 className="mt-6 text-[clamp(2rem,9.05vw,2.5rem)] leading-[1.12] font-medium tracking-[-0.035em] text-balance sm:text-6xl">
                  The AI{" "}
                  <LandingChatInput
                    isSignedIn={signedIn}
                    placeholder="Assistant"
                    className="mx-2 my-1 inline-flex w-[220px] align-middle shadow-sm sm:my-[-8px] sm:w-[300px]"
                  />{" "}
                  that runs your inbox and calendar
                  <br className="hidden sm:inline" />{" "}
                  <span className="inline-block">so you can</span>{" "}
                  <span className="text-primary inline-block">sleep 2 hours more</span>
                </h1>
              </Reveal>

              <Reveal delay={160}>
                <p className="text-muted-foreground mt-5 max-w-xl text-[15px] text-balance sm:text-base">
                  Mail, calendar, and an AI agent that triages, drafts, and
                  schedules across every app you work in. You stay in control —
                  nothing sends without your approval. Close the laptop earlier.
                </p>
              </Reveal>

              <Reveal delay={240}>
                <div className="mt-6 flex justify-center">
                  <Link
                    href="#features"
                    className="text-muted-foreground hover:text-foreground decoration-border hover:decoration-foreground text-[13px] font-medium underline underline-offset-4 transition-colors"
                  >
                    Or see how it works ↓
                  </Link>
                </div>
              </Reveal>
            </div>

            <Reveal delay={320}>
              <div className="relative mx-auto mt-4 max-w-5xl px-6 pb-16 sm:mt-8">
                <div className="border-border bg-background overflow-hidden rounded-2xl border shadow-2xl ring-1 ring-white/10 dark:shadow-[0_0_80px_-20px_rgba(255,76,0,0.15)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/inbox-feature.png"
                    alt="Hedwigs Inbox Feature"
                    className="h-auto w-full object-cover"
                  />
                </div>
              </div>
            </Reveal>
          </Frame>
        </section>

        <TrustedBy />

        <Frame className="mx-auto max-w-[1112px]">
          <div className="border-border/50 border-t px-6 py-16">
            <Reveal className="mb-4 text-center">
              <p className="text-muted-foreground font-mono text-[11px] tracking-[0.18em] uppercase">
                <span className="text-primary">{"// "}</span>How it works
              </p>
              <h2 className="mt-3 text-2xl font-medium tracking-tight sm:text-4xl">
                From signal to drafted action
              </h2>
            </Reveal>
            <Reveal delay={100}>
              <WorkflowAnimation />
            </Reveal>
          </div>
        </Frame>

        <SectionRule index={1} total={7} title="Main Features" />

        {/* Features */}
        <Frame id="features" className="mx-auto max-w-[1112px]">
          <div className="px-6 py-16">
            <Reveal className="mb-10 text-center">
              <p className="text-muted-foreground font-mono text-[11px] tracking-[0.18em] uppercase">
                <span className="text-primary">{"// "}</span>Core
              </p>
              <h2 className="mt-3 text-2xl font-medium tracking-tight sm:text-4xl">
                Everything your inbox should already do
              </h2>
            </Reveal>

            <div className="grid gap-4 sm:grid-cols-2">
              {FEATURES.map((f, i) => {
                const Icon = f.icon;
                return (
                  <Reveal key={f.index} delay={i * 80}>
                    <div className="group border-border fc-card-gradient relative h-full overflow-hidden rounded-xl border p-5 transition hover:border-neutral-400">
                      <div className="relative z-10">
                        <p className="text-muted-foreground font-mono text-[11px] tracking-[0.18em] uppercase">
                          <span className="text-neutral-500">
                            [ {String(f.index).padStart(2, "0")} /{" "}
                            {String(FEATURES.length).padStart(2, "0")} ]
                          </span>{" "}
                          · {f.label}
                        </p>
                        <span className="text-foreground mt-3 flex size-9 items-center justify-center rounded-lg">
                          <Icon weight="fill" className="size-4" />
                        </span>
                        <h3 className="mt-3 text-base font-semibold tracking-tight">
                          {f.title}
                        </h3>
                        <p className="text-muted-foreground mt-1.5 text-sm">
                          {f.body}
                        </p>
                      </div>
                    </div>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </Frame>

        <SectionRule index={2} total={7} title="Agent" />

        {/* Code / terminal panel */}
        <Frame className="mx-auto max-w-[1112px]">
          <div className="grid items-center gap-8 px-6 py-16 sm:grid-cols-2">
            <Reveal>
              <p className="text-muted-foreground font-mono text-[11px] tracking-[0.18em] uppercase">
                <span className="text-primary">{"// "}</span>Agent ready
              </p>
              <h2 className="mt-3 text-2xl font-medium tracking-tight sm:text-3xl">
                Command it in plain language
              </h2>
              <p className="text-muted-foreground mt-3 text-sm">
                From the web, the command palette, or a chat message — describe
                what you want and the agent assembles the actions. Every send
                and event is an approval away, never a surprise.
              </p>
              <ul className="mt-4 space-y-2 text-sm">
                {[
                  "Reply, forward, and schedule from one prompt",
                  "Approve / edit / reject every drafted action",
                  "Works in Telegram & WhatsApp too",
                ].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <Check weight="bold" className="text-primary size-4" />
                    {t}
                  </li>
                ))}
              </ul>
            </Reveal>

            <Reveal delay={120}>
              <div className="border-border relative overflow-hidden rounded-xl border bg-[oklch(0.18_0.01_60)] font-mono text-[12px] text-neutral-200 shadow-lg">
                <div className="relative z-10 flex items-center gap-2 border-b border-white/10 bg-black/20 px-3 py-2 text-neutral-400 backdrop-blur-sm">
                  <ChatCircleDots className="size-3.5" /> ask
                </div>
                <pre className="relative z-10 overflow-x-auto p-4 leading-relaxed drop-shadow-md">
                  <span className="text-neutral-400">{"> "}</span>
                  {"schedule a call with bob@x.com Thursday 9am\n"}
                  {"  and email him that I look forward to it\n\n"}
                  <span className="text-primary">{"drafted 2 actions ✓"}</span>
                  {"\n  1. create_event · Thu 09:00 · bob@x.com\n"}
                  {"  2. send_email · bob@x.com\n\n"}
                  <span className="text-neutral-400">
                    {"awaiting approval…"}
                  </span>
                </pre>
              </div>
            </Reveal>
          </div>
        </Frame>

        <SectionRule index={3} total={7} title="Results" />

        {/* Stats */}
        <Frame className="mx-auto max-w-[1112px]">
          <div className="px-6 py-12">
            <div className="border-border bg-border grid gap-px overflow-hidden rounded-xl border sm:grid-cols-3">
              {STATS.map((s, i) => (
                <Reveal
                  key={s.label}
                  delay={i * 80}
                  className="group fc-card-gradient relative overflow-hidden"
                >
                  <div className="relative z-10 p-6 text-center">
                    <p className="text-foreground text-3xl font-medium tracking-tight drop-shadow-md">
                      {s.value}
                    </p>
                    <p className="text-muted-foreground mt-1 text-xs drop-shadow-sm">
                      {s.label}
                    </p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </Frame>

        <SectionRule index={4} total={7} title="Testimonials" />

        {/* Testimonials */}
        <Frame className="mx-auto max-w-[1112px]">
          <div className="px-6 py-16">
            <Reveal className="mb-8 text-center">
              <p className="text-muted-foreground font-mono text-[11px] tracking-[0.18em] uppercase">
                <span className="text-primary">{"// "}</span>Loved by power
                users
              </p>
              <h2 className="mt-3 text-2xl font-medium tracking-tight sm:text-4xl">
                People fly through email again
              </h2>
            </Reveal>
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                {
                  q: "I cleared my inbox before my coffee got cold.",
                  by: "@morgan",
                },
                {
                  q: "The approval flow means I actually trust the AI.",
                  by: "@chrisd",
                },
                { q: "Telegram + inbox is unreasonably good.", by: "@alexr" },
              ].map((t, i) => (
                <Reveal key={t.by} delay={i * 80}>
                  <figure className="group border-border fc-card-gradient relative h-full overflow-hidden rounded-xl border p-5">
                    <div className="relative z-10">
                      <blockquote className="text-sm drop-shadow-sm">
                        &ldquo;{t.q}&rdquo;
                      </blockquote>
                      <figcaption className="text-muted-foreground mt-3 font-mono text-[11px] drop-shadow-sm">
                        {t.by}
                      </figcaption>
                    </div>
                  </figure>
                </Reveal>
              ))}
            </div>
          </div>
        </Frame>

        <SectionRule index={5} total={7} title="Pricing" />

        {/* Pricing cards */}
        <Frame id="pricing" className="mx-auto max-w-[1112px]">
          <div className="px-6 py-16">
            <Reveal className="mb-10 text-center">
              <p className="text-muted-foreground font-mono text-[11px] tracking-[0.18em] uppercase">
                <span className="text-primary">{"// "}</span>Simple pricing
              </p>
              <h2 className="mt-3 text-2xl font-medium tracking-tight sm:text-4xl">
                Plans that scale with your sleep
              </h2>
            </Reveal>

            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  name: "Free",
                  price: "$0",
                  period: "/month",
                  desc: "Perfect for personal email triage.",
                  cta: "Get started",
                  href: primaryHref,
                  features: [
                    "1 connected account",
                    "100 AI actions / month",
                    "Standard email delivery",
                    "Single user workspace",
                  ],
                },
                {
                  name: "Pro",
                  price: "$19",
                  period: "/month",
                  desc: "For active professionals and power users.",
                  cta: "Upgrade to Pro",
                  href: primaryHref,
                  features: [
                    "Unlimited connected accounts",
                    "2,000 AI actions / month",
                    "Shared inboxes",
                    "Priority support response",
                  ],
                },
                {
                  name: "Business",
                  price: "$49",
                  period: "/month",
                  desc: "For team collaboration and business tools.",
                  cta: "Try Business free",
                  href: primaryHref,
                  features: [
                    "Everything in Pro",
                    "Slack integration channel",
                    "CRM integrations",
                    "Issue Tracker & Meetings",
                  ],
                },
                {
                  name: "Enterprise",
                  price: "Custom",
                  period: "",
                  desc: "For teams requiring compliance and dedicated resources.",
                  cta: "Contact Sales",
                  href: "mailto:sales@hedwigs.site",
                  features: [
                    "Everything in Business",
                    "Single Sign-On (SSO)",
                    "Custom Audit Logs",
                    "Advanced Retention Policies",
                  ],
                },
              ].map((p, i) => (
                <Reveal key={p.name} delay={i * 80}>
                  <div className="group border-border fc-card-gradient relative flex h-full flex-col justify-between overflow-hidden rounded-xl border p-6 transition hover:border-neutral-400">
                    <div className="relative z-10">
                      <p className="text-muted-foreground font-mono text-[11px] tracking-[0.18em] uppercase">
                        {p.name}
                      </p>
                      <div className="mt-4 flex items-baseline gap-1">
                        <span className="text-foreground text-3xl font-medium tracking-tight">
                          {p.price}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {p.period}
                        </span>
                      </div>
                      <p className="text-muted-foreground mt-2 min-h-[32px] text-xs">
                        {p.desc}
                      </p>
                      <ul className="text-muted-foreground border-border/60 mt-6 space-y-2 border-t pt-6 text-xs">
                        {p.features.map((f) => (
                          <li key={f} className="flex items-start gap-2">
                            <Check className="mt-0.5 size-3.5 shrink-0 text-neutral-600" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="relative z-10 mt-8">
                      <Link
                        href={p.href}
                        className="flex h-9 w-full items-center justify-center rounded-full bg-[rgba(0,0,0,0.04)] px-4 text-xs font-medium text-[#262626] shadow-xs transition-colors hover:bg-[rgba(0,0,0,0.08)]"
                      >
                        {p.cta}
                      </Link>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </Frame>

        <SectionRule index={6} total={7} title="Get Started" />

        {/* CTA */}
        <Frame className="mx-auto max-w-[1112px]">
          <div className="px-6 py-16">
            <Reveal>
              <div className="fc-sunrise border-border fc-card-gradient relative overflow-hidden rounded-2xl border p-10 text-center">
                <div className="from-card/40 via-card/70 to-card pointer-events-none absolute inset-0 -z-10 bg-linear-to-b" />
                <p className="text-muted-foreground font-mono text-[11px] tracking-[0.18em] uppercase">
                  <span className="text-primary">{"// "}</span>Get started
                </p>
                <h2 className="mt-3 text-2xl font-medium tracking-tight sm:text-4xl">
                  Ready to sleep two hours more?
                </h2>
                <p className="text-muted-foreground mx-auto mt-2 max-w-md text-sm">
                  Connect your mail in a minute. Tokens are encrypted per user
                  and nothing sends without your approval.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <Link
                    href={primaryHref}
                    className="flex h-10 items-center justify-center gap-2 rounded-full bg-[#FF4C00] px-6 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#e64400]"
                  >
                    <MoonStars weight="fill" className="size-4" /> Get more
                    sleep
                  </Link>
                  <Link
                    href="/integrations"
                    className="inline-flex h-10 items-center justify-center rounded-full border border-[rgba(255,255,255,0.05)] bg-[rgba(255,255,255,0.1)] px-6 text-sm font-medium text-white transition-colors hover:border-[rgba(255,255,255,0.1)] hover:bg-[rgba(255,255,255,0.2)]"
                  >
                    Connect accounts
                  </Link>
                </div>
              </div>
            </Reveal>
          </div>
        </Frame>

        <SectionRule index={7} total={7} title="FAQ" />

        {/* FAQ */}
        <Frame className="mx-auto max-w-[1112px]">
          <div className="mx-auto max-w-3xl px-6 py-16">
            <Reveal className="mb-8 text-center">
              <h2 className="text-2xl font-medium tracking-tight sm:text-4xl">
                Frequently asked questions
              </h2>
            </Reveal>
            <div className="divide-border border-border divide-y border-y">
              {FAQS.map((f) => (
                <details key={f.q} className="group py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium">
                    {f.q}
                    <span className="text-muted-foreground ml-4 transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="text-muted-foreground mt-2 text-sm">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </Frame>
      </main>
      {/* Footer */}
      <footer className="border-border relative overflow-hidden border-t">
        <div className="text-muted-foreground mx-auto flex max-w-[1112px] flex-col items-center justify-between gap-4 px-6 py-8 text-xs sm:flex-row">
          <div className="text-foreground flex items-center gap-1.5 font-semibold">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo/FIRE_SVG_Animated.svg" alt="" className="size-4" />
            Hedwigs
          </div>
          <p className="flex items-center gap-1.5">
            <ShieldCheck className="size-3.5" /> Tokens encrypted per user ·
            approval-gated actions
          </p>
          <div className="flex items-center gap-3">
            <Link
              href="/privacy"
              className="hover:text-foreground transition-colors"
            >
              Privacy
            </Link>
            <span>·</span>
            <Link
              href="/terms"
              className="hover:text-foreground transition-colors"
            >
              Terms
            </Link>
          </div>
          <p>© {new Date().getFullYear()} Hedwigs</p>
        </div>
      </footer>
    </div>
  );
}
