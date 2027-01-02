"use client";
import Image from "next/image";
import * as React from "react";
import { Drawer } from "@base-ui/react/drawer";
import "./navigation.css";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { UserButton, OrganizationSwitcher, useAuth } from "@clerk/nextjs";
import {
  CalendarBlank,
  ChatCircleText,
  NotePencil,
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
  ["/calendar", "Calendar", CalendarBlank],
  ["/team", "Team", UsersThree],
  ["/scheduled", "Scheduled", PaperPlaneTilt],
] as const;

const mobileNav = [
  ["/dashboard", "Chat", ChatCircleText],
  ["/activity", "Activity", ClockCounterClockwise],
  ["/automations", "Routines", Bell],
  ["/integrations", "Connectors", PlugsConnected],
  ["/settings", "Settings", GearSix],
] as const;

// Browsers can pan the visual viewport while leaving 100dvh unchanged.
// Apply the same visible bounds to the shell and its portalled dialogs.
function useKeyboardBounds(
  ref: React.RefObject<HTMLDivElement | null>,
  compact: boolean,
) {
  React.useEffect(() => {
    const shell = ref.current;
    const viewport = window.visualViewport;
    if (!compact || !shell || !viewport) return;
    const style = document.documentElement.style;
    const clear = () => {
      shell.removeAttribute("data-keyboard");
      style.removeProperty("--app-height");
      style.removeProperty("--app-top");
    };
    const update = () => {
      if (
        viewport.scale !== 1 ||
        window.innerHeight - viewport.height < 100 ||
        (!shell.hasAttribute("data-keyboard") &&
          !document.activeElement?.matches(
            "input, textarea, [contenteditable=true]",
          ))
      ) {
        clear();
        return;
      }
      // Don't move a tapped button on blur before its click is dispatched.
      // Wait for the viewport to grow again before restoring navigation.
      shell.toggleAttribute("data-keyboard", true);
      style.setProperty("--app-height", `${viewport.height}px`);
      style.setProperty("--app-top", `${viewport.offsetTop}px`);
      // The reply sheet scrolls within a fixed viewport. A field focused
      // before the keyboard opens may otherwise remain below its new edge.
      const field = document.activeElement;
      if (field?.closest('[data-slot="sheet-content"][data-side="bottom"]')) {
        field.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    };
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      clear();
    };
  }, [ref, compact]);
}

export function AppSidebar({ children }: { children: React.ReactNode }) {
  const path = usePathname() ?? "",
    { userId } = useAuth(),
    utils = api.useUtils();
  const [open, setOpen] = React.useState(false);
  const [compact, setCompact] = React.useState(false);
  const shell = React.useRef<HTMLDivElement>(null);
  useKeyboardBounds(shell, compact);
  React.useEffect(() => {
    const query = window.matchMedia("(width < 48rem)");
    function sync() {
      setCompact(query.matches);
      if (!query.matches) setOpen(false);
    }
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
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
  const links = (
    <>
      <div className="mb-5 hidden items-center gap-2 px-2 md:flex">
        <Image
          unoptimized
          src="/logo/hedwigs.svg"
          width="30"
          height="26"
          alt=""
        />
        <strong className="text-xl tracking-tight">Hedwigs</strong>
        <button
          aria-label="Toggle theme"
          onClick={theme}
          className="text-muted-foreground hover:bg-foreground/5 ml-auto grid size-10 place-items-center rounded-lg"
        >
          <Sun className="hidden dark:block" size={18} />
          <Moon className="dark:hidden" size={18} />
        </button>
      </div>
      <a
        href="/dashboard"
        className="bg-background hover:border-foreground/30 mb-4 flex min-h-11 items-center gap-3 rounded-xl border px-3 font-medium shadow-xs"
      >
        <Plus size={17} />
        New chat
      </a>
      <nav aria-label="Workspace">
        {nav.map(([href, label, Icon], index) => (
          <React.Fragment key={href}>
            {index === 4 && <div className="my-3 border-t" />}
            <Link
              href={href}
              aria-current={path === href ? "page" : undefined}
              onClick={() => setOpen(false)}
              className={cn(
                "hover:bg-foreground/5 flex min-h-11 items-center gap-3 rounded-lg px-3 md:min-h-10",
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
      <h2 className="text-muted-foreground mt-4 mb-2 px-3 text-[13px] font-medium md:mt-6">
        Recent chats
      </h2>
      <div className="min-h-12 md:flex-1 md:overflow-auto">
        {history.isLoading
          ? "Loading…"
          : history.data?.map((conv) => (
              <ChatItem
                key={conv.id}
                conv={conv}
                isActive={path === `/dashboard/c/${conv.id}`}
              />
            ))}
        {history.isError && (
          <button
            type="button"
            className="px-3 py-2 text-left text-sm"
            onClick={() => void history.refetch()}
          >
            Couldn’t load chats. Retry
          </button>
        )}
        {!history.isLoading && !history.isError && !history.data?.length && (
          <p className="text-muted-foreground px-3 text-xs">
            Start a conversation
          </p>
        )}
      </div>
      <footer className="mt-auto border-t pt-1 md:mt-4 md:pt-3">
        <div className="flex items-center gap-3 px-2">
          <Link
            href="/settings"
            className="flex min-h-11 flex-1 items-center gap-3"
          >
            <GearSix size={18} />
            Settings
          </Link>
          <Link
            href="/settings/billing"
            className="grid size-11 place-items-center"
            aria-label="Billing"
          >
            <CreditCard size={18} />
          </Link>
          <button
            className="grid size-11 place-items-center md:hidden"
            onClick={theme}
            aria-label="Toggle theme"
          >
            <Sun className="hidden dark:block" size={18} />
            <Moon className="dark:hidden" size={18} />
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
    </>
  );
  return (
    <div
      ref={shell}
      className="app-shell flex h-dvh flex-col overflow-hidden md:flex-row"
    >
      {!compact && (
        <aside
          id="tour-sidebar"
          className="app-navigation bg-sidebar hidden w-60 shrink-0 flex-col overflow-y-auto border-r p-4 text-sm md:flex"
        >
          {links}
        </aside>
      )}
      <Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="left">
        <header className="app-mobile-header app-navigation grid shrink-0 grid-cols-[1fr_auto_1fr] items-center md:hidden">
          <div className="flex items-center">
            <Drawer.Trigger
              aria-label="Menu"
              className="grid size-11 place-items-center rounded-full"
            >
              <List size={23} />
            </Drawer.Trigger>
            <div className="grid size-11 place-items-center">
              <UserButton />
            </div>
          </div>
          <Link
            href="/dashboard"
            aria-label="Hedwigs"
            className="flex min-h-11 items-center gap-1.5 rounded-lg font-bold tracking-tight"
          >
            <Image
              unoptimized
              src="/logo/hedwigs.svg"
              width={25}
              height={22}
              alt=""
            />
            <span className="app-wordmark">Hedwigs</span>
          </Link>
          <a
            href="/dashboard"
            aria-label="New chat"
            className="app-mobile-new-chat grid size-11 place-items-center justify-self-end rounded-full"
          >
            <NotePencil size={23} />
          </a>
        </header>
        <Drawer.Portal>
          <Drawer.Backdrop className="app-nav-shade" />
          <Drawer.Viewport className="app-nav-viewport fixed inset-0 z-50 flex">
            <Drawer.Popup
              className="app-navigation app-nav-panel bg-sidebar flex flex-col overflow-y-auto p-4 text-sm"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("a")) setOpen(false);
              }}
            >
              <div className="mb-4 flex items-center justify-between pl-2">
                <Drawer.Title className="flex items-center gap-2 text-xl font-bold tracking-tight">
                  <Image
                    unoptimized
                    src="/logo/hedwigs.svg"
                    width={28}
                    height={24}
                    alt=""
                  />
                  Hedwigs
                </Drawer.Title>
                <Drawer.Close
                  aria-label="Close navigation"
                  className="grid size-11 place-items-center"
                >
                  <X size={21} />
                </Drawer.Close>
              </div>
              {links}
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
      <div
        className={cn(
          "app-content flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto",
          !path.startsWith("/dashboard") && "app-section",
        )}
      >
        {children}
      </div>
      <nav
        aria-label="Primary"
        className="app-mobile-nav app-navigation grid shrink-0 grid-cols-5 md:hidden"
      >
        {mobileNav.map(([href, label, Icon]) => {
          const current = path === href || path.startsWith(href + "/");
          return (
            <Link
              key={href}
              href={href}
              prefetch={false}
              aria-current={current ? "page" : undefined}
            >
              <span className="relative">
                <Icon
                  aria-hidden
                  size={23}
                  weight={current ? "fill" : "regular"}
                />
                {href === "/activity" && !!count && (
                  <span className="app-unread">
                    <span aria-hidden>{count > 99 ? "99+" : count}</span>
                    <span className="sr-only">{count} unread updates</span>
                  </span>
                )}
              </span>
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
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
        "group relative flex min-h-11 items-center justify-between rounded-lg px-3 text-[13px] md:min-h-9",
        isActive
          ? "text-foreground bg-accent"
          : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
      )}
    >
      {isRenaming ? (
        <input
          aria-label="Chat title"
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
          aria-current={isActive ? "page" : undefined}
          className="block min-w-0 flex-1 truncate py-2 group-focus-within:pr-15 group-hover:pr-15 max-md:py-3 max-md:pr-22 pointer-coarse:pr-22"
        >
          {conv.title}
        </Link>
      )}

      {!isRenaming && (
        <div className="pointer-events-none absolute right-1 flex items-center opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 max-md:pointer-events-auto max-md:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
          <button
            onClick={(e) => {
              e.preventDefault();
              setIsRenaming(true);
            }}
            aria-label={`Rename ${conv.title}`}
            className="text-muted-foreground hover:text-primary grid size-8 place-items-center max-md:size-11 pointer-coarse:size-11"
            title="Rename"
          >
            <Pencil className="size-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.preventDefault();
              deleteMutation.mutate({ conversationId: conv.id });
            }}
            aria-label={`Delete ${conv.title}`}
            className="text-muted-foreground hover:text-destructive grid size-8 place-items-center max-md:size-11 pointer-coarse:size-11"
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
