"use client";
import { useState, useEffect } from "react";
import { CaretLeft, CaretRight, Info, Plus } from "@phosphor-icons/react";
import { siNotion, siSpotify, siDropbox, siNetflix } from "simple-icons";
import Link from "next/link";
import { api } from "@/trpc/react";
import { renewal, localParts } from "@/lib/goal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import "./paper.css";

const money = (cents: number) => "$" + (cents / 100).toFixed(2);
function Badge({ name }: { name: string }) {
  const label = name.toLowerCase();
  const brand = [siNotion, siSpotify, siDropbox, siNetflix].find((b) =>
    label.includes(b.title.toLowerCase()),
  );
  const figma = label.includes("figma");
  const google = label.includes("google");
  return (
    <span
      aria-hidden
      className="app-icon"
      style={{
        background:
          google || brand === siNotion
            ? "white"
            : brand === siDropbox
              ? "#0766ff"
              : figma || brand
                ? "#091011"
                : "#7850cf",
      }}
    >
      {figma ? (
        <span className="figma">
          {["#f64b1e", "#ff8778", "#a35aff", "#0dc3ff", "#14d094"].map(
            (color) => (
              <i key={color} style={{ background: color }} />
            ),
          )}
        </span>
      ) : google ? (
        <b className="bg-gradient-to-b from-red-500 via-yellow-400 to-blue-600 bg-clip-text text-[1.55em] font-bold text-transparent">
          1
        </b>
      ) : brand ? (
        <svg
          viewBox="0 0 24 24"
          width="78%"
          height="78%"
          fill={brand === siDropbox ? "white" : "#" + brand.hex}
        >
          <path d={brand.path} />
        </svg>
      ) : (
        name[0]?.toUpperCase()
      )}
    </span>
  );
}
type Payment = { id: string; name: string; cents: number; date: Date };
function Sheet({
  month,
  items,
  onMove,
  today,
}: {
  month: Date;
  items: Payment[];
  onMove: (delta: number) => void;
  today: Date;
}) {
  const offset = (month.getDay() + 6) % 7;
  const year = month.getFullYear(),
    index = month.getMonth();
  const n = new Date(year, index + 1, 0).getDate();
  const [focus, setFocus] = useState<number>();
  return (
    <div className="paper">
      <div className="mb-2 flex items-center">
        <h2 className="mr-auto text-xl font-semibold tracking-tight">
          {month.toLocaleString("en", { month: "long" })}{" "}
          <span className="font-normal text-neutral-400">{year}</span>
        </h2>
        {[-1, 1].map((delta) => (
          <button
            key={delta}
            className="text-muted-foreground hover:bg-muted grid size-11 place-items-center rounded-full md:size-9"
            aria-label={delta === 1 ? "Next month" : "Previous month"}
            onClick={() => onMove(delta)}
          >
            {delta === 1 ? <CaretRight size={19} /> : <CaretLeft size={19} />}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-7 place-items-center gap-y-1 text-sm">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((weekday) => (
          <span
            key={weekday}
            className="text-muted-foreground mb-1 text-[13px]"
          >
            {weekday}
          </span>
        ))}
        {Array.from({ length: Math.ceil((offset + n) / 7) * 7 }, (_, i) => {
          const date = new Date(year, index, 1 + i - offset);
          const day = date.getDate(),
            active = date.getMonth() === index;
          const due = active
            ? items.filter((p) => p.date.getDate() === day)
            : [];
          const payment = due[0];
          return (
            <div
              key={i}
              className="grid h-10 place-items-center text-[15px] font-medium"
            >
              {payment ? (
                <button
                  title={due.map((p) => p.name).join(", ")}
                  aria-label={day + " " + due.map((p) => p.name).join(", ")}
                  onClick={() => setFocus(focus === day ? undefined : day)}
                  className="relative"
                >
                  <div
                    style={{
                      transform: "rotate(" + (day % 3 === 0 ? -9 : 9) + "deg)",
                    }}
                  >
                    <Badge name={payment.name} />
                  </div>
                  <span className="bg-card absolute -right-2 -bottom-1 rounded-lg px-1 text-[10px] font-semibold shadow-sm">
                    {day}
                  </span>
                  {due.length > 1 && (
                    <span className="absolute -top-1 -right-2 text-[10px]">
                      +{due.length - 1}
                    </span>
                  )}
                </button>
              ) : (
                <span
                  className={
                    !active
                      ? "text-neutral-300 dark:text-neutral-600"
                      : date.toDateString() === today.toDateString()
                        ? "bg-foreground text-background grid size-8 place-items-center rounded-full"
                        : ""
                  }
                >
                  {day}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {focus && (
        <div className="mt-3 border-t pt-2 text-sm">
          {items
            .filter((p) => p.date.getDate() === focus)
            .map((p) => (
              <p key={p.id}>
                {p.name} · {money(p.cents)}
              </p>
            ))}
        </div>
      )}
    </div>
  );
}

export default function Subscriptions() {
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    const sync = () => setToday(new Date());
    sync();
    window.addEventListener("focus", sync);
    return () => window.removeEventListener("focus", sync);
  }, []);
  const [page, setPage] = useState({ offset: 0, direction: 0 });
  const [sort, setSort] = useState("date");
  const [info, setInfo] = useState(false),
    [adding, setAdding] = useState(false);
  const query = api.assistant.list.useQuery();
  const add = api.assistant.add.useMutation({
    onSuccess: async () => {
      setAdding(false);
      await query.refetch();
    },
  });
  if (!today)
    return (
      <p role="status" className="m-auto">
        Loading calendar…
      </p>
    );
  const month = new Date(
    today.getFullYear(),
    today.getMonth() + page.offset,
    1,
  );
  function payments(m: Date) {
    const list: Payment[] = [];
    for (const t of query.data?.tasks ?? []) {
      if (
        t.kind !== "subscription" ||
        t.paused ||
        !["waiting_for_event", "running", "verifying"].includes(t.state) ||
        typeof t.scope.at !== "string"
      )
        continue;
      const when = renewal(
        m.getFullYear(),
        m.getMonth(),
        t.scope.at,
        t.timeZone,
      );
      if (
        when.getTime() + 59999 < new Date(t.scope.at).getTime() ||
        when >= t.expiresAt
      )
        continue;
      const p = localParts(when, t.timeZone);
      list.push({
        id: t.id,
        date: new Date(p.year, p.month - 1, p.day),
        name: t.goal,
        cents: Number(t.scope.cents),
      });
    }
    return list;
  }
  const items = payments(month);
  const start = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  const upcoming = items
    .filter((p) => page.offset !== 0 || p.date >= start)
    .sort((a, b) => (sort === "date" ? +a.date - +b.date : b.cents - a.cents));
  function turn(direction: number) {
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    setPage((p) => ({
      direction: reduced ? 0 : direction,
      offset: p.offset + direction,
    }));
  }
  const prev = new Date(
    month.getFullYear(),
    month.getMonth() - page.direction,
    1,
  );
  return (
    <main className="mx-auto w-full max-w-[430px] px-5 pt-2 pb-12 md:pt-10">
      <header className="flex items-center justify-between">
        <Link
          href="/dashboard"
          aria-label="Back to chat"
          className="max-md:grid max-md:size-11 max-md:place-items-center"
        >
          <CaretLeft size={21} />
        </Link>
        <h1 className="font-semibold tracking-tight">Subscriptions</h1>
        <button
          aria-label="Subscription information"
          className="max-md:grid max-md:size-11 max-md:place-items-center"
          onClick={() => setInfo(!info)}
        >
          <Info size={19} />
        </button>
      </header>
      {info && (
        <p className="text-muted-foreground mt-3 text-sm">
          Monthly estimates in USD. Renewals use the time zone you saved. Manage
          reminders in{" "}
          <Link className="underline" href="/automations">
            Automations
          </Link>
          . No payments are made.
        </p>
      )}
      <div className="mt-8 mb-12 text-center" aria-live="polite">
        <div className="text-[46px] leading-tight font-semibold tracking-[-.045em] tabular-nums">
          {query.isLoading
            ? "…"
            : money(upcoming.reduce((sum, p) => sum + p.cents, 0))}
        </div>
        <p className="text-muted-foreground mt-1 text-sm">
          {!page.offset
            ? "Remaining this month"
            : (page.offset > 0 ? "Due in " : "Scheduled in ") +
              month.toLocaleString("en", { month: "long" })}
        </p>
      </div>
      <div className="book relative">
        <div className="rings">
          {Array.from({ length: 12 }, (_, i) => (
            <i key={i} />
          ))}
        </div>
        <Sheet
          key={page.offset}
          month={page.direction < 0 ? prev : month}
          items={page.direction < 0 ? payments(prev) : items}
          today={today}
          onMove={turn}
        />
        {page.direction !== 0 && (
          <div
            key={"flip" + page.offset}
            aria-hidden
            inert
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget)
                setPage((p) => ({ ...p, direction: 0 }));
            }}
            className={"flip " + (page.direction < 0 ? "back" : "")}
          >
            <Sheet
              month={page.direction > 0 ? prev : month}
              items={page.direction > 0 ? payments(prev) : items}
              today={today}
              onMove={turn}
            />
          </div>
        )}
      </div>
      <div className="mt-10 mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold tracking-tight">
          {page.offset < 0 ? "Renewals" : "Upcoming"}
        </h2>
        <select
          aria-label="Sort renewals"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="bg-muted rounded-full px-3 py-1.5 text-xs"
        >
          <option value="date">By date</option>
          <option value="amount">By price</option>
        </select>
      </div>
      {query.isError && (
        <button onClick={() => void query.refetch()}>
          Unable to load. Retry
        </button>
      )}
      {upcoming.map((p) => (
        <Link
          href="/automations"
          key={p.id}
          className="mb-3.5 flex items-center gap-3"
        >
          <Badge name={p.name} />
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold">{p.name}</h3>
            <p className="text-muted-foreground text-xs">
              {p.date.toLocaleString("en-US", {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}
            </p>
          </div>
          <span className="text-sm font-semibold tabular-nums">
            {money(p.cents)}
          </span>
        </Link>
      ))}
      {!upcoming.length && !query.isError && !query.isLoading && (
        <p className="text-muted-foreground text-sm">
          No renewals due this month.
        </p>
      )}
      <button
        onClick={() => setAdding(!adding)}
        className="mt-3 flex items-center gap-1 text-sm font-medium"
      >
        <Plus />
        Add subscription
      </button>
      {adding && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            add.mutate({
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              spec: {
                kind: "subscription",
                goal: data.get("name") as string,
                cents: Math.round(Number(data.get("amount")) * 100),
                at: new Date(
                  (data.get("date") as string) + "T09:00",
                ).toISOString(),
              },
            });
          }}
        >
          <Input
            required
            name="name"
            placeholder="Service name"
            aria-label="Service name"
          />
          <Input
            required
            name="amount"
            type="number"
            step=".01"
            min=".01"
            placeholder="Monthly cost in USD"
            aria-label="Monthly cost in USD"
          />
          <label className="block text-sm">
            Next renewal at 9 am · alert one day before
            <Input required type="date" name="date" />
          </label>
          <Button disabled={add.isPending}>Track for one year</Button>
          {add.error && <p role="alert">{add.error.message}</p>}
        </form>
      )}
    </main>
  );
}
