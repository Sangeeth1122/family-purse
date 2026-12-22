"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  IconAlertCircle,
  IconArrowLeft,
  IconCircleCheck,
  IconLock,
} from "@tabler/icons-react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

function Rule({ met, children }: { met: boolean; children: React.ReactNode }) {
  return (
    <div className={`rule ${met ? "met" : "unmet"}`}>
      {met ? <IconCircleCheck size={14} /> : <IconAlertCircle size={14} />}
      {children}
    </div>
  );
}

function ResetPasswordForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [email, setEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = createClient();
    const code = params.get("code");
    const load = async () => {
      if (code) {
        await supabase.auth.exchangeCodeForSession(code).catch(() => {});
      }
      const {
        data: { user },
      } = await supabase.auth.getUser();
      setEmail(user?.email ?? null);
    };
    void load();
  }, [params]);

  const longEnough = password.length >= 8;
  const matches = password.length > 0 && password === confirm;
  const ready = longEnough && matches;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setError(null);
    setBusy(true);
    const { error: err } = await createClient().auth.updateUser({ password });
    if (err) {
      setBusy(false);
      setError(err.message);
      return;
    }
    router.push("/app/dashboard");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="icon-circle">
        <IconLock size={26} stroke={1.8} />
      </div>
      <div className="invite-headline">Choose a new password</div>
      <div className="invite-subtext">
        {email ? (
          <>
            You&apos;re signed in as <b>{email}</b> from the reset link. Pick a password
            and you&apos;ll go straight to your dashboard.
          </>
        ) : (
          <>
            Pick a new password and you&apos;ll go straight to your dashboard.
          </>
        )}
      </div>

      <label className="field">
        <span className="field-label">New password</span>
        <input
          className="input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••••"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>

      <label className="field">
        <span className="field-label">Confirm new password</span>
        <input
          className="input"
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="••••••••••"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>

      <div className="rule-list">
        <Rule met={longEnough}>At least 8 characters</Rule>
        <Rule met={matches}>Both passwords match</Rule>
      </div>

      {error && <p className="text-[12.5px] font-semibold t-red mb-3">{error}</p>}

      <button className="btn btn-primary w-full" disabled={busy || !ready}>
        {busy ? "Saving…" : "Save password"}
      </button>

      <p className="foot-note">
        The reset link works once and expires 30 minutes after it was sent. If it has
        expired, ask for a new one from{" "}
        <Link href="/forgot-password" className="font-bold t-primary">
          Forgot password
        </Link>
        .
      </p>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex flex-col px-5 pt-6 pb-8">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/login" className="icon-btn" aria-label="Back">
          <IconArrowLeft size={18} />
        </Link>
        <h1 className="text-[17px] font-bold">Set a new password</h1>
      </div>
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
