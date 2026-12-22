import uploadedMark from "../assets/uploaded-sendar-mark.png";
import { EmailVerification } from "../components/EmailVerification";
import {
  AccountAuthError,
  completePasswordReset,
  createWorkspaceAccount,
  requestPasswordReset,
  resendVerification,
  signInToWorkspace,
  verifyEmail,
} from "../lib/hosted-login";
import { useEffect, useState, type FormEvent, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Mail,
  ShieldCheck,
  Zap,
  ChartNoAxesCombined,
  Menu,
  Eye,
  EyeOff,
} from "lucide-react";
import "./auth.css";
export function MarketingHome() {
  return (
    <div className="marketing">
      <header className="marketing-nav">
        <Link to="/" className="brand">
          <span className="brand-mark">
            <img src={uploadedMark} alt="" />
          </span>
          <b>sendar</b>
        </Link>
        <nav>
          <a href="#features">Features</a>
          <a href="#workflow">How it works</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <div>
          <Link className="nav-login" to="/auth/sign-in">
            Log in
          </Link>
          <Link className="btn primary" to="/auth/create-account">
            Get started <ArrowRight size={15} />
          </Link>
        </div>
      </header>
      <section className="hero">
        <span className="eyebrow">THE EMAIL WORKSPACE FOR GROWING TEAMS</span>
        <h1>
          Every inbox.
          <br />
          <em>One clear picture.</em>
        </h1>
        <p>
          Bring all your mailboxes together, keep conversations moving, and send
          thoughtful campaigns without losing the personal touch.
        </p>
        <div className="hero-actions">
          <Link className="btn primary big" to="/auth/create-account">
            Start for free <ArrowRight size={16} />
          </Link>
          <a href="#features" className="btn secondary big">
            Explore Sendar
          </a>
        </div>
        <div className="hero-proof">
          <span className="avatar avatar-blue">A</span>
          <span className="avatar avatar-purple">J</span>
          <span className="avatar avatar-green">M</span>
          <span>Built for teams that do the work.</span>
        </div>
        <div className="hero-preview">
          <div className="preview-sidebar">
            <div className="brand">
              <span className="brand-mark">
                <img src={uploadedMark} alt="" />
              </span>
              <b>sendar</b>
            </div>
            <div className="preview-nav active">▦　Overview</div>
            <div className="preview-nav">▣　Inbox</div>
            <div className="preview-nav">♙　Contacts</div>
            <div className="preview-nav">▤　Drafts</div>
            <div className="preview-nav">✉　Connected accounts</div>
            <div className="preview-nav">➤　Sending</div>
            <div className="preview-nav">▥　Analytics</div>
          </div>
          <div className="preview-main">
            <div className="preview-top">
              <b>Good morning, Alex</b>
              <span>Workspace / Overview</span>
            </div>
            <div className="preview-stats">
              {[
                ["Emails sent", "2,592"],
                ["Open rate", "42.8%"],
                ["Reply rate", "8.6%"],
                ["Campaigns", "6"],
              ].map((x) => (
                <div key={x[0]}>
                  <small>{x[0]}</small>
                  <b>{x[1]}</b>
                </div>
              ))}
            </div>
            <div className="preview-chart">
              <div>
                <b>Email activity</b>
                <small>Last 7 days</small>
              </div>
              <svg viewBox="0 0 620 160" preserveAspectRatio="none">
                <path
                  d="M0 120 C40 100 60 115 100 80 S150 100 200 68 S260 80 300 48 S370 70 410 38 S470 54 520 22 S580 40 620 8"
                  fill="none"
                  stroke="#2855f9"
                  strokeWidth="3"
                />
                <path
                  d="M0 143 C40 130 60 140 100 115 S150 130 200 100 S260 115 300 80 S370 100 410 70 S470 90 520 55 S580 70 620 40"
                  fill="none"
                  stroke="#b6c4ff"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                />
              </svg>
            </div>
          </div>
        </div>
      </section>
      <section className="marketing-features" id="features">
        <span className="eyebrow">ONE WORKSPACE, LESS BUSYWORK</span>
        <h2>
          Everything you need to
          <br />
          stay on top of email.
        </h2>
        <div className="feature-grid">
          <article>
            <span>
              <Mail />
            </span>
            <h3>One unified inbox</h3>
            <p>
              See conversations from every connected mailbox in one calm,
              searchable place.
            </p>
          </article>
          <article>
            <span>
              <UsersIcon />
            </span>
            <h3>Contacts that make sense</h3>
            <p>
              Keep your people organized and your outreach context close at
              hand.
            </p>
          </article>
          <article>
            <span>
              <Zap />
            </span>
            <h3>Thoughtful campaigns</h3>
            <p>
              Build, schedule and monitor email campaigns with visibility into
              every step.
            </p>
          </article>
          <article>
            <span>
              <ChartNoAxesCombined />
            </span>
            <h3>Useful analytics</h3>
            <p>
              Understand sending health, engagement and replies across your
              workspace.
            </p>
          </article>
        </div>
      </section>
      <section className="marketing-cta" id="workflow">
        <h2>Make room for better conversations.</h2>
        <p>Bring your email workflow together with Sendar.</p>
        <Link className="btn primary big" to="/auth/create-account">
          Create your workspace <ArrowRight size={16} />
        </Link>
      </section>
      <footer>
        <Link to="/" className="brand">
          <span className="brand-mark">
            <img src={uploadedMark} alt="" />
          </span>
          <b>sendar</b>
        </Link>
        <span>© 2026 Sendar</span>
        <div>
          <Link to="/legal/privacy">Privacy</Link>
          <Link to="/legal/terms">Terms</Link>
        </div>
      </footer>
    </div>
  );
}
function UsersIcon() {
  return <ShieldCheck />;
}
type AuthRequestDetail =
  | {
      action: "sign-up";
      email: string;
      password: string;
      setStatus: (message: string) => void;
    }
  | {
      action: "google";
      intent: "sign-in" | "sign-up";
      setStatus: (message: string) => void;
    };

export function AuthScreen({ hosted = false }: { hosted?: boolean } = {}) {
  const loc = useLocation();
  const navigate = useNavigate();
  const hostedMode = new URLSearchParams(loc.search).get("mode");
  const key = hosted
    ? ["/sendar/check-email", "/sendar/verify"].includes(
        loc.pathname.replace(/\/$/, ""),
      )
      ? "check-email"
      : hostedMode === "verify-email"
        ? "verify-email"
        : hostedMode === "resend-verification"
          ? "resend-verification"
          : hostedMode === "sign-up" || loc.pathname.endsWith("/signup")
            ? "create-account"
            : hostedMode === "forgot-password" ||
                loc.pathname.endsWith("/forgot-password")
              ? "forgot-password"
              : hostedMode === "reset-password" ||
                  loc.pathname.endsWith("/reset-password")
                ? "reset-password"
                : "sign-in"
    : loc.pathname.split("/").pop() || "sign-in";
  const googleErrors: Record<string, string> = {
    unavailable:
      "Google sign-in is unavailable for this workspace. Use your workspace password.",
    cancelled:
      "Google sign-in was cancelled. Try again or use your workspace password.",
    expired: "Google sign-in expired. Start again from this page.",
    denied: "This Google account does not have access to this workspace.",
    failed: "Google sign-in failed. Try again or use your workspace password.",
  };
  const googleResult =
    new URLSearchParams(loc.search).get("google") ||
    new URLSearchParams(loc.search).get("googleLogin") ||
    "";
  const [status, setStatus] = useState(
    hosted && Object.hasOwn(googleErrors, googleResult)
      ? googleErrors[googleResult]
      : hosted && new URLSearchParams(loc.search).get("verified") === "1"
        ? "Email verified. You can now sign in."
        : "",
  );
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verificationAction, setVerificationAction] = useState<{
    routeKey: string;
    label: string;
  }>();
  const titles: Record<string, string> = {
    "sign-in": "Sign in to Sendar",
    "create-account": "Create your account",
    "forgot-password": "Reset your password",
    "resend-verification": "Request a verification link",
    "verify-email": "Verify your email",
    "reset-password": "Choose a new password",
    "google-loading": "Connecting your Google account",
    "google-error": "We could not connect your account",
    "oauth-warning": "One more step",
    "check-email": "Check your inbox",
    expired: "Your session has expired",
    loading: "Signing you in",
    error: "Something went wrong",
    unverified: "Verify your email",
  };
  const title = titles[key] || "Welcome to Sendar";
  useEffect(() => {
    document.title = title + " · Sendar";
  }, [title]);

  function handleGoogle(event: MouseEvent<HTMLButtonElement>) {
    const detail: AuthRequestDetail = {
      action: "google",
      intent: key === "create-account" ? "sign-up" : "sign-in",
      setStatus,
    };
    const authEvent = new CustomEvent<AuthRequestDetail>(
      "maildash:auth-request",
      {
        bubbles: true,
        cancelable: true,
        detail,
      },
    );

    if (event.currentTarget.dispatchEvent(authEvent)) {
      setStatus(
        hosted
          ? "Google sign-in is unavailable for this workspace. Use your workspace password."
          : "Google sign-in is not connected yet.",
      );
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("");
    setVerificationAction(undefined);
    const fields = new FormData(event.currentTarget);
    if (hosted && key === "sign-in") {
      if (busy) return;
      setBusy(true);
      setStatus("Signing in…");
      try {
        await signInToWorkspace(
          String(fields.get("email") || ""),
          String(fields.get("password") || ""),
        );
        window.location.assign("/app/overview");
      } catch (error) {
        setStatus(
          error instanceof Error ? error.message : "Sign-in failed. Try again.",
        );
        if (
          error instanceof AccountAuthError &&
          error.code === "EMAIL_VERIFICATION_REQUIRED"
        ) {
          setVerificationAction({
            routeKey: loc.key,
            label: "Request a verification link",
          });
        }
        setBusy(false);
      }
      return;
    }
    if (hosted && key === "create-account") {
      if (busy) return;
      setBusy(true);
      setStatus("Creating your private workspace…");
      try {
        const email = String(fields.get("email") || "").trim();
        if (
          String(fields.get("password") || "") !==
          String(fields.get("confirmPassword") || "")
        ) {
          setStatus("Your passwords do not match.");
          setBusy(false);
          return;
        }
        const result = await createWorkspaceAccount(
          String(fields.get("name") || ""),
          email,
          String(fields.get("password") || ""),
        );
        if (result?.verificationRequired) {
          setStatus("");
          setBusy(false);
          navigate("/sendar/check-email", {
            replace: true,
            state: {
              email: result.user?.email || email,
              verificationSent: result.verificationSent === true,
            },
          });
          return;
        }
        window.location.assign("/app/overview");
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : "Account creation failed. Try again.",
        );
        setBusy(false);
      }
      return;
    }
    if (hosted && key === "verify-email") {
      if (busy) return;
      setBusy(true);
      try {
        await verifyEmail(new URLSearchParams(loc.search).get("token") || "");
        window.location.replace("/sendar/signin?verified=1");
      } catch (error) {
        setStatus(
          error instanceof Error ? error.message : "Email verification failed.",
        );
        setVerificationAction({
          routeKey: loc.key,
          label: "Request a new verification link",
        });
        setBusy(false);
      }
      return;
    }
    if (hosted && key === "resend-verification") {
      if (busy) return;
      setBusy(true);
      try {
        const email = String(fields.get("email") || "").trim();
        await resendVerification(email);
        navigate("/sendar/check-email", {
          replace: true,
          state: { email, verificationSent: true },
        });
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : "Could not request a verification link.",
        );
      } finally {
        setBusy(false);
      }
      return;
    }
    if (hosted && (key === "forgot-password" || key === "reset-password")) {
      if (busy) return;
      setBusy(true);
      setStatus(
        key === "forgot-password"
          ? "Sending reset instructions…"
          : "Updating your password…",
      );
      try {
        if (key === "forgot-password") {
          await requestPasswordReset(String(fields.get("email") || ""));
          setStatus(
            "If an account can receive a password reset, we will email instructions shortly.",
          );
        } else {
          const token = new URLSearchParams(loc.search).get("token") || "";
          await completePasswordReset(
            token,
            String(fields.get("password") || ""),
          );
          setStatus("Password updated. Sign in with your new password.");
        }
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : "Password recovery failed. Try again.",
        );
      } finally {
        setBusy(false);
      }
      return;
    }
    if (key !== "create-account") return;
    const detail: AuthRequestDetail = {
      action: "sign-up",
      email: String(fields.get("email") || ""),
      password: String(fields.get("password") || ""),
      setStatus,
    };
    const authEvent = new CustomEvent<AuthRequestDetail>(
      "maildash:auth-request",
      {
        bubbles: true,
        cancelable: true,
        detail,
      },
    );

    if (event.currentTarget.dispatchEvent(authEvent)) {
      setStatus(
        hosted
          ? "Self-service sign-up is unavailable for this workspace. Contact your workspace administrator."
          : "Sign-up is not connected yet.",
      );
    }
  }

  if (hosted && key === "check-email") {
    const pending = (loc.state ?? {}) as {
      email?: string;
      verificationSent?: boolean;
    };
    const email =
      pending.email || new URLSearchParams(loc.search).get("email") || "";
    const failed = pending.verificationSent === false;
    return (
      <main
        className="auth-page verification-page"
        data-design-source="email-verify.zip"
      >
        <a
          href="/sendar/signin"
          className="brand auth-brand"
          aria-label="Sendar home"
        >
          <span className="brand-mark">
            <img src={uploadedMark} alt="" />
          </span>
          <b>Sendar</b>
        </a>
        {email && !failed ? (
          <EmailVerification
            key={email}
            email={email}
            onContinue={() =>
              window.location.assign("/sendar/signin?verified=1")
            }
          />
        ) : (
          <section className="auth-card">
            <h1>Verify your email</h1>
            <p>
              {failed
                ? "Your account was created, but we could not send the verification code. Request another code to continue."
                : "Enter your account email to request a new verification code."}
            </p>
            <Link
              to="/sendar/signin?mode=resend-verification"
              state={{ email }}
            >
              Request a verification code
            </Link>
          </section>
        )}
        <div className="auth-links">
          <Link to="/sendar/signin">Back to sign in</Link>
        </div>
      </main>
    );
  }

  return (
    <div
      className="auth-page"
      data-design-source="Sendar-redesign-continued.zip"
    >
      <a
        href={hosted ? "/login" : "/"}
        className="brand auth-brand"
        aria-label="Sendar home"
      >
        <span className="brand-mark">
          <img src={uploadedMark} alt="" />
        </span>
        <b>Sendar</b>
      </a>
      <div className="auth-card">
        <div className="auth-symbol">
          <Mail size={24} />
        </div>
        <h1>{title}</h1>
        <p>
          {key === "sign-in"
            ? "Sign in to continue to your workspace."
            : key === "create-account"
              ? "Access is currently free."
              : "Follow the instructions below to continue."}
        </p>
        {["google-loading", "loading"].includes(key) ? (
          <div className="loader" />
        ) : ["google-error", "error", "expired", "unverified"].includes(key) ? (
          <div className="auth-alert">
            <CheckCircle2 size={18} /> You can retry or return to sign in.
          </div>
        ) : (
          <>
            {["sign-in", "create-account"].includes(key) && (
              <>
                <button
                  type="button"
                  className={`auth-google${busy ? " is-loading" : ""}`}
                  onClick={handleGoogle}
                  disabled={busy}
                  aria-busy={busy}
                >
                  <svg viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.7-4.1 6.1v5.1h6.6c3.9-3.6 6.1-8.8 6.1-14.9Z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3C9.2 39.5 16.1 44 24 44Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M24 11.9c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.9 29.5 4 24 4 16.1 4 9.2 8.5 5.8 15.1l6.8 5.3c1.6-4.9 6.1-8.5 11.4-8.5Z"
                    />
                  </svg>
                  Continue with Google
                </button>
                <div className="auth-divider">
                  <span>or continue with email</span>
                </div>
              </>
            )}
            <form onSubmit={handleSubmit}>
              {key === "create-account" && (
                <label className="form-label">
                  Full name
                  <input
                    name="name"
                    autoComplete="name"
                    placeholder="Your name"
                    required
                  />
                </label>
              )}
              {!["reset-password", "check-email", "verify-email"].includes(
                key,
              ) && (
                <label className="form-label">
                  Email address
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    defaultValue={
                      key === "resend-verification"
                        ? loc.state?.email
                        : undefined
                    }
                    required
                  />
                </label>
              )}
              {["sign-in", "create-account", "reset-password"].includes(
                key,
              ) && (
                <label className="form-label">
                  {key === "reset-password"
                    ? "New password"
                    : "Sendar password"}
                  <span className="password-field">
                    <input
                      name="password"
                      type={show ? "text" : "password"}
                      autoComplete={
                        key === "sign-in" ? "current-password" : "new-password"
                      }
                      minLength={
                        key === "sign-in"
                          ? undefined
                          : key === "create-account"
                            ? 12
                            : 8
                      }
                      placeholder={
                        hosted && key === "sign-in"
                          ? "Enter your workspace password"
                          : key === "create-account"
                            ? "At least 12 characters"
                            : "At least 8 characters"
                      }
                      required
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShow((value) => !value)}
                      aria-label={show ? "Hide password" : "Show password"}
                      aria-pressed={show}
                    >
                      {show ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </span>
                </label>
              )}
              {key === "create-account" && (
                <label className="form-label">
                  Confirm password
                  <input
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    required
                    disabled={busy}
                  />
                </label>
              )}
              <button
                type="submit"
                disabled={busy}
                className={`btn primary full${busy ? " is-loading" : ""}`}
                aria-busy={busy}
              >
                {key === "sign-in"
                  ? "Sign in"
                  : key === "create-account"
                    ? "Create account"
                    : key === "forgot-password"
                      ? "Send reset link"
                      : key === "reset-password"
                        ? "Update password"
                        : key === "resend-verification"
                          ? "Send verification link"
                          : key === "verify-email"
                            ? "Verify email"
                            : "Continue"}{" "}
                <ArrowRight size={15} />
              </button>
            </form>
            <p
              className={`auth-status ${/could not|failed|incorrect|error|unavailable|unable/i.test(status) ? "auth-status-error" : ""}`}
              role="status"
              aria-live="polite"
            >
              {status}
            </p>
          </>
        )}
        {hosted && (
          <div className="auth-links">
            {key === "sign-in" ? (
              <>
                <Link
                  to="/sendar/forgot-password"
                  onClick={() => setStatus("")}
                >
                  Forgot password?
                </Link>
                <Link to="/login?mode=sign-up" onClick={() => setStatus("")}>
                  Create an account
                </Link>
              </>
            ) : key === "reset-password" &&
              status.startsWith("Password updated") ? (
              <Link to="/login">Sign in</Link>
            ) : (
              <Link to="/login" onClick={() => setStatus("")}>
                Back to sign in
              </Link>
            )}
          </div>
        )}
        {hosted && verificationAction?.routeKey === loc.key && (
          <div className="auth-links">
            <Link
              to="/sendar/signin?mode=resend-verification"
              onClick={() => {
                setStatus("");
                setVerificationAction(undefined);
              }}
            >
              {verificationAction.label}
            </Link>
          </div>
        )}
        {!hosted && key === "sign-in" && (
          <div className="auth-links">
            <Link to="/auth/forgot-password">Forgot password?</Link>
            <span>
              New to Sendar?{" "}
              <Link to="/auth/create-account">Create an account</Link>
            </span>
          </div>
        )}
        {!hosted && key === "create-account" && (
          <div className="auth-links">
            Already have an account? <Link to="/auth/sign-in">Sign in</Link>
          </div>
        )}
      </div>
      {hosted ? (
        <small className="auth-legal">
          Never enter your Google or Gmail password here.
          <br />
          <a href="/sendar/privacy">Privacy</a> ·{" "}
          <a href="/sendar/terms">Terms</a> ·{" "}
          <a href="/sendar/delete-account">Account deletion</a> ·{" "}
          <a href="mailto:support.sendar@gmail.com">Support</a>
        </small>
      ) : (
        <small className="auth-legal">
          By continuing, you agree to our <Link to="/legal/terms">Terms</Link>{" "}
          and <Link to="/legal/privacy">Privacy Policy</Link>.
        </small>
      )}
    </div>
  );
}
export function LegalPage({ hosted = false }: { hosted?: boolean }) {
  const loc = useLocation();
  const type = loc.pathname.includes("terms")
    ? "Terms of service"
    : loc.pathname.includes("deletion")
      ? "Account deletion"
      : "Privacy policy";
  const signInPath = hosted ? "/login" : "/auth/sign-in";
  return (
    <div className="legal-page">
      <header className="marketing-nav">
        <a href="/" className="brand">
          <span className="brand-mark">
            <img src={uploadedMark} alt="" />
          </span>
          <b>Sendar</b>
        </a>
        <a href={signInPath}>Sign in</a>
      </header>
      <div className="legal-content">
        <span className="eyebrow">SENDAR / LEGAL</span>
        <h1>{type}</h1>
        <p className="muted">Last updated: December 2, 2026</p>
        <h2>About this document</h2>
        <p>
          This page provides the product's legal information and account
          guidance. Replace this fixture copy with reviewed legal text before
          production launch.
        </p>
        <h2>Your information and choices</h2>
        <p>
          Sendar is designed to help teams manage connected mailboxes, contacts,
          messages and campaign activity. Workspace administrators should review
          connected account permissions and retention settings.
        </p>
        <h2>Contact</h2>
        <p>
          For questions about this policy, contact your workspace administrator.
        </p>
      </div>
    </div>
  );
}
export function Onboarding() {
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="success-illustration">
          <CheckCircle2 size={36} />
        </div>
        <h1>Your workspace is ready</h1>
        <p>Connect a mailbox and invite your team to get started.</p>
        <Link className="btn primary full" to="/app/overview">
          Open workspace <ArrowRight size={15} />
        </Link>
      </div>
    </div>
  );
}
