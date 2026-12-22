import { EmailVerification } from "./components/EmailVerification";
import { PublicInfo } from "./PublicInfo";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  Mail,
  ShieldCheck,
  CreditCard,
  LogOut,
  ArrowLeft,
  Eye,
  EyeOff,
} from "lucide-react";
import { SendarLogo } from "./components/SendarShell";
import "./account-theme.css";
import { AppPasswordMailboxSetup } from "./components/AppPasswordMailboxSetup";
import "./sendar.css";
type Profile = {
  user: { name: string; email: string };
  workspace: { name: string; status: string };
};
async function accountRequest(path: string, body?: unknown) {
  const r = await fetch("/api/" + path, {
    credentials: "same-origin",
    cache: "no-store",
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  const data = await r.json();
  if (!r.ok)
    throw new Error(data.error || "The request could not be completed.");
  return data;
}
function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <main className="sendar-auth">
      <aside className="sendar-auth-story">
        <a href="/sendar/signin" aria-label="Sendar">
          <SendarLogo />
        </a>
        <div className="sendar-auth-story-content">
          <span className="text-[11px] uppercase tracking-[2px] font-semibold text-[#1237e8]">
            A clearer way to connect
          </span>
          <h1 className="mt-6">
            Every conversation.
            <br />A little closer.
          </h1>
          <p>
            A thoughtful workspace for your outreach, your people, and the
            conversations that come next.
          </p>
          <div className="mt-8 flex items-center gap-3 text-[12px] text-slate-600">
            <ShieldCheck size={17} className="text-[#1237e8]" />
            <span>Your workspace. Your connections.</span>
          </div>
        </div>
        <small>
          Sendar is an independent service, not affiliated with Google.
        </small>
      </aside>
      <section className="sendar-auth-form-side">
        <div className="sendar-auth-card">
          <div className="sendar-auth-mobile-brand">
            <SendarLogo />
          </div>
          {children}
        </div>
      </section>
    </main>
  );
}
function RecoveryPage({ reset }: { reset: boolean }) {
  const token = new URLSearchParams(location.search).get("token") || "";
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setStatus("");
    if (reset && password !== confirm) {
      setError("Your passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const result = await accountRequest(
        reset ? "auth/reset-password" : "auth/forgot-password",
        reset ? { token, password } : { email },
      );
      setStatus(result.message || "Request complete.");
      if (reset) {
        setPassword("");
        setConfirm("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthFrame>
      <a className="sendar-text-button" href="/sendar/signin">
        <ArrowLeft size={14} />
        Back to sign in
      </a>
      <h1 className="mt-6">
        {reset ? "Choose a new password" : "Reset your password"}
      </h1>
      <p className="intro">
        {reset
          ? "Create a new password for your Sendar account."
          : "Enter your account email and we’ll send reset instructions if an account matches."}
      </p>
      {error && (
        <div role="alert" className="sendar-auth-error">
          {error}
        </div>
      )}
      {status && (
        <p role="status" className="sendar-card sendar-card-body mt-4 text-sm">
          {status}
        </p>
      )}
      {!(reset && !token) && (
        <form className="sendar-auth-form" onSubmit={submit}>
          {reset ? (
            <>
              <div>
                <label htmlFor="recovery-password">New password</label>
                <input
                  id="recovery-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={72}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <small>Use at least 12 characters.</small>
              </div>
              <div>
                <label htmlFor="recovery-confirm">Confirm new password</label>
                <input
                  id="recovery-confirm"
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={72}
                  required
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>
            </>
          ) : (
            <div>
              <label htmlFor="recovery-email">Email address</label>
              <input
                id="recovery-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
          )}
          <button type="submit" disabled={busy}>
            {busy
              ? reset
                ? "Updating password…"
                : "Sending instructions…"
              : reset
                ? "Reset password"
                : "Send reset instructions"}
            <ArrowRight size={16} />
          </button>
        </form>
      )}
      {reset && !token && (
        <p role="alert" className="sendar-auth-error mt-5">
          This reset link is missing or invalid. Request a new one.
        </p>
      )}
      {status && reset && (
        <p className="sendar-auth-switch">
          <a href="/sendar/signin">Continue to sign in</a>
        </p>
      )}
    </AuthFrame>
  );
}
function VerificationPage() {
  const email = new URLSearchParams(location.search).get("email") || "";
  return (
    <AuthFrame>
      <a className="sendar-text-button" href="/sendar/signin">
        Back to sign in
      </a>
      {email ? (
        <EmailVerification
          email={email}
          onContinue={() => location.assign("/sendar/signin?verified=1")}
        />
      ) : (
        <>
          <h1>Verify your email</h1>
          <p>
            Return to sign in and request a verification code for your account
            email.
          </p>
        </>
      )}
    </AuthFrame>
  );
}
export function AccountPages() {
  const path = window.location.pathname.replace(/\/$/, "");
  const signup = path.endsWith("/signup"),
    welcome = path.endsWith("/welcome"),
    about = path === "" || path.endsWith("/about");
  const [error, setError] = useState(() => {
      const code = new URLSearchParams(location.search).get("googleLogin");
      return code
        ? {
            expired: "This Google sign-in attempt expired. Start again.",
            denied: "Google sign-in was cancelled.",
            existing_account:
              "This email already has a Sendar password account. Sign in with that password.",
            registration_closed: "Registrations are not open yet.",
            failed: "Google sign-in could not complete. Start again.",
          }[code] || "Google sign-in could not complete."
        : "";
    }),
    [busy, setBusy] = useState(false),
    [profile, setProfile] = useState<Profile | null>(null),
    [show, setShow] = useState(false);
  useEffect(() => {
    document.documentElement.classList.remove("dark");
    if (!welcome) return;
    let active = true;
    accountRequest("auth/session")
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch(() => location.replace("/sendar/signin"));
    return () => {
      active = false;
    };
  }, [welcome]);
  async function googleSignIn() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await accountRequest("auth/google/start", {});
      const u = new URL(r.url);
      if (u.origin !== "https://accounts.google.com")
        throw Error("Invalid Google address.");
      location.assign(u.href);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setError("");
    if (signup && data.password !== data.confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const result = await accountRequest(
        signup ? "auth/signup" : "auth/signin",
        {
          email: data.email,
          password: data.password,
          ...(signup ? { name: data.name } : {}),
        },
      );
      if (signup && result.verificationRequired)
        return location.assign(
          "/sendar/verify?email=" +
            encodeURIComponent(String(result.user?.email || data.email)),
        );
      location.assign("/app/overview");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  if (path.endsWith("/forgot-password")) return <RecoveryPage reset={false} />;
  if (path.endsWith("/verify")) return <VerificationPage />;
  if (path.endsWith("/reset-password")) return <RecoveryPage reset={true} />;
  if (
    about ||
    path.endsWith("/privacy") ||
    path.endsWith("/terms") ||
    path.endsWith("/delete-account")
  )
    return (
      <PublicInfo
        kind={
          about
            ? "about"
            : path.endsWith("/privacy")
              ? "privacy"
              : path.endsWith("/terms")
                ? "terms"
                : "delete-account"
        }
      />
    );
  if (welcome)
    return (
      <main className="sendar-setup">
        <SendarLogo />
        {!profile ? (
          <p className="mt-12" role="status">
            Loading your workspace…
          </p>
        ) : (
          <>
            <span className="mt-10 inline-flex items-center gap-2 rounded-full bg-[var(--color-successTint)] text-[var(--color-success)] px-3 py-1.5 text-[11px]">
              <Check size={13} />
              Account created
            </span>
            <h1 className="!mt-6">You’re in, {profile.user.name}.</h1>
            <p>
              Your Sendar account is ready. Connect a Gmail mailbox with its app
              password when you’re ready.
            </p>
            <section className="sendar-card sendar-card-body">
              <div className="sendar-step">
                <span className="sendar-step-icon" data-done>
                  <Check size={16} />
                </span>
                <span>
                  <strong>Your account</strong>
                  <small>{profile.user.email}</small>
                </span>
                <span className="ml-auto text-[11px] text-[var(--color-success)]">
                  Complete
                </span>
              </div>
              <div className="sendar-step">
                <span className="sendar-step-icon">
                  <Mail size={16} />
                </span>
                <span>
                  <strong>Connect a mailbox</strong>
                  <small>Use an app password for each Gmail inbox.</small>
                </span>
                <span className="ml-auto text-[11px] text-[var(--color-muted)]">
                  Optional
                </span>
              </div>
              <div className="sendar-step">
                <span className="sendar-step-icon">
                  <CreditCard size={16} />
                </span>
                <span>
                  <strong>Free access</strong>
                  <small>
                    No payment is required. Paystack subscriptions will be
                    introduced later.
                  </small>
                </span>
              </div>
            </section>
            <AppPasswordMailboxSetup />
            <div className="mt-6 flex items-center justify-between gap-4">
              <a href="/sendar/about" className="sendar-text-button">
                About Sendar and account safety
              </a>
              <button
                disabled={busy}
                className="sendar-text-button"
                onClick={async () => {
                  setBusy(true);
                  try {
                    await accountRequest("auth/signout", {});
                    location.assign("/sendar/signin");
                  } catch (e) {
                    setError((e as Error).message);
                    setBusy(false);
                  }
                }}
              >
                <LogOut size={14} />
                Sign out
              </button>
            </div>
            {error && (
              <p role="alert" className="sendar-auth-error">
                {error}
              </p>
            )}
          </>
        )}
      </main>
    );
  return (
    <AuthFrame>
      <h1>{signup ? "Create your Sendar account" : "Welcome back."}</h1>
      <p className="intro">
        {signup
          ? "Your conversations deserve a workspace of their own."
          : "Sign in with your Sendar password to continue."}
      </p>
      {error && (
        <div role="alert" className="sendar-auth-error">
          {error}
        </div>
      )}
      <button
        type="button"
        className="sendar-google-signin"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void googleSignIn()}
      >
        <img
          src="/sendar/google-g-logo.png"
          width="20"
          height="20"
          alt=""
          aria-hidden="true"
        />
        <span>Continue with Google</span>
      </button>
      <p className="mt-4 text-center text-xs text-slate-500">
        or use your Sendar email and password
      </p>
      <form className="sendar-auth-form" onSubmit={submit} method="post">
        {signup && (
          <div>
            <label htmlFor="sendar-name">Full name</label>
            <input
              id="sendar-name"
              name="name"
              autoComplete="name"
              required
              maxLength={100}
              placeholder="Your name"
            />
          </div>
        )}
        {
          <div>
            <label htmlFor="sendar-email">Email address</label>
            <input
              id="sendar-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              placeholder="you@example.com"
            />
          </div>
        }
        <div>
          <label htmlFor="sendar-password">Sendar password</label>
          <div className="relative">
            <input
              className="pr-11"
              id="sendar-password"
              name="password"
              type={show ? "text" : "password"}
              autoComplete={signup ? "new-password" : "current-password"}
              required
              minLength={signup ? 12 : undefined}
              maxLength={signup ? 72 : undefined}
            />
            <button
              type="button"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[var(--color-muted)]"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? "Hide password" : "Show password"}
              aria-pressed={show}
            >
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {signup && (
            <small>
              Use at least 12 characters and a unique Sendar password.
            </small>
          )}
        </div>
        {signup && (
          <div>
            <label htmlFor="sendar-confirm">Confirm password</label>
            <div className="relative">
              <input
                className="pr-11"
                id="sendar-confirm"
                name="confirmPassword"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={72}
              />
              <button
                type="button"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[var(--color-muted)]"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
                aria-pressed={show}
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
        )}
        {!signup && (
          <a
            className="sendar-text-button justify-end"
            href="/sendar/forgot-password"
          >
            Forgot password?
          </a>
        )}
        <button type="submit" disabled={busy}>
          {busy
            ? signup
              ? "Creating your account…"
              : "Signing in…"
            : signup
              ? "Create account"
              : "Sign in"}
          <ArrowRight size={16} />
        </button>
      </form>
      <p className="sendar-auth-switch">
        {signup ? (
          <>
            Already have an account? <a href="/sendar/signin">Sign in</a>
          </>
        ) : (
          <>
            New to Sendar? <a href="/sendar/signup">Create an account</a>
          </>
        )}
      </p>
      <p className="sendar-auth-note">
        Never enter your Google or Gmail password here.
        <br />
        <a href="/sendar/about">About Sendar and account safety</a> ·{" "}
        <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
      </p>
    </AuthFrame>
  );
}
