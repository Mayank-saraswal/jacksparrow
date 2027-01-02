"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { OrganizationSwitcher, SignInButton, UserButton } from "@clerk/nextjs";
import { getDemoLoginUrl } from "@/app/actions/demo-login";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function DemoLoginPopover({ children }: { children: React.ReactNode }) {
  const [loadingUser, setLoadingUser] = useState<string | null>(null);

  if (
    process.env.NODE_ENV !== "development" ||
    process.env.NEXT_PUBLIC_DEMO !== "1"
  )
    return (
      <SignInButton mode="modal" forceRedirectUrl="/dashboard">
        {children}
      </SignInButton>
    );
  const handleDemoLogin = async (email: string) => {
    try {
      setLoadingUser(email);
      const url = await getDemoLoginUrl(email);
      window.location.href = url;
    } catch (err) {
      console.error("Demo login failed");
      alert(
        "Failed to generate demo login link. " +
          (err instanceof Error ? err.message : ""),
      );
      setLoadingUser(null);
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-64 flex-col gap-1 p-2 shadow-xl"
      >
        <p className="text-muted-foreground mb-1 px-2 text-[10px] font-semibold tracking-wider uppercase">
          Default
        </p>
        <SignInButton
          mode="modal"
          forceRedirectUrl="/dashboard"
          signUpForceRedirectUrl="/dashboard"
        >
          <button className="hover:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm font-medium transition-colors">
            <span className="bg-primary/10 flex size-6 items-center justify-center rounded-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo/hedwigs.svg" alt="Hedwigs" className="size-4" />
            </span>
            Standard Sign In
          </button>
        </SignInButton>

        <div className="border-border mx-1 my-1 border-t" />

        <p className="text-muted-foreground mt-1 mb-1 px-2 text-[10px] font-semibold tracking-wider uppercase">
          Hackathon Demo
        </p>
        <button
          onClick={() => handleDemoLogin("piyush@chaicode.com")}
          disabled={loadingUser !== null}
          className="hover:bg-muted flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm font-medium transition-colors disabled:opacity-50"
        >
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/piyush-garg.webp"
              alt="Piyush Sir"
              className="size-6 rounded-full object-cover"
            />{" "}
            Login as Piyush Sir
          </div>
          {loadingUser === "piyush@chaicode.com" && (
            <span className="text-muted-foreground animate-pulse text-xs">
              Loading...
            </span>
          )}
        </button>
        <button
          onClick={() => handleDemoLogin("hitesh@chaicode.com")}
          disabled={loadingUser !== null}
          className="hover:bg-muted flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm font-medium transition-colors disabled:opacity-50"
        >
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/hiteshsir.jpg"
              alt="Hitesh Sir"
              className="size-6 rounded-full object-cover"
            />{" "}
            Login as Hitesh Sir
          </div>
          {loadingUser === "hitesh@chaicode.com" && (
            <span className="text-muted-foreground animate-pulse text-xs">
              Loading...
            </span>
          )}
        </button>
        <button
          onClick={() => handleDemoLogin("manu@aceternity.com")}
          disabled={loadingUser !== null}
          className="hover:bg-muted flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm font-medium transition-colors disabled:opacity-50"
        >
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/mannupaji.jpg"
              alt="Manu Paji"
              className="size-6 rounded-full object-cover"
            />{" "}
            Login as Manu Paji
          </div>
          {loadingUser === "manu@aceternity.com" && (
            <span className="text-muted-foreground animate-pulse text-xs">
              Loading...
            </span>
          )}
        </button>
        <button
          onClick={() => handleDemoLogin("dev@corsair.com")}
          disabled={loadingUser !== null}
          className="hover:bg-muted flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm font-medium transition-colors disabled:opacity-50"
        >
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/devjain.jpg"
              alt="Dev Jain"
              className="size-6 rounded-full object-cover"
            />{" "}
            Login as Dev Jain
          </div>
          {loadingUser === "dev@corsair.com" && (
            <span className="text-muted-foreground animate-pulse text-xs">
              Loading...
            </span>
          )}
        </button>
      </PopoverContent>
    </Popover>
  );
}

export function LandingHeader({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="border-border bg-background/80 sticky top-0 z-40 flex h-12 items-center justify-between border-b px-4 backdrop-blur">
      <div className="flex items-center gap-6">
        <Link
          href="/"
          className="flex items-center gap-1.5 text-sm font-semibold tracking-tight"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo/FIRE_SVG_Animated.svg" alt="" className="size-5" />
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
          {signedIn ? (
            <>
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
            </>
          ) : (
            <DemoLoginPopover>
              <Button size="sm">Sign in</Button>
            </DemoLoginPopover>
          )}
        </nav>
      </div>
    </header>
  );
}

export function SiteHeader({ userId }: { userId: string | null }) {
  const pathname = usePathname();

  if (pathname === "/") return null;
  return (
    <header className="border-border bg-background/80 sticky top-0 z-40 flex h-12 items-center justify-between border-b px-4 backdrop-blur">
      <Link
        href="/"
        className="flex items-center gap-1.5 text-sm font-semibold tracking-tight"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo/hedwigs.svg" alt="" className="size-5" />
        Hedwigs
      </Link>
      <nav className="flex items-center gap-3">
        {userId ? (
          <>
            <Link
              href="/dashboard"
              prefetch={true}
              className="text-muted-foreground text-sm font-medium transition-colors hover:text-[#262626]"
            >
              Dashboard
            </Link>
            <OrganizationSwitcher
              hidePersonal={true}
              afterCreateOrganizationUrl="/settings/organization"
              afterSelectOrganizationUrl="/dashboard"
            />
            <UserButton />
          </>
        ) : (
          <DemoLoginPopover>
            <Button variant="ghost" size="sm">
              Sign in
            </Button>
          </DemoLoginPopover>
        )}
      </nav>
    </header>
  );
}
