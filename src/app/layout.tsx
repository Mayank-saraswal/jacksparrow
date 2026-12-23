import { connection } from "next/server";
import { type Metadata } from "next";

import { ClerkProvider, Show } from "@clerk/nextjs";
import "@/styles/globals.css";

import { TRPCReactProvider } from "@/trpc/react";

import { AgentDock } from "@/app/_components/agent-dock";
import { CommandMenu } from "@/app/_components/command-menu";
import { CommandContextProvider } from "@/app/_components/command-context";
import { ShortcutProvider } from "@/app/_components/shortcut-provider";
import { ToastProvider } from "@/app/_components/toast";

import { Agentation } from "agentation";
import { SiteHeader } from "@/app/_components/site-header";
import { dark } from "@clerk/themes";

export const metadata: Metadata = {
  title: "Hedwigs",
  description:
    "Your personal assistant for conversations, reminders and connected apps.",
  icons: [{ rel: "icon", url: "/logo/hedwigs.svg", type: "image/svg+xml" }],
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  if (process.env.HEDWIGS_PUBLIC_ONLY === "1") {
    // Protected pages depend on the signed-in provider tree. During maintenance
    // only the routes admitted by middleware may render without those providers.
    await connection();
    return (
      <html lang="en" className="font-sans">
        <body>{children}</body>
      </html>
    );
  }
  return (
    <ClerkProvider appearance={{ theme: [dark] }}>
      <html lang="en" className="font-sans" suppressHydrationWarning>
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
                <SiteHeader userId={null} />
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
