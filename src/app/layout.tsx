import { type Metadata } from "next";
import { GeistSans as geist } from "geist/font/sans";
import {
  ClerkProvider,
  Show,
  UserButton,
  OrganizationSwitcher,
} from "@clerk/nextjs";
import Link from "next/link";
import "@/styles/globals.css";

import { TRPCReactProvider } from "@/trpc/react";
import { Button } from "@/components/ui/button";
import { AgentDock } from "@/app/_components/agent-dock";
import { CommandMenu } from "@/app/_components/command-menu";
import { CommandContextProvider } from "@/app/_components/command-context";
import { ShortcutProvider } from "@/app/_components/shortcut-provider";
import { ToastProvider } from "@/app/_components/toast";
import { cn } from "@/lib/utils";
import { Agentation } from "agentation";
import { DemoLoginPopover } from "@/app/_components/site-header";
import { dark } from "@clerk/themes";

export const metadata: Metadata = {
  title: "Hedwigs",
  description:
    "Your personal assistant for conversations, reminders and connected apps.",
  icons: [
    { rel: "icon", url: "/logo/FIRE_SVG_Animated.svg", type: "image/svg+xml" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <ClerkProvider
      publishableKey={
        process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim().padEnd(34, "=") ??
        undefined
      }
      appearance={{ theme: [dark] }}
    >
      <html
        lang="en"
        className={cn(geist.variable, "font-sans")}
        suppressHydrationWarning
      >
        <body>
          <script
            dangerouslySetInnerHTML={{
              __html:
                "try { document.documentElement.classList.toggle('dark', (localStorage.getItem('appearance') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark':'light')) === 'dark') } catch {}",
            }}
          />
          <TRPCReactProvider>
            <ToastProvider>
              <Show when="signed-out">
                <header className="border-border bg-background/80 sticky top-0 z-40 flex h-12 items-center justify-between border-b px-4 backdrop-blur">
                  <div className="flex items-center gap-6">
                    <Link
                      href="/"
                      className="flex items-center gap-1.5 text-sm font-semibold tracking-tight"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/logo/FIRE_SVG_Animated.svg"
                        alt=""
                        className="size-5"
                      />
                      Hedwigs
                    </Link>
                  </div>
                  <div className="flex items-center gap-6">
                    <nav className="text-muted-foreground hidden items-center gap-4 text-xs font-medium md:flex">
                      <Link
                        href="/#features"
                        className="hover:text-foreground transition-colors"
                      >
                        Features
                      </Link>
                      <Link
                        href="/#pricing"
                        className="hover:text-foreground transition-colors"
                      >
                        Pricing
                      </Link>
                      <Link
                        href="/integrations"
                        className="hover:text-foreground transition-colors"
                      >
                        Integrations
                      </Link>
                    </nav>
                    <nav className="flex items-center gap-3">
                      <Show when="signed-in">
                        <Link
                          href="/dashboard"
                          className="text-muted-foreground hover:text-foreground text-sm font-medium transition-colors"
                        >
                          Dashboard
                        </Link>
                        <OrganizationSwitcher
                          hidePersonal={true}
                          afterCreateOrganizationUrl="/dashboard"
                          afterSelectOrganizationUrl="/dashboard"
                        />
                        <UserButton />
                      </Show>
                      <Show when="signed-out">
                        <DemoLoginPopover>
                          <Button size="sm">Sign in</Button>
                        </DemoLoginPopover>
                      </Show>
                    </nav>
                  </div>
                </header>
              </Show>
              <Show when="signed-in">
                <ShortcutProvider>
                  <CommandContextProvider>
                    {children}
                    <AgentDock />
                    <CommandMenu />
                  </CommandContextProvider>
                </ShortcutProvider>
              </Show>
              <Show when="signed-out">{children}</Show>
              {process.env.NODE_ENV === "development" && <Agentation />}
            </ToastProvider>
          </TRPCReactProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
