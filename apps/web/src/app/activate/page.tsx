import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActivateForm } from "@/components/activate-form";
import { ShuLogo } from "@/components/shu-logo";

/**
 * Account activation — the university-branded page a new account holder opens
 * to create their own password. Deliberately on our own domain (the Clerk
 * invitation e-mail links to Clerk's hosted portal, which is not UniSphere).
 *
 * Public route (see src/proxy.ts): the page is reached signed-out with a
 * single-use `__clerk_ticket`; the form exchanges it and then asks for the
 * password.
 */

export const metadata: Metadata = {
  title: { absolute: "Activate your account · UniSphere — Salim Habib University" },
  description: "Create your UniSphere password and activate your Salim Habib University account.",
};

export default function ActivatePage() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)]">
      <div className="flex flex-col items-center justify-center bg-[#f6f6f6] px-4 py-8 sm:py-12 dark:bg-background">
        <main className="w-full max-w-[440px]">
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div aria-hidden className="h-1 w-full bg-primary" />
            <div className="p-6 sm:p-8">
              <div className="flex flex-col items-center text-center">
                <ShuLogo />
                <h1 className="mt-4 text-xl font-semibold tracking-tight text-foreground">Salim Habib University</h1>
                <p className="mt-1 text-[13px] text-muted-foreground">UniSphere — account activation</p>
              </div>

              <div aria-hidden className="my-6 h-px w-full bg-border" />

              <Suspense fallback={<div className="h-48" />}>
                <ActivateForm />
              </Suspense>
            </div>
          </div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            <Link href="/sign-in" className="hover:underline">
              Back to sign in
            </Link>
          </p>
        </main>
      </div>

      <aside
        aria-hidden
        className="relative hidden bg-primary lg:block"
        style={{
          backgroundImage:
            "linear-gradient(200deg, rgba(200,16,46,0.42), rgba(24,10,14,0.62)), url(/branding/shu-campus.jpg)",
          backgroundSize: "cover, cover",
          backgroundPosition: "center, center",
        }}
      >
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-8 text-white">
          <span className="text-[13px] font-medium tracking-wide uppercase opacity-90">Salim Habib University</span>
          <span className="text-sm opacity-80">Activate once — then sign in with your own password, any time.</span>
        </div>
      </aside>
    </div>
  );
}
