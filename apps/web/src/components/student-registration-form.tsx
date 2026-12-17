"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { registerStudentAction, type RegistrationState } from "@/app/sign-up/actions";
import { STUDENT_PROGRAM_OPTIONS } from "@/lib/student-programs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const FIELD =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

/**
 * Public student registration form. Department is derived from the selected
 * programme; no role field is posted, and the server action always creates a
 * STUDENT account. On success the form is replaced by a confirmation panel so
 * the password is never echoed back into the page.
 */
export function StudentRegistrationForm() {
  const [state, formAction, pending] = useActionState<RegistrationState, FormData>(registerStudentAction, null);
  const [program, setProgram] = useState("BSCS");
  const [registrationNo, setRegistrationNo] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const department = STUDENT_PROGRAM_OPTIONS.find((option) => option.value === program)?.department ?? "Computer Science";

  if (state?.ok) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="text-sm font-semibold">Your UniSphere student account is ready.</p>
            <p className="mt-1 text-[13px] leading-relaxed text-emerald-900/80">{state.message}</p>
          </div>
        </div>
        <dl className="grid gap-2 rounded-lg border border-border bg-muted/20 p-4 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-xs uppercase tracking-wider text-muted-foreground">Student ID</dt>
            <dd className="font-mono font-semibold">{state.studentId}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-xs uppercase tracking-wider text-muted-foreground">University email</dt>
            <dd className="truncate font-mono text-xs">{state.email}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-xs uppercase tracking-wider text-muted-foreground">Sign-in method</dt>
            <dd className="text-xs">Student ID + the password you just created</dd>
          </div>
        </dl>
        <Button asChild className="w-full">
          <Link href="/sign-in">
            Go to sign in <ArrowRight className="ml-1 h-4 w-4" />
          </Link>
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Keep your password private — UniSphere staff never ask for it.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5">
        <h2 className="text-lg font-semibold">Create your student account</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Register with your Salim Habib University email and Student ID. Staff accounts remain provisioned by the
          coordination office.
        </p>
      </div>

      {state && !state.ok ? (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-[#f5c2c7] bg-[#f8d7da] px-3 py-2 text-[13px] text-[#721c24]"
        >
          {state.message}
        </div>
      ) : null}

      <form action={formAction} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="reg-name">Full name</Label>
          <Input id="reg-name" name="name" required autoComplete="name" placeholder="Ayesha Khan" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="reg-id">University Student ID</Label>
            <Input
              id="reg-id"
              name="registrationNo"
              required
              autoComplete="username"
              placeholder="S26CSC001"
              pattern="S[0-9]{2}[A-Za-z]{2,4}[0-9]{3}"
              value={registrationNo}
              onChange={(event) => setRegistrationNo(event.target.value.toUpperCase())}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reg-email">University email</Label>
            <Input
              id="reg-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="ayesha.khan@shu.edu.pk"
              pattern="[^@\s]+@shu\.edu\.pk"
              title="Use your Salim Habib University email address ending in @shu.edu.pk"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="reg-program">Programme</Label>
            <select
              id="reg-program"
              name="program"
              value={program}
              onChange={(event) => setProgram(event.target.value)}
              className={FIELD}
            >
              {STUDENT_PROGRAM_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value} — {option.department}
                </option>
              ))}
            </select>
            <input type="hidden" name="department" value={department} />
          </div>
          <div className="space-y-1.5">
            <Label>Department</Label>
            <div className="flex h-9 items-center rounded-lg border border-border bg-muted/40 px-2.5 text-sm text-muted-foreground">
              {department}
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="reg-batch">Batch</Label>
            <Input
              id="reg-batch"
              name="batch"
              required
              inputMode="numeric"
              pattern="(19|20)[0-9]{2}"
              defaultValue={String(new Date().getFullYear())}
              placeholder="2026"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="reg-semester">Semester</Label>
              <select id="reg-semester" name="semester" defaultValue="1" className={FIELD}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reg-section">Section</Label>
              <select id="reg-section" name="section" defaultValue="A" className={FIELD}>
                {["A", "B", "C"].map((section) => (
                  <option key={section} value={section}>
                    {section}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="reg-phone">
              Phone <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input id="reg-phone" name="phone" inputMode="tel" autoComplete="tel" placeholder="+92 300 1234567" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reg-personal-email">
              Personal email <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input id="reg-personal-email" name="personalEmail" type="email" autoComplete="email" placeholder="name@gmail.com" />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reg-password">Password</Label>
          <div className="relative">
            <Input
              id="reg-password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="new-password"
              minLength={15}
              className="pr-11"
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((value) => !value)}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            At least 15 characters, including uppercase, lowercase and a number. Do not reuse another password.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reg-confirm">Confirm password</Label>
          <Input id="reg-confirm" name="confirmPassword" type={showPassword ? "text" : "password"} required autoComplete="new-password" minLength={15} />
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>
            Registration creates a student account only. Your Student ID and university email must be unique. University
            staff accounts, roles and course enrolment are managed by the administration and course coordinator.
          </p>
        </div>

        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Create student account
        </Button>
      </form>

      <p className="mt-5 text-center text-[13px] text-muted-foreground">
        Already registered?{" "}
        <Link href="/sign-in" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
