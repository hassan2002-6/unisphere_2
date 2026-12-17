import { Suspense } from "react";
import type { Metadata } from "next";
import { SignInForm } from "@/components/sign-in-form";
import { ShuLogo } from "@/components/shu-logo";

/**
 * The single sign-in page for every role — students, faculty, coordinators,
 * the FYP Head and admins all authenticate here and land on their own
 * dashboard.
 *
 * Lightweight SHU-branded layout: red/white/neutral, the university name and
 * the portal descriptor, and a university-logo slot (authorized asset at
 * `public/branding/shu-logo.png`, otherwise a clearly replaceable placeholder).
 * Accepts a Student / University ID (S22CSC003, FAC001, …), a password with
 * show/hide, Forgot-password and admin-issued single-use recovery tickets
 * (?ticket=…).
 */

export const metadata: Metadata = {
  title: { absolute: "Sign in · UniSphere — Salim Habib University" },
  description: "Sign in to UniSphere — the Salim Habib University student support and management portal.",
};

export default function SignInPage() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)]">
      {/* Form column */}
      <div className="flex flex-col items-center justify-center bg-[#f6f6f6] px-4 py-8 sm:py-12 dark:bg-background">
        <main className="w-full max-w-[420px]">
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div aria-hidden className="h-1 w-full bg-primary" />
            <div className="p-6 sm:p-8">
              <div className="flex flex-col items-center text-center">
                <ShuLogo />
                <h1 className="mt-4 text-xl font-semibold tracking-tight text-foreground">Salim Habib University</h1>
                <p className="mt-1 text-[13px] text-muted-foreground">UniSphere — Student Support &amp; Management Portal</p>
              </div>

              <div aria-hidden className="my-6 h-px w-full bg-border" />

              <Suspense fallback={<div className="h-72" />}>
                <SignInForm />
              </Suspense>
            </div>
          </div>

          <p className="mt-5 text-center text-xs text-muted-foreground">
            Accounts for staff are issued by the university&apos;s coordination office.{" "}
            <a href="/sign-up" className="font-medium text-primary hover:underline">
              New student? Create an account
            </a>
          </p>
        </main>
      </div>

      {/*
        Campus-photo panel (spec §4). The photograph is the university's own
        published image, served locally from public/branding — if the file is
        ever missing the crimson gradient beneath it is the fallback, so the
        panel never breaks or shows a broken-image icon. Decorative only
        (aria-hidden); no caption claims it is an official campaign image.
      */}
      <aside
        aria-hidden
        className="relative hidden bg-primary lg:block"
        style={{
          backgroundImage: "linear-gradient(200deg, rgba(200,16,46,0.42), rgba(24,10,14,0.62)), url(/branding/cs-faculty.jpg)",
          backgroundSize: "cover, cover",
          backgroundPosition: "center, center",
        }}
      >
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-8 text-white">
          <span className="text-[13px] font-medium tracking-wide uppercase opacity-90">Salim Habib University</span>
          <span className="text-sm opacity-80">University of the future — student support, academics and campus services in one portal.</span>
        </div>
      </aside>
    </div>
  );
}
