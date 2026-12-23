"use client";
import { useState } from "react";
import { ArrowUp, DownloadSimple } from "@phosphor-icons/react";
import { nextLocalRun, parseRoutine, routineLabel } from "@/lib/routine";
import { reminderTime } from "@/lib/reminder-time";
import { calendarFile } from "@/lib/calendar-file";

const starters = [
  ["Weekdays", "Remind me every weekday at 8:30 AM to review my priorities"],
  ["Every Friday", "Remind me every Friday at 5 PM to plan next week"],
  ["Tomorrow", "Remind me tomorrow at 9 AM to call Mira"],
] as const;
type Plan = { goal: string; zone: string; dates: Date[]; label: string };

function preview(request: string): Plan | string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = new Date();
  const routine = parseRoutine(request);
  if (routine) {
    if ("question" in routine) return routine.question;
    const dates: Date[] = [];
    let after = now;
    for (let i = 0; i < 3; i++) {
      after = nextLocalRun(
        routine.cadence,
        routine.hour,
        routine.minute,
        zone,
        after,
      );
      dates.push(after);
    }
    return {
      goal: routine.goal,
      zone,
      dates,
      label: routineLabel(routine.cadence),
    };
  }
  const single = reminderTime(request.trim(), zone, now);
  if (!single)
    return "Try “Remind me tomorrow at 9 AM to call Mira” or choose an example below.";
  if ("question" in single) return single.question;
  if ("options" in single)
    return "Add AM or PM to your time, then preview again.";
  if (single.goal.length > 300) return "Please shorten the reminder label.";
  if (single.at <= now) return "Choose a future time.";
  return { goal: single.goal, zone, dates: [single.at], label: "Once" };
}
export function RoutinePlanner() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Plan | string>();
  function show() {
    try {
      setResult(preview(text));
    } catch {
      setResult("Check the date and your device time zone, then try again.");
    }
  }
  function save(plan: Plan) {
    try {
      if (plan.dates.some((d) => +d <= Date.now()))
        return setResult("That time has passed. Preview the schedule again.");
      const url = URL.createObjectURL(
        new Blob([calendarFile(plan.goal, plan.dates)], {
          type: "text/calendar;charset=utf-8",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "hedwigs-reminders.ics";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setResult(
        "This browser couldn’t create the file. Try again in a new browser.",
      );
    }
  }
  return (
    <form
      className="valley-form"
      id="planner"
      onSubmit={(e) => {
        e.preventDefault();
        show();
      }}
    >
      <div className="valley-compose">
        <textarea
          aria-label="Plan reminders"
          id="request"
          maxLength={420}
          placeholder="Remind me every weekday at 8:30 AM to…"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setResult(undefined);
          }}
          rows={2}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              show();
            }
          }}
        />
        <div className="valley-actions">
          <span>Preview on this device</span>
          <button type="submit" aria-label="Preview reminders">
            <ArrowUp size={22} weight="bold" />
          </button>
        </div>
        <div aria-live="polite">
          {typeof result === "string" ? (
            <p className="valley-hint">{result}</p>
          ) : (
            result && (
              <div className="valley-dates">
                <strong>{result.goal}</strong>
                <small>
                  {result.label} · {result.zone}
                </small>
                <ol>
                  {result.dates.map((date) => (
                    <li key={date.toISOString()}>
                      {date.toLocaleString("en-US", {
                        timeZone: result.zone,
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </li>
                  ))}
                </ol>
                <button type="button" onClick={() => save(result)}>
                  <DownloadSimple size={18} />
                  Download{" "}
                  {result.dates.length === 1 ? "one event" : "these 3 events"}
                </button>
                <small>
                  Import the file in your calendar to set alerts. Nothing has
                  been scheduled yet.
                </small>
              </div>
            )
          )}
        </div>
      </div>
      <div className="valley-ideas">
        {starters.map(([label, s]) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              setText(s);
              setResult(preview(s));
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </form>
  );
}
