"use client";

import * as React from "react";
import { stashLandingDraft } from "@/lib/landing-draft";
import { useRouter } from "next/navigation";
import { ArrowRight, Sparkle } from "@phosphor-icons/react/dist/ssr";

export function LandingChatInput({
  isSignedIn,
  className,
  placeholder = "Ask the AI assistant to do something...",
}: {
  isSignedIn: boolean;
  className?: string;
  placeholder?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const [error, setError] = React.useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || isSubmitting) return;

    if (!stashLandingDraft(query.trim())) {
      setError(true);
      return;
    }
    setIsSubmitting(true);
    router.push(isSignedIn ? "/dashboard" : "/sign-up");
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`group relative items-center ${className ?? "mx-auto mt-8 w-full max-w-[500px]"}`}
    >
      <div className="text-muted-foreground pointer-events-none absolute left-4 z-10 flex items-center justify-center transition-colors duration-300 group-focus-within:text-[#FF4C00]">
        <Sparkle weight="fill" className="size-5" />
      </div>
      <input
        type="text"
        aria-label="Ask Hedwigs"
        maxLength={16000}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        disabled={isSubmitting}
        className="bg-background/50 border-border/80 text-foreground ring-offset-background hover:border-border placeholder:text-muted-foreground h-[52px] w-full rounded-full border pr-[54px] pl-[46px] text-[18px] leading-normal tracking-normal shadow-lg backdrop-blur-xl transition-all duration-300 focus-visible:border-[#FF4C00] focus-visible:ring-1 focus-visible:ring-[#FF4C00] focus-visible:outline-none disabled:opacity-50 sm:text-[20px] dark:hover:border-neutral-600"
      />
      <button
        type="submit"
        aria-label="Continue to chat"
        disabled={!query.trim() || isSubmitting}
        className="absolute right-1.5 flex h-10 w-10 items-center justify-center rounded-full bg-[#FF4C00] text-white shadow-sm transition-all duration-300 hover:bg-[#e64400] disabled:scale-90 disabled:opacity-0"
      >
        <ArrowRight weight="bold" className="size-4" />
      </button>
      {error && (
        <span
          role="alert"
          className="text-foreground absolute top-full left-0 mt-1 w-full text-xs leading-tight tracking-normal"
        >
          Temporary storage unavailable. Copy your message before opening chat.
        </span>
      )}
    </form>
  );
}
