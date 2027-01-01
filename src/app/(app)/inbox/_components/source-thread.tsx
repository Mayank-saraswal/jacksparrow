"use client";
import Link from "next/link";
import { useState } from "react";
import { ThreadView } from "./thread-view";
import { ComposeSheet, type ComposeInitial } from "./compose-sheet";

export function SourceThread({ id }: { id: string }) {
  const [compose, setCompose] = useState<ComposeInitial>();
  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col">
      <Link className="p-4 text-sm underline" href="/dashboard">
        Back to Hedwigs
      </Link>
      <div className="min-h-0 flex-1">
        <ThreadView threadId={id} onCompose={setCompose} />
      </div>
      <ComposeSheet
        open={!!compose}
        initial={compose}
        onOpenChange={(open) => {
          if (!open) setCompose(undefined);
        }}
      />
    </div>
  );
}
