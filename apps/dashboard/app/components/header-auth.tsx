"use client";

import Link from "next/link";
import { SignInButton, SignUpButton, UserButton, useUser } from "@clerk/nextjs";
import { Button } from "~/components/ui/button";
import { HOSTED_COPY, HOSTED_PATHS, isClerkClientConfigured } from "@/lib/hosted-product";
import { useConsoleSetupPhase, useDashboardSession } from "./dashboard-session";

const clerkOn = isClerkClientConfigured();

export function HeaderAuth() {
  const { activeProject, adminJwt, clearSession } = useDashboardSession();
  const phase = useConsoleSetupPhase();

  const cta =
    phase === "no_jwt"
      ? { href: HOSTED_PATHS.onboarding, label: HOSTED_COPY.connectAccount }
      : phase === "jwt_only"
        ? { href: "/projects", label: "Choose project" }
        : { href: "/rooms", label: "Open rooms" };

  if (clerkOn) {
    return <ClerkHeaderAuth activeProject={activeProject} cta={cta} clearSession={clearSession} />;
  }

  return (
    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
      {activeProject ? (
        <div
          className="hidden max-w-[11rem] truncate rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground sm:block"
          title={activeProject.name}
        >
          <span className="font-medium text-foreground">{activeProject.name}</span>
        </div>
      ) : phase === "jwt_only" ? (
        <span className="hidden text-xs text-amber-800 dark:text-amber-300 sm:inline">No active project</span>
      ) : null}
      <button
        type="button"
        onClick={clearSession}
        className="chrome-focus hidden min-h-6 items-center text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline sm:inline-flex"
      >
        Clear session
      </button>
      <Button asChild size="sm" className="shrink-0 text-xs sm:text-sm">
        <Link href={cta.href}>{cta.label}</Link>
      </Button>
    </div>
  );
}

function ClerkHeaderAuth({
  activeProject,
  cta,
  clearSession,
}: {
  activeProject: { name: string } | null;
  cta: { href: string; label: string };
  clearSession: () => void;
}) {
  const { isSignedIn } = useUser();
  const { adminJwt } = useDashboardSession();

  return (
    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
      {activeProject ? (
        <div
          className="hidden max-w-[11rem] truncate rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground sm:block"
          title={activeProject.name}
        >
          <span className="font-medium text-foreground">{activeProject.name}</span>
        </div>
      ) : null}
      {isSignedIn ? (
        <>
          <Button asChild size="sm" className="shrink-0 text-xs sm:text-sm">
            <Link href={cta.href}>{cta.label}</Link>
          </Button>
          <UserButton
            afterSignOutUrl={HOSTED_PATHS.landing}
            appearance={{
              elements: {
                userButtonAvatarBox: "h-8 w-8",
                userButtonTrigger: "h-8 w-8 rounded-full",
              },
            }}
          />
          {adminJwt.trim().length >= 12 ? (
            <button
              type="button"
              onClick={clearSession}
              className="chrome-focus hidden min-h-6 items-center text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline sm:inline-flex"
              title="Clear operator JWTs in this tab (Clerk account stays signed in)"
            >
              Clear JWTs
            </button>
          ) : null}
        </>
      ) : (
        <>
          <SignInButton mode="modal">
            <Button size="sm" variant="outline" className="text-xs sm:text-sm">
              Sign in
            </Button>
          </SignInButton>
          <SignUpButton mode="modal">
            <Button size="sm" className="text-xs sm:text-sm">
              Sign up
            </Button>
          </SignUpButton>
        </>
      )}
    </div>
  );
}
