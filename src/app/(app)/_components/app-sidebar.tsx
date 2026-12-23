"use client";
import Image from "next/image";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { UserButton, OrganizationSwitcher, useAuth } from "@clerk/nextjs";
import {
  Tray,
  CalendarBlank,
  UsersThree,
  PlugsConnected,
  GearSix,
  CreditCard,
  Plus,
  Pencil,
  Trash,
  ClockCounterClockwise,
  Bell,
  Stack,
  Sun,
  Moon,
  List,
  X,
  PaperPlaneTilt,
} from "@phosphor-icons/react";
import { api } from "@/trpc/react";
import { cn } from "@/lib/utils";
import { useRealtimeSync } from "@/hooks/use-realtime-sync";

const nav = [
  ["/activity", "Activity", ClockCounterClockwise],
  ["/automations", "Automations", Bell],
  ["/subscriptions", "Subscriptions", Stack],
  ["/integrations", "Connectors", PlugsConnected],
  ["/inbox", "Inbox", Tray],
  ["/calendar", "Calendar", CalendarBlank],
  ["/team", "Team", UsersThree],
  ["/scheduled", "Scheduled", PaperPlaneTilt],
] as const;

export function AppSidebar() {
  const path = usePathname(),
    { userId } = useAuth(),
    utils = api.useUtils();
  const [open, setOpen] = React.useState(false);
  const history = api.chat.getConversations.useQuery();
  const feed = api.assistant.list.useQuery(undefined, {
    refetchInterval: 60000,
  });
  useRealtimeSync(userId, (row) => {
    if (row.type !== "assistant") {
      void utils.feed.invalidate();
      return;
    }
    void utils.assistant.list.invalidate();
    void utils.pending.invalidate();
    void utils.chat.invalidate();
  });

  const count =
    feed.data?.prefs?.notify === false ? 0 : feed.data?.events.length;
  function theme() {
    const dark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("appearance", dark ? "dark" : "light");
  }
  return (
    <>
      <div className="flex h-12 shrink-0 items-center justify-between px-4 md:hidden">
        <button
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={21} /> : <List size={22} />}
        </button>
        <Link href="/dashboard" className="font-semibold tracking-tight">
          Hedwigs
        </Link>
        <UserButton />
      </div>
      {open && (
        <button
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
          className="fixed inset-0 top-12 z-40 bg-black/25 md:hidden"
        />
      )}
      <aside
        id="tour-sidebar"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a")) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        className={cn(
          "bg-sidebar absolute inset-y-0 top-12 left-0 z-50 w-64 shrink-0 flex-col overflow-y-auto border-r p-4 text-sm md:static md:flex md:w-60",
          open ? "flex" : "hidden",
        )}
      >
        <div className="mb-6 hidden items-center gap-2 px-2 py-1 md:flex">
          <Image
            unoptimized
            src="/logo/FIRE_SVG_Animated.svg"
            width="24"
            height="24"
            alt=""
          />
          <strong className="text-lg tracking-tight">Hedwigs</strong>
          <button
            aria-label="Toggle theme"
            onClick={theme}
            className="text-muted-foreground ml-auto"
          >
            <Sun className="hidden dark:block" size={18} />
            <Moon className="dark:hidden" size={18} />
          </button>
        </div>
        <a
          href="/dashboard"
          className="bg-background mb-4 flex items-center gap-3 rounded-xl border px-3 py-2.5 font-medium shadow-xs"
        >
          <Plus size={17} />
          New chat
        </a>
        <nav>
          {nav.map(([href, label, Icon], index) => (
            <React.Fragment key={href}>
              {index === 4 && <div className="my-3 border-t" />}
              <Link
                href={href}
                onClick={() => setOpen(false)}
                className={cn(
                  "hover:bg-foreground/5 flex items-center gap-3 rounded-lg px-3 py-2",
                  path === href && "bg-foreground/7 font-medium",
                )}
              >
                <Icon size={18} />
                {label}
                {href === "/activity" && !!count && (
                  <span className="bg-primary text-primary-foreground ml-auto rounded-full px-2 text-xs">
                    {count}
                  </span>
                )}
              </Link>
            </React.Fragment>
          ))}
        </nav>
        <h2 className="text-muted-foreground mt-7 mb-2 px-3 text-xs">
          Recent chats
        </h2>
        <div className="min-h-20 flex-1 overflow-auto">
          {history.isLoading
            ? "Loading…"
            : history.data?.map((conv) => (
                <ChatItem
                  key={conv.id}
                  conv={conv}
                  isActive={path.endsWith(conv.id)}
                />
              ))}
          {!history.data?.length && (
            <p className="text-muted-foreground px-3 text-xs">
              Start a conversation
            </p>
          )}
        </div>
        <footer className="mt-4 border-t pt-3">
          <div className="flex items-center gap-3 px-2">
            <Link
              href="/settings"
              className="flex flex-1 items-center gap-3 py-2"
            >
              <GearSix size={18} />
              Settings
            </Link>
            <Link href="/settings/billing" aria-label="Billing">
              <CreditCard size={18} />
            </Link>
            <button
              className="md:hidden"
              onClick={theme}
              aria-label="Toggle theme"
            >
              <Sun size={18} />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <div className="hidden md:block">
              <UserButton />
            </div>
            <OrganizationSwitcher
              afterSelectOrganizationUrl="/dashboard"
              afterSelectPersonalUrl="/dashboard"
            />
          </div>
        </footer>
      </aside>
    </>
  );
}
function ChatItem({
  conv,
  isActive,
}: {
  conv: { id: string; title: string };
  isActive: boolean;
}) {
  const [isRenaming, setIsRenaming] = React.useState(false);
  const [title, setTitle] = React.useState(conv.title);
  const utils = api.useUtils();
  const router = useRouter();

  const renameMutation = api.chat.renameConversation.useMutation({
    onSuccess: () => void utils.chat.getConversations.invalidate(),
  });

  const deleteMutation = api.chat.deleteConversation.useMutation({
    onSuccess: () => {
      void utils.chat.getConversations.invalidate();
      if (isActive) router.push("/dashboard");
    },
  });

  const handleRename = () => {
    if (title.trim() && title !== conv.title) {
      renameMutation.mutate({ conversationId: conv.id, title: title.trim() });
    }
    setIsRenaming(false);
  };

  return (
    <div
      className={cn(
        "group relative flex items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
        isActive
          ? "text-foreground bg-accent"
          : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
      )}
    >
      {isRenaming ? (
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={handleRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleRename();
            if (e.key === "Escape") {
              setTitle(conv.title);
              setIsRenaming(false);
            }
          }}
          className="bg-background border-border focus:ring-primary text-foreground min-w-0 flex-1 rounded border px-1.5 py-0.5 outline-none focus:ring-1"
        />
      ) : (
        <Link
          href={`/dashboard/c/${conv.id}`}
          prefetch={true}
          className="block min-w-0 flex-1 truncate pr-12"
        >
          {conv.title}
        </Link>
      )}

      {!isRenaming && (
        <div className="absolute right-2 flex items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button
            onClick={(e) => {
              e.preventDefault();
              setIsRenaming(true);
            }}
            className="text-muted-foreground hover:text-primary transition-colors"
            title="Rename"
          >
            <Pencil className="size-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.preventDefault();
              deleteMutation.mutate({ conversationId: conv.id });
            }}
            className="text-muted-foreground hover:text-destructive transition-colors"
            title="Delete"
            disabled={deleteMutation.isPending}
          >
            <Trash className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
