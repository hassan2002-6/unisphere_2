import type { Metadata } from "next";
import Link from "next/link";
import { ShuLogo } from "@/components/shu-logo";
import { StudentRegistrationForm } from "@/components/student-registration-form";

export const metadata: Metadata = {
  title: { absolute: "Create student account · UniSphere — Salim Habib University" },
  description: "Register a new UniSphere student account with your university email and Student ID.",
};

/**
 * Public self-registration for students. Staff accounts remain provisioned by
 * the coordination office. The page is reachable from the sign-in screen.
 */
export default function SignUpPage() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)]">
      <div className="flex flex-col items-center justify-center bg-[#f6f6f6] px-4 py-8 sm:py-12 dark:bg-background">
        <main className="w-full max-w-[480px]">
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div aria-hidden className="h-1 w-full bg-primary" />
            <div className="p-6 sm:p-8">
              <div className="flex flex-col items-center text-center">
                <ShuLogo />
                <h1 className="mt-4 text-xl font-semibold tracking-tight text-foreground">Salim Habib University</h1>
                <p className="mt-1 text-[13px] text-muted-foreground">UniSphere — Student Registration</p>
              </div>

              <div aria-hidden className="my-6 h-px w-full bg-border" />

              <StudentRegistrationForm />
            </div>
          </div>

          <p className="mt-5 text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link href="/sign-in" className="font-medium text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </main>
      </div>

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
          <span className="text-sm opacity-80">
            One secure account for your timetable, courses, results, requests and campus services.
          </span>
        </div>
      </aside>
    </div>
  );
}
