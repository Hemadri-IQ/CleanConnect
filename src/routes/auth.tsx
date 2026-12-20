import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Brand } from "@/components/app/brand";
import { GoogleButton } from "@/components/app/google-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — Clean Connect" },
      { name: "description", content: "Sign in or create your Clean Connect account to report and track campus cleanliness issues." },
      { property: "og:title", content: "Sign in — Clean Connect" },
      { property: "og:description", content: "Sign in or create your Clean Connect account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "forgot";

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("signin");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | "confirm" | "reset">(null);
  const [fullName, setFullName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) void navigate({ to: "/dashboard", replace: true });
    });
  }, [navigate]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        await navigate({ to: "/dashboard", replace: true });
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: fullName.trim(), student_id: studentId.trim() },
          },
        });
        if (error) throw error;
        if (data.session) await navigate({ to: "/dashboard", replace: true });
        else setSent("confirm");
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setSent("reset");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) {
      setBusy(false);
      toast.error(error.message || "Google sign-in did not complete. Please try again.");
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-ink p-12 text-ink-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -bottom-32 -left-24 size-96 rounded-full bg-primary/40 blur-3xl" aria-hidden="true" />
        <Link to="/" className="relative">
          <Brand />
        </Link>
        <div className="relative">
          <p className="font-display text-4xl font-bold leading-tight">
            Every issue traceable.
            <br />
            Every authority accountable.
            <br />
            <span className="text-sidebar-primary">Every student a contributor.</span>
          </p>
          <p className="mt-6 max-w-sm text-sm text-ink-foreground/70">
            The campus cleanliness platform of Bapuji Institute of Engineering and Technology, Davanagere.
          </p>
        </div>
      </aside>

      <main className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <Link to="/" className="mb-8 inline-block lg:hidden">
            <Brand />
          </Link>

          {sent ? (
            <div className="rise text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary-soft text-primary">
                <MailCheck className="size-6" />
              </span>
              <h1 className="mt-5 text-2xl font-bold">Check your email</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {sent === "confirm"
                  ? `We sent a confirmation link to ${email}. Open it to finish creating your account.`
                  : `If an account exists for ${email}, a link to choose a new password is on its way.`}
              </p>
              <Button
                variant="outline"
                className="mt-6"
                onClick={() => {
                  setSent(null);
                  setMode("signin");
                }}
              >
                Back to sign in
              </Button>
            </div>
          ) : (
            <>
              <h1 className="text-3xl font-bold">
                {mode === "signin" ? "Welcome back" : mode === "signup" ? "Create your account" : "Reset your password"}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {mode === "signin"
                  ? "Sign in to report and track campus issues."
                  : mode === "signup"
                    ? "New accounts start as students. Staff are promoted by an administrator."
                    : "Enter your email and we will send you a reset link."}
              </p>

              {mode !== "forgot" ? (
                <div className="mt-6 grid grid-cols-2 rounded-lg bg-muted p-1 text-sm font-medium" role="tablist">
                  {(["signin", "signup"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="tab"
                      aria-selected={mode === m}
                      onClick={() => setMode(m)}
                      className={cn("rounded-md py-2 transition-colors", mode === m ? "bg-card shadow-xs" : "text-muted-foreground")}
                    >
                      {m === "signin" ? "Sign in" : "Create account"}
                    </button>
                  ))}
                </div>
              ) : null}

              <form onSubmit={onSubmit} className="mt-6 space-y-4">
                {mode === "signup" ? (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="full-name">Full name</Label>
                      <Input id="full-name" required maxLength={120} autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="student-id">USN / student ID (optional)</Label>
                      <Input id="student-id" maxLength={40} value={studentId} onChange={(e) => setStudentId(e.target.value)} />
                    </div>
                  </>
                ) : null}
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                {mode !== "forgot" ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password">Password</Label>
                      {mode === "signin" ? (
                        <button type="button" onClick={() => setMode("forgot")} className="text-xs font-semibold text-primary hover:underline">
                          Forgot password?
                        </button>
                      ) : null}
                    </div>
                    <Input
                      id="password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    {mode === "signup" ? <p className="text-xs text-muted-foreground">At least 8 characters.</p> : null}
                  </div>
                ) : null}
                <Button type="submit" className="h-11 w-full" disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
                </Button>
              </form>

              {mode === "forgot" ? (
                <button type="button" onClick={() => setMode("signin")} className="mt-4 text-sm font-semibold text-primary hover:underline">
                  Back to sign in
                </button>
              ) : (
                <>
                  <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="h-px flex-1 bg-border" />
                    or
                    <span className="h-px flex-1 bg-border" />
                  </div>
                  <GoogleButton onClick={google} disabled={busy} />
                </>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
