"use client";
import { useState } from "react";
import { api } from "@/trpc/react";
import { InsightCard } from "./insight-card";
export function AiFeed() {
  const [limit, setLimit] = useState(3);
  const feed = api.feed.getInsights.useQuery(
    { limit: limit + 1 },
    { refetchOnWindowFocus: true, staleTime: 15000 },
  );
  if (feed.error)
    return (
      <button className="mb-6 text-sm" onClick={() => void feed.refetch()}>
        Retry inbox suggestions
      </button>
    );
  if (!feed.data?.length) return null;
  return (
    <section className="mb-7 space-y-2" aria-label="Inbox suggestions">
      <h2 className="mt-6 font-medium">Worth a look</h2>
      <p className="text-muted-foreground mb-3 text-xs">
        Recent unread Gmail messages. Dismissing a suggestion leaves your inbox
        unchanged.
      </p>
      {feed.data.slice(0, limit).map((insight) => (
        <InsightCard key={insight.id} insight={insight} />
      ))}
      {feed.data.length > limit && limit < 48 && (
        <button
          className="p-2 text-sm underline"
          onClick={() => setLimit(Math.min(limit + 6, 48))}
        >
          Show more
        </button>
      )}
    </section>
  );
}
