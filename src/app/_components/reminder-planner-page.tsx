import Link from "next/link";
import Image from "next/image";
import { RoutinePlanner } from "./routine-planner";

// The explicit planner URL and maintenance mode remain usable without an account.
export function ReminderPlannerPage({ maintenance }: { maintenance: boolean }) {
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
          <h1 id="hero-title">Reminder planner</h1>
          <p>
            {maintenance
              ? "Plan reminders on this device and export them to your calendar. Chat and account sync are paused for database maintenance."
              : "Preview reminders on this device and download the dates for your calendar. No account or app access needed."}
          </p>
          <RoutinePlanner />
        </div>
      </section>
    </main>
  );
}
