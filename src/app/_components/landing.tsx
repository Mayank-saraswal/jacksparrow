import { RoutinePlanner } from "./routine-planner";
import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, ArrowDown, Plus } from "@phosphor-icons/react/dist/ssr";
import {
  LandingChatInput,
  HomeMenu,
  SampleConversation,
} from "./landing-chat-input";

const apps = [
  ["gmail.svg", "Gmail"],
  ["google-calendar.svg", "Google Calendar"],
  ["notion.png", "Notion"],
  ["outlook.svg", "Outlook"],
  ["asana.webp", "Asana"],
  ["linear.webp", "Linear"],
  ["hubspot.svg", "HubSpot"],
  ["jira.png", "Jira"],
] as const;
const plans = [
  ["Free", "$0", "One connected account and 100 AI actions a month."],
  ["Pro", "$19", "Unlimited connections and 2,000 AI actions a month."],
  ["Business", "$49", "Shared inboxes, CRM and issue tracking for teams."],
  [
    "Enterprise",
    "Custom",
    "Single sign-on, audit logs and retention policies.",
  ],
] as const;
const questions = [
  [
    "What can I ask Hedwigs to do?",
    "Ask for a morning brief, set a reminder, or get a report from your connected apps. You can also track a specific email reply, job opening, document or software release.",
  ],
  [
    "What happens when I close the app?",
    "Scheduled reminders and active watches keep running on the server. You can see updates in Activity or opt in to delivery through a linked Telegram or WhatsApp chat.",
  ],
  [
    "Can Hedwigs send messages on its own?",
    "You review the recipient, account and content before a message goes out. Changing the draft requires fresh approval. You can cancel pending work in Activity.",
  ],
  [
    "How do I manage personal information?",
    "You can edit or forget saved facts in Settings, pause automations and disconnect apps. Chat history is separate from saved facts. Provider records have their own retention settings.",
  ],
] as const;

export function Landing({
  signedIn,
  planner = false,
  maintenance = false,
}: {
  signedIn: boolean;
  planner?: boolean;
  maintenance?: boolean;
}) {
  const start = planner ? "#request" : signedIn ? "/dashboard" : "/sign-up";
  const action = planner
    ? "Plan reminders"
    : signedIn
      ? "Open chat"
      : "Get started";
  return (
    <main className="valley">
      <section className="valley-hero" aria-labelledby="hero-title">
        <Image
          src="/images/valley.webp"
          alt=""
          priority
          fill
          unoptimized
          className="valley-scenery"
        />
        <header className="valley-header">
          <Link href="/" className="valley-brand">
            <Image
              src="/logo/hedwigs.svg"
              alt=""
              width={40}
              height={32}
              unoptimized
            />
            Hedwigs
          </Link>
          <HomeMenu signedIn={signedIn} planner={planner} />
          <div className="valley-login">
            {!planner && !signedIn && <Link href="/sign-in">Sign in</Link>}
            <Link className="valley-button" href={start}>
              {action} <ArrowUpRight size={17} />
            </Link>
          </div>
        </header>
        <div className="valley-intro">
          <div className="valley-flight" aria-hidden="true">
            <svg viewBox="0 0 210 68" fill="none">
              <path
                d="M1 59C37 57 73 16 72 37 70 54 45 36 99 30"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeDasharray="3 5"
                strokeLinecap="round"
              />
            </svg>
            <Image
              src="/logo/hedwigs.svg"
              width={85}
              height={68}
              alt=""
              unoptimized
            />
          </div>
          <h1 id="hero-title">
            Your day, <em>taken care of.</em>
          </h1>
          <p>
            {planner
              ? maintenance
                ? "Plan reminders on this device and export them to your calendar. Chat and account sync are paused for database maintenance."
                : "Preview reminders on this device and download the dates for your calendar. No account or app access needed."
              : "Hedwigs is your personal AI assistant for planning your day, keeping up with email, and following through."}
          </p>
          {planner ? (
            <RoutinePlanner />
          ) : (
            <LandingChatInput signedIn={signedIn} />
          )}
        </div>
        <a
          className="valley-explore"
          href="#features"
          aria-label="Explore how Hedwigs works"
        >
          <ArrowDown size={19} />
        </a>
      </section>
      <div className="valley-body">
        <section id="features" className="valley-feature">
          <div>
            <small>How it works</small>
            <h2>
              Pick up where
              <br />
              you <em>left off.</em>
            </h2>
            <p>
              Give Hedwigs a task in your own words. It checks the apps you
              choose, keeps track of unfinished work, and brings decisions back
              to you.
            </p>
            <Link className="valley-textlink" href={start}>
              {action} <ArrowUpRight />
            </Link>
          </div>
          <div>
            <small>Example conversation</small>
            <SampleConversation />
          </div>
        </section>
        <section id="integrations" className="valley-connect">
          <small>Connectors</small>
          <h2>
            At home in <em>your apps.</em>
          </h2>
          <div>
            {apps.map(([src, name]) => (
              <span key={src}>
                <Image
                  unoptimized
                  src={"/logo/" + src}
                  width={25}
                  height={25}
                  alt=""
                />
                {name}
              </span>
            ))}
          </div>
          {!planner && (
            <Link
              href={signedIn ? "/integrations" : "/sign-up"}
              className="valley-textlink"
            >
              Connect your apps <ArrowUpRight />
            </Link>
          )}
        </section>
        {!planner && (
          <section id="pricing" className="valley-pricing">
            <small>Pricing</small>
            <h2>
              Start <em>for free.</em>
            </h2>
            <div>
              {plans.map(([name, price, summary]) => (
                <article key={name}>
                  <h3>{name}</h3>
                  <strong>{price}</strong>
                  {price.startsWith("$") && " / month"}
                  <p>{summary}</p>
                  <Link
                    className="valley-textlink"
                    href={
                      name === "Enterprise"
                        ? "mailto:sales@hedwigs.site"
                        : signedIn
                          ? "/settings/billing"
                          : start
                    }
                  >
                    {name === "Enterprise"
                      ? "Contact sales"
                      : signedIn
                        ? "View plan"
                        : action}
                    <ArrowUpRight />
                  </Link>
                </article>
              ))}
            </div>
          </section>
        )}
        <section id="faq" className="valley-faq">
          <h2>
            Good to <em>know.</em>
          </h2>
          <div>
            {(planner
              ? [
                  [
                    "Where is my reminder saved?",
                    "The preview runs in this tab. Download the calendar file and import it into your calendar app to save the listed reminders.",
                  ],
                  [
                    "Will reminders keep repeating?",
                    "The file includes only the dates you preview. Calendar alerts depend on your app and notification settings.",
                  ],
                  [
                    "Can the planner see my account?",
                    "The local planner has no access to your account or connected apps.",
                  ],
                ]
              : questions
            ).map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Plus size={20} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <footer>
          <Link className="valley-brand" href="/">
            <Image
              src="/logo/hedwigs.svg"
              alt=""
              width={34}
              height={28}
              unoptimized
            />
            Hedwigs
          </Link>
          {!maintenance && (
            <Link href={planner ? "/" : "/?planner=1"}>
              {planner ? "Back to Hedwigs" : "Try the reminder planner"}
            </Link>
          )}
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href={start}>{action}</Link>
        </footer>
      </div>
    </main>
  );
}
