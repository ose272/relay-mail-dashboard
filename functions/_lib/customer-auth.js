import bcrypt from "bcryptjs";
import { meteredD1, readUsageDay, usageBudgets } from "./usage-budget.js";
import { sendAccountNotice } from "./gmail.js";
import { openCustomerDbWithBatch } from "./customer-postgres.js";
const encoder = new TextEncoder(),
  cookieName = "relay_customer",
  sessionSeconds = 7 * 86400;
const minimumPasswordLength = 8;
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const digest = async (value) =>
  hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
// Dummy hash is only a timing equalizer for unknown logins, never a usable account.
const dummyHash =
  "$2b$12$C6UzMDM.H6dfI/f/IKcEe.5hzTdReSQGjkYpUUkN1ngfaYfUJx2Nq";
class AuthError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function response(status, data, cookie) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Vary: "Cookie",
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    },
  });
}
export function readCustomerCookie(request) {
  const value =
    request.headers
      .get("Cookie")
      ?.split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1) || "";
  return /^[a-f0-9]{64}$/.test(value) ? value : "";
}
function sessionCookie(token, age = sessionSeconds) {
  return `${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}
async function sessionRow(db, request) {
  const token = readCustomerCookie(request);
  if (!token) return null;
  return db
    .prepare(
      `SELECT u.id,u.email,u.display_name,u.email_verified_at,u.verification_checkpoint_at,COALESCE((SELECT p.value FROM customer_workspace_settings p WHERE p.workspace_id=w.id AND p.key='profileAvatarUrl'),u.google_photo_url) AS profile_photo_url,w.id AS workspace_id,w.name AS workspace_name,w.status AS workspace_status FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id JOIN auth_workspaces w ON w.owner_user_id=u.id WHERE s.token_hash=? AND s.expires_at>?`,
    )
    .bind(await digest(token), new Date().toISOString())
    .first();
}
export async function customerSession(db, request) {
  return sessionRow(db, request);
}
function publicProfile(row) {
  return {
    user: {
      id: row.id,
      email: row.email,
      name: row.display_name,
      emailVerified: Boolean(row.email_verified_at),
      photoUrl: row.profile_photo_url || null,
    },
    workspace: {
      id: row.workspace_id,
      name: row.workspace_name,
      status: row.workspace_status,
    },
    next: "/app/overview",
  };
}
async function rateLimit(db, key, limit, seconds) {
  const bucket = Math.floor(Date.now() / (seconds * 1000));
  const hash = await digest(key + ":" + bucket);
  const result = await db
    .prepare(
      "INSERT INTO auth_rate_limits(key,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=auth_rate_limits.attempts+1 WHERE auth_rate_limits.attempts<=? RETURNING attempts",
    )
    .bind(hash, new Date((bucket + 1) * seconds * 1000).toISOString(), limit)
    .first();
  if (!result || result.attempts > limit)
    throw new AuthError(
      429,
      "Too many attempts. Please wait before trying again.",
    );
}
export async function newSession(db, userId, statements = []) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32))),
    now = new Date();
  await db.batch([
    ...statements,
    db
      .prepare(
        "INSERT INTO auth_sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)",
      )
      .bind(
        await digest(token),
        userId,
        now.toISOString(),
        new Date(+now + sessionSeconds * 1000).toISOString(),
      ),
  ]);
  return sessionCookie(token);
}
const recoveryGeneric =
  "If an account matches that email, password reset instructions will be sent shortly.";
const serviceEmail = (env) =>
  String(env.AUTH_EMAIL_FROM || "sendarsupport@gmail.com")
    .trim()
    .toLowerCase();
function recoveryConfigured(env) {
  if (gmailAccountMailFrom(env)) return gmailAccountMailConfigured(env);
  return (
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(serviceEmail(env)) &&
    ((typeof env.BREVO_API_KEY === "string" &&
      env.BREVO_API_KEY.trim().length > 0) ||
      (typeof env.RESEND_API_KEY === "string" &&
        env.RESEND_API_KEY.trim().length > 0) ||
      (typeof env.AUTH_EMAIL_APP_PASSWORD === "string" &&
  env.AUTH_EMAIL_APP_PASSWORD.replace(/[^A-Za-z0-9]/g, "").length > 0))
  );
}
function recoveryToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/g, "");
}
const verificationRequired = (env) =>
  env.AUTH_EMAIL_VERIFICATION_REQUIRED === "1";
export const needsCustomerEmailVerification = (env, user) =>
  verificationRequired(env) &&
  Boolean(user) &&
  (!user.email_verified_at ||
    (user.verification_checkpoint_at &&
      Date.parse(user.verification_checkpoint_at) <=
        Date.now() - 72 * 3600000));
export const customerEmailVerificationMessage =
  "Verify your email before signing in. You can request a new verification link.";
const gmailAccountMailFrom = (env) =>
  env.AUTH_VERIFICATION_GMAIL_FROM?.trim().toLowerCase();
const gmailAccountMailPassword = (env) =>
  env.AUTH_VERIFICATION_GMAIL_APP_PASSWORD?.replace(/[^A-Za-z0-9]/g, "");
const verificationSenders = (env) =>
  [
    [
      (env.AUTH_EMAIL_FROM || "support.sendar@gmail.com").trim().toLowerCase(),
      env.AUTH_EMAIL_APP_PASSWORD?.replace(/[^A-Za-z0-9]/g, ""),
    ],
    [gmailAccountMailFrom(env), gmailAccountMailPassword(env)],
    [
      env.AUTH_VERIFICATION_GMAIL_FROM_2?.trim().toLowerCase(),
      env.AUTH_VERIFICATION_GMAIL_APP_PASSWORD_2?.replace(/[^A-Za-z0-9]/g, ""),
    ],
  ].filter(([from, password]) => from && password);
function gmailAccountMailConfigured(env) {
  return (
    /^[^\s@]+@gmail\.com$/.test(gmailAccountMailFrom(env) || "") &&
    Boolean(gmailAccountMailPassword(env))
  );
}
function verificationConfigured(env) {
  const hasGmailFrom = Boolean(
    gmailAccountMailFrom(env) || env.AUTH_VERIFICATION_GMAIL_FROM_2?.trim(),
  );
  return hasGmailFrom
    ? verificationSenders(env).length > 0
    : Boolean(env.BREVO_API_KEY?.trim());
}
async function sendVerification({ db, mailer, env, userId, email, name }) {
  if (!verificationConfigured(env))
    throw new AuthError(
      503,
      "Verification email is temporarily unavailable. Try again shortly.",
    );
  const token = recoveryToken();
  const challenge = recoveryToken();
  const challengeHash = await digest(challenge);
  // Rejection sampling avoids modulo bias while using the platform CSPRNG.
  const random = new Uint32Array(1);
  do {
    crypto.getRandomValues(random);
  } while (random[0] >= 4294000000);
  const otp = String(random[0] % 1000000).padStart(6, "0");
  const stamp = new Date().toISOString();
  const expires = new Date(Date.now() + 86400000).toISOString();
  await db.batch([
    db
      .prepare(
        "DELETE FROM customer_email_verification_tokens WHERE user_id=? AND expires_at<=?",
      )
      .bind(userId, stamp),
    db
      .prepare(
        "INSERT INTO customer_email_verification_tokens(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)",
      )
      .bind(await digest(token), userId, expires, stamp),
    db
      .prepare("DELETE FROM customer_email_verification_otps WHERE user_id=?")
      .bind(userId),
    db
      .prepare(
        "INSERT INTO customer_email_verification_otps(challenge_hash,user_id,otp_hash,expires_at,created_at) VALUES(?,?,?,?,?)",
      )
      .bind(
        challengeHash,
        userId,
        await digest(challengeHash + ":" + otp),
        new Date(Date.now() + 600000).toISOString(),
        stamp,
      ),
  ]);
  const url =
    "https://sendar.com.de/api/auth/verify-email?token=" +
    encodeURIComponent(token);
  const text = `Hello ${String(name || "")
    .replace(/[\r\n]/g, " ")
    .slice(
      0,
      100,
    )},\n\nVerify your email with this code: ${otp}\n\nOr use this link within 24 hours:\n${url}\n\nIf you did not create this account, you can ignore this email.\n\nSendar Support`;
  const senders = verificationSenders(env);
  if (!senders.length) {
    await mailer({
      env,
      requireBrevo: true,
      email: String(
        env.BREVO_VERIFICATION_FROM ||
          env.AUTH_EMAIL_FROM ||
          "support.sendar@gmail.com",
      )
        .trim()
        .toLowerCase(),
      to: email,
      subject: "Verify your Sendar email address",
      text,
    });
    return;
  }
  let lastError;
  for (const [from, password] of senders) {
    try {
      await mailer({
        env,
        useGmail: true,
        requireBrevo: false,
        email: from,
        password,
        to: email,
        subject: "Verify your Sendar email address",
        text,
      });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Verification delivery failed");
}
async function verifyOtp({ db, body, request }) {
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const otp = typeof body.otp === "string" ? body.otp.trim() : "";
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !/^[0-9]{6}$/.test(otp)
  )
    throw new AuthError(400, "Enter the six-digit verification code.");
  await rateLimit(
    db,
    "verify-otp-ip:" + (request.headers.get("CF-Connecting-IP") || "local"),
    30,
    900,
  );
  const user = await db
    .prepare("SELECT id FROM auth_users WHERE email=?")
    .bind(email)
    .first();
  const invalid = () =>
    new AuthError(400, "That verification code is invalid or has expired.");
  if (!user) throw invalid();
  const now = new Date().toISOString();
  const row = await db
    .prepare(
      "SELECT challenge_hash,otp_hash,attempts FROM customer_email_verification_otps WHERE user_id=? AND used_at IS NULL AND expires_at>?",
    )
    .bind(user.id, now)
    .first();
  if (!row || Number(row.attempts) >= 5) throw invalid();
  const hash = await digest(row.challenge_hash + ":" + otp);
  if (hash !== row.otp_hash) {
    await db
      .prepare(
        "UPDATE customer_email_verification_otps SET attempts=attempts+1 WHERE challenge_hash=? AND used_at IS NULL AND attempts<5",
      )
      .bind(row.challenge_hash)
      .run();
    throw invalid();
  }
  // Both statements run in the existing atomic batch. Only one concurrent caller
  // can consume a live challenge; stale reads cannot bypass attempt/expiry checks.
  const [consumed] = await db.batch([
    db
      .prepare(
        "UPDATE customer_email_verification_otps SET used_at=? WHERE challenge_hash=? AND otp_hash=? AND used_at IS NULL AND expires_at>? AND attempts<5",
      )
      .bind(now, row.challenge_hash, hash, now),
    db
      .prepare(
        "UPDATE auth_users SET email_verified_at=COALESCE(email_verified_at,?),verification_checkpoint_at=? WHERE id=? AND EXISTS(SELECT 1 FROM customer_email_verification_otps WHERE challenge_hash=? AND used_at=?)",
      )
      .bind(now, now, user.id, row.challenge_hash, now),
  ]);
  if (!Number(consumed?.meta?.changes)) throw invalid();
  return response(200, {
    ok: true,
    message: "Email verified. You can now sign in.",
    next: "/sendar/signin?verified=1",
  });
}
async function verifyEmail({ db, body }) {
  const token = typeof body.token === "string" ? body.token : "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new AuthError(
      400,
      "This verification link is invalid or has expired.",
    );
  const hash = await digest(token);
  const now = new Date().toISOString();
  const [updated] = await db.batch([
    db
      .prepare(
        "UPDATE auth_users SET email_verified_at=COALESCE(email_verified_at,?),verification_checkpoint_at=? WHERE id=(SELECT user_id FROM customer_email_verification_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>?)",
      )
      .bind(now, now, hash, now),
    db
      .prepare(
        "UPDATE customer_email_verification_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>? AND user_id IN (SELECT id FROM auth_users WHERE email_verified_at IS NOT NULL)",
      )
      .bind(now, hash, now),
  ]);
  if (!Number(updated?.meta?.changes))
    throw new AuthError(
      400,
      "This verification link is invalid or has expired.",
    );
  return response(200, {
    ok: true,
    message: "Email verified. You can now sign in.",
    next: "/sendar/signin?verified=1",
  });
}
async function resendVerification({ db, mailer, env, request, body }) {
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new AuthError(400, "Enter a valid email address.");
  if (!verificationConfigured(env))
    throw new AuthError(
      503,
      "Verification email is temporarily unavailable. Try again shortly.",
    );
  await rateLimit(
    db,
    "verify-ip:" + (request.headers.get("CF-Connecting-IP") || "local"),
    10,
    3600,
  );
  await rateLimit(db, "verify-email:" + email, 3, 3600);
  const user = await db
    .prepare(
      "SELECT id,display_name,email_verified_at,verification_checkpoint_at FROM auth_users WHERE email=?",
    )
    .bind(email)
    .first();
  if (
    user &&
    (!user.email_verified_at || needsCustomerEmailVerification(env, user))
  ) {
    try {
      await sendVerification({
        db,
        mailer,
        env,
        userId: user.id,
        email,
        name: user.display_name,
      });
    } catch {
      console.error("Verification resend failed");
      throw new AuthError(
        503,
        "Verification email is temporarily unavailable. Please try again.",
      );
    }
  }
  return response(200, {
    ok: true,
    message:
      "If this address needs verification, check your inbox for a new link.",
  });
}
async function forgotPassword({ request, env, db, body, mailer }) {
  if (!recoveryConfigured(env))
    throw new AuthError(
      503,
      "Password recovery email is not configured yet. Please contact support.",
    );
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new AuthError(400, "Enter a valid email address.");
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  await rateLimit(db, "recovery-ip:" + ip, 10, 3600);
  await rateLimit(db, "recovery-email:" + email, 4, 3600);
  const user = await db
    .prepare("SELECT id,display_name FROM auth_users WHERE email=?")
    .bind(email)
    .first();
  if (user) {
    const token = recoveryToken(),
      stamp = new Date().toISOString(),
      expires = new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      tokenHash = await digest(token);
    await db.batch([
      db
        .prepare(
          "DELETE FROM customer_password_reset_tokens WHERE user_id=? OR expires_at<=?",
        )
        .bind(user.id, stamp),
      db
        .prepare(
          "INSERT INTO customer_password_reset_tokens(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)",
        )
        .bind(tokenHash, user.id, expires, stamp),
    ]);
    const resetUrl =
      "https://sendar.com.de/sendar/reset-password?token=" +
      encodeURIComponent(token);
    const gmailFrom = gmailAccountMailFrom(env);
    try {
      await mailer({
        env,
        useGmail: Boolean(gmailFrom),
        email: gmailFrom || serviceEmail(env),
        password: gmailFrom
          ? gmailAccountMailPassword(env)
          : env.AUTH_EMAIL_APP_PASSWORD?.replace(/[^A-Za-z0-9]/g, ""),
        to: email,
        subject: "Reset your Sendar password",
        text: `Hello ${String(user.display_name || "")
          .replace(/[\\r\\n]/g, " ")
          .slice(
            0,
            100,
          )},\n\nWe received a request to reset your Sendar password. Use this one-time link within 30 minutes:\n${resetUrl}\n\nIf you did not request this, you can ignore this email. Your password will not change.\n\nSendar Support`,
      });
    } catch (error) {
      try {
        const fallback = verificationSenders(env).at(-1);
        if (!fallback) throw error;
        await mailer({
          env,
          useGmail: true,
          email: fallback[0],
          password: fallback[1],
          to: email,
          subject: "Reset your Sendar password",
          text: `Hello ${String(user.display_name || "").replace(/[\\r\\n]/g, " ").slice(0, 100)},\n\nWe received a request to reset your Sendar password. Use this one-time link within 30 minutes:\n${resetUrl}\n\nIf you did not request this, you can ignore this email.\n\nSendar Support`,
        });
      } catch {
        await db
          .prepare(
            "UPDATE customer_password_reset_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL",
          )
          .bind(new Date().toISOString(), tokenHash)
          .run()
          .catch(() => {});
        console.error("Password reset email failed");
      }
    }
  }
  return response(200, { ok: true, message: recoveryGeneric });
}
async function resetPassword({ db, body, request }) {
  const token = typeof body.token === "string" ? body.token : "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new AuthError(
      400,
      "This reset link is invalid or has expired. Request a new one.",
    );
  const password = typeof body.password === "string" ? body.password : "";
  if (
    Array.from(password).length < minimumPasswordLength ||
    encoder.encode(password).length > 72
  )
    throw new AuthError(
      400,
      `Use a password with at least ${minimumPasswordLength} characters and no more than 72 UTF-8 bytes.`,
    );
  await rateLimit(
    db,
    "reset-ip:" + (request.headers.get("CF-Connecting-IP") || "local"),
    12,
    3600,
  );
  const tokenHash = await digest(token),
    now = new Date().toISOString(),
    saved = await db
      .prepare(
        "SELECT user_id FROM customer_password_reset_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>?",
      )
      .bind(tokenHash, now)
      .first();
  if (!saved)
    throw new AuthError(
      400,
      "This reset link is invalid or has expired. Request a new one.",
    );
  const hash = await bcrypt.hash(password, 12),
    claimed = await db
      .prepare(
        "UPDATE customer_password_reset_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>? RETURNING user_id",
      )
      .bind(now, tokenHash, now)
      .first();
  if (!claimed)
    throw new AuthError(
      400,
      "This reset link is invalid or has expired. Request a new one.",
    );
  const update = await db.batch([
    db
      .prepare("UPDATE auth_users SET password_hash=? WHERE id=?")
      .bind(hash, claimed.user_id),
    db
      .prepare("DELETE FROM auth_sessions WHERE user_id=?")
      .bind(claimed.user_id),
  ]);
  if (!Number(update[0]?.meta?.changes))
    throw new AuthError(
      400,
      "This reset link is invalid or has expired. Request a new one.",
    );
  await db
    .prepare(
      "DELETE FROM customer_password_reset_tokens WHERE user_id=? AND token_hash<>?",
    )
    .bind(claimed.user_id, tokenHash)
    .run();
  return response(200, {
    ok: true,
    message: "Your password has been reset. Sign in with your new password.",
  });
}
async function handle(request, env, db, mailer) {
  const rawPath = new URL(request.url).pathname;
  // Keep the legacy logout URL compatible with older cached dashboard bundles.
  const path = rawPath === "/api/auth/logout" ? "/api/auth/signout" : rawPath;
  if (request.method === "GET" && path === "/api/auth/session") {
    const row = await sessionRow(db, request);
    if (!row) throw new AuthError(401, "Please sign in.");
    if (needsCustomerEmailVerification(env, row))
      throw new AuthError(403, customerEmailVerificationMessage);
    return response(200, publicProfile(row));
  }
  if (request.method === "GET" && path === "/api/auth/signout")
    return response(200, { ok: true, next: "/signin" }, sessionCookie("", 0));
  if (request.method === "GET" && path === "/api/auth/verify-email") {
    const token = new URL(request.url).searchParams.get("token") || "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new AuthError(
        400,
        "This verification link is invalid or has expired.",
      );
    const pending = await db
      .prepare(
        "SELECT 1 FROM customer_email_verification_tokens t JOIN auth_users u ON u.id=t.user_id WHERE t.token_hash=? AND t.used_at IS NULL AND t.expires_at>? AND u.email_verified_at IS NULL",
      )
      .bind(await digest(token), new Date().toISOString())
      .first();
    if (!pending)
      throw new AuthError(
        400,
        "This verification link is invalid or has expired.",
      );
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/sendar/signin?mode=verify-email&token=" + token,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
  if (request.method !== "POST")
    throw new AuthError(405, "Method not allowed.");
  if (request.headers.get("Origin") !== new URL(request.url).origin)
    throw new AuthError(403, "Cross-origin request blocked.");
  if (!request.headers.get("Content-Type")?.startsWith("application/json"))
    throw new AuthError(415, "JSON required.");
  const text = await request.text();
  if (text.length > 8192) throw new AuthError(413, "The request is too large.");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new AuthError(400, "Enter valid account details.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new AuthError(400, "Enter valid account details.");
  if (path === "/api/auth/signout") {
    const token = readCustomerCookie(request);
    if (token)
      await db
        .prepare("DELETE FROM auth_sessions WHERE token_hash=?")
        .bind(await digest(token))
        .run();
    return response(200, { ok: true, next: "/signin" }, sessionCookie("", 0));
  }
  if (path === "/api/auth/verify-email") return verifyEmail({ db, body });
  if (path === "/api/auth/verify-otp") return verifyOtp({ db, body, request });
  if (path === "/api/auth/resend-verification")
    return resendVerification({ db, mailer, env, request, body });
  if (path === "/api/auth/forgot-password")
    return forgotPassword({ request, env, db, body, mailer });
  if (path === "/api/auth/reset-password")
    return resetPassword({ request, db, body });
  if (!["/api/auth/signup", "/api/auth/signin"].includes(path))
    throw new AuthError(404, "Not found.");
  if (path === "/api/auth/signup" && env.REGISTRATION_OPEN !== "1")
    throw new AuthError(
      503,
      "Registrations are not open yet. Please check back soon.",
    );
  const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "",
    password = typeof body.password === "string" ? body.password : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new AuthError(400, "Enter a valid email address.");
  if (!password || encoder.encode(password).length > 72)
    throw new AuthError(400, "Use a password no longer than 72 UTF-8 bytes.");
  const signup = path.endsWith("/signup"),
    ip = request.headers.get("CF-Connecting-IP") || "local";
  await rateLimit(
    db,
    ip + (signup ? ":signup" : ":signin"),
    signup ? 5 : 20,
    signup ? 3600 : 900,
  );
  if (!signup) await rateLimit(db, email + ":signin", 8, 900);
  await db.batch([
    db
      .prepare(
        "DELETE FROM auth_sessions WHERE token_hash IN(SELECT token_hash FROM auth_sessions WHERE expires_at<=? ORDER BY expires_at LIMIT 20)",
      )
      .bind(new Date().toISOString()),
    db
      .prepare(
        "DELETE FROM auth_rate_limits WHERE key IN(SELECT key FROM auth_rate_limits WHERE expires_at<=? ORDER BY expires_at LIMIT 20)",
      )
      .bind(new Date().toISOString()),
  ]);
  if (signup) {
    const name =
      typeof body.name === "string"
        ? body.name.trim().replace(/\s+/g, " ")
        : "";
    if (!name || name.length > 100)
      throw new AuthError(400, "Enter your name, up to 100 characters.");
    if (Array.from(password).length < minimumPasswordLength)
      throw new AuthError(
        400,
        `Use a password with at least ${minimumPasswordLength} characters.`,
      );
    if (
      await db
        .prepare("SELECT id FROM auth_users WHERE email=?")
        .bind(email)
        .first()
    )
      throw new AuthError(
        409,
        "That email is already registered. Please sign in.",
      );
    const id = crypto.randomUUID(),
      workspaceId = crypto.randomUUID(),
      stamp = new Date().toISOString(),
      hash = await bcrypt.hash(password, 12);
    const account = [
      db
        .prepare(
          "INSERT INTO auth_users(id,email,display_name,password_hash,created_at) VALUES(?,?,?,?,?)",
        )
        .bind(id, email, name, hash, stamp),
      db
        .prepare(
          "INSERT INTO auth_workspaces(id,owner_user_id,name,status,created_at) VALUES(?,?,?,'pending_setup',?)",
        )
        .bind(workspaceId, id, "Your workspace", stamp),
    ];
    const required = verificationRequired(env);
    let cookie;
    try {
      if (required) await db.batch(account);
      else cookie = await newSession(db, id, account);
    } catch (error) {
      if (
        /UNIQUE.*auth_users.email|auth_users_email_key/i.test(
          String(error.message),
        )
      )
        throw new AuthError(
          409,
          "That email is already registered. Please sign in.",
        );
      throw error;
    }
    let verificationSent = false;
    if (required || verificationConfigured(env)) {
      try {
        await sendVerification({ db, mailer, env, userId: id, email, name });
        verificationSent = true;
      } catch {
        console.error("Verification email failed");
      }
    }
    const message = verificationSent
      ? "Check your email to verify your Sendar account."
      : "Account created. Verification email could not be sent. Request a new verification link.";
    return response(
      201,
      {
        ...publicProfile({
          id,
          email,
          display_name: name,
          workspace_id: workspaceId,
          workspace_name: "Your workspace",
          workspace_status: "pending_setup",
        }),
        verificationRequired: required,
        verificationSent,
        message,
      },
      cookie,
    );
  }
  const user = await db
    .prepare(
      "SELECT id,password_hash,email_verified_at,verification_checkpoint_at,display_name FROM auth_users WHERE email=?",
    )
    .bind(email)
    .first();
  const valid = await bcrypt.compare(
    password,
    user?.password_hash || dummyHash,
  );
  if (!user || !valid)
    throw new AuthError(401, "Email or password is incorrect.");
  if (needsCustomerEmailVerification(env, user))
    throw new AuthError(
      403,
      customerEmailVerificationMessage,
      "EMAIL_VERIFICATION_REQUIRED",
    );
  const cookie = await newSession(db, user.id);
  let profile = await db
    .prepare(
      "SELECT u.id,u.email,u.display_name,u.email_verified_at,COALESCE((SELECT p.value FROM customer_workspace_settings p WHERE p.workspace_id=w.id AND p.key='profileAvatarUrl'),u.google_photo_url) AS profile_photo_url,w.id AS workspace_id,w.name AS workspace_name,w.status AS workspace_status FROM auth_users u JOIN auth_workspaces w ON w.owner_user_id=u.id WHERE u.id=?",
    )
    .bind(user.id)
    .first();
  // A partial database migration or an interrupted first-login setup can
  // leave a valid user without a workspace. Do not turn that recoverable state
  // into a generic 503 after accepting the password; create the default
  // workspace atomically and continue the sign-in flow.
  if (!profile) {
    const workspaceId = crypto.randomUUID();
    const stamp = new Date().toISOString();
    try {
      await db
        .prepare(
          "INSERT INTO auth_workspaces(id,owner_user_id,name,status,created_at) VALUES(?,?,?,'pending_setup',?)",
        )
        .bind(workspaceId, user.id, "Your workspace", stamp)
        .run();
    } catch (error) {
      if (!/UNIQUE|constraint/i.test(String(error?.message || ""))) throw error;
    }
    profile = await db
      .prepare(
        "SELECT u.id,u.email,u.display_name,u.email_verified_at,COALESCE((SELECT p.value FROM customer_workspace_settings p WHERE p.workspace_id=w.id AND p.key='profileAvatarUrl'),u.google_photo_url) AS profile_photo_url,w.id AS workspace_id,w.name AS workspace_name,w.status AS workspace_status FROM auth_users u JOIN auth_workspaces w ON w.owner_user_id=u.id WHERE u.id=? ORDER BY w.created_at LIMIT 1",
      )
      .bind(user.id)
      .first();
  }
  if (!profile) throw new AuthError(503, "Your workspace is still being prepared. Please try again shortly.");
  return response(200, publicProfile(profile), cookie);
}
export async function customerAuth({
  request,
  env,
  mailer = sendAccountNotice,
}) {
  const path = new URL(request.url).pathname;
  if (request.method === "GET" && path === "/api/auth/config")
    return response(200, { registrationOpen: env.REGISTRATION_OPEN === "1" });
  if (
    request.method === "POST" &&
    request.headers.get("Origin") !== new URL(request.url).origin
  )
    return response(403, { error: "Cross-origin request blocked." });
  if (
    request.method === "POST" &&
    !request.headers.get("Content-Type")?.startsWith("application/json")
  )
    return response(415, { error: "JSON required." });
  if (
    request.method === "POST" &&
    path === "/api/auth/signup" &&
    env.REGISTRATION_OPEN !== "1"
  )
    return response(503, {
      error: "Registrations are not open yet. Please check back soon.",
    });
  if (
    request.method === "GET" &&
    path === "/api/auth/session" &&
    !readCustomerCookie(request)
  )
    return response(401, { error: "Please sign in." });
  if (!env.DB && !env.NEON_DB)
    return response(503, { error: "Account setup is not available yet." });
  let meter,
    day = new Date().toISOString().slice(0, 10);
  let customerDb;
  try {
    const initial = env.DB
        ? await readUsageDay(env.DB, day)
        : { rows_read: 0, rows_written: 0 },
      base = usageBudgets(env),
      budget =
        env.APP_USAGE_TIER === "paid"
          ? { ...base, writes: base.writes + 100000 }
          : base;
    // Application usage counters are diagnostic only. Authentication must
    // remain available even when a counter crosses its advisory threshold.
    meter = env.DB ? meteredD1(env.DB, initial, budget) : null;
    customerDb = await openCustomerDbWithBatch(env);
    return await handle(request, env, customerDb || meter.db, mailer);
  } catch (error) {
    if (error instanceof AuthError)
      return response(error.status, {
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
      });
    console.error(
      "Customer account request failed:",
      String(error?.code || "UNKNOWN"),
      String(error?.message || error)
        .replace(/[\\r\\n]+/g, " ")
        .slice(0, 240),
    );
    return response(503, {
      error:
        "Account service is temporarily unavailable. Please try again shortly.",
    });
  } finally {
    if (meter) await meter.flush(day).catch(() => {});
    if (customerDb) await customerDb.close().catch(() => {});
  }
}
