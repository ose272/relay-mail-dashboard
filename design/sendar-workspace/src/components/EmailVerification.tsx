import { createElement, useCallback, useEffect, useRef, useState } from "react";

type VerificationElement = HTMLElement & {
  verify?: (code: string) => Promise<boolean>;
  resend?: () => Promise<void>;
};

async function post(path: string, body: Record<string, string>) {
  return fetch(`/api/auth/${path}`, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Client-only adapter. The supplied dependency-free component is kept byte-for-byte. */
export function EmailVerification({
  email,
  onContinue,
}: {
  email: string;
  onContinue: () => void;
}) {
  const ref = useRef<VerificationElement>(null);
  const continuation = useRef(onContinue);
  const verified = useRef(false);
  const [failure, setFailure] = useState(false);
  const [retry, setRetry] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  continuation.current = onContinue;

  const verify = useCallback(
    async (code: string): Promise<boolean> => {
      const response = await post("verify-otp", { email, otp: code });
      if (response.status === 400) return false;
      if (!response.ok)
        throw new Error("Email verification is temporarily unavailable.");
      const result = await response.json();
      if (result?.ok !== true)
        throw new Error("Unexpected verification response.");
      verified.current = true;
      return true;
    },
    [email],
  );

  const resend = useCallback(async () => {
    const response = await post("resend-verification", { email });
    if (!response.ok)
      throw new Error("The verification email could not be resent.");
    const result = await response.json();
    if (result?.ok !== true) throw new Error("Unexpected resend response.");
  }, [email]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const root = document.documentElement;
      const selected =
        root.dataset.theme ||
        (root.classList.contains("dark") ? "dark" : undefined);
      setTheme(
        selected === "dark" || (!selected && media.matches) ? "dark" : "light",
      );
    };
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    media.addEventListener("change", update);
    update();
    return () => {
      observer.disconnect();
      media.removeEventListener("change", update);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | undefined;
    verified.current = false;
    setFailure(false);
    // Import only after mounting: no customElements/HTMLElement access during SSR.
    void import("../lib/email-verify.js")
      .then(async () => {
        await customElements.whenDefined("email-verify");
        if (!active || !ref.current) return;
        const element = ref.current;
        element.verify = verify;
        element.resend = resend;
        const shadow = element.shadowRoot;
        const input = shadow?.querySelector<HTMLInputElement>("input");
        const otp = shadow?.querySelector(".otp");
        const message = shadow?.querySelector(".msg");
        if (input && message) {
          message.id = "verification-status";
          input.setAttribute("aria-describedby", message.id);
        }
        const reducedMotionFix = document.createElement("style");
        reducedMotionFix.textContent =
          "@media(prefers-reduced-motion:reduce){circle,path{stroke-dashoffset:0!important}}";
        shadow?.append(reducedMotionFix);
        // Lock input during the original error feedback timeout as well as the
        // request, so a quickly pasted replacement code is never silently lost.
        const inputState = new MutationObserver(() => {
          if (!input || !otp) return;
          input.readOnly =
            otp.classList.contains("busy") || otp.classList.contains("bad");
          input.setAttribute(
            "aria-invalid",
            String(otp.classList.contains("bad")),
          );
          element.setAttribute(
            "aria-busy",
            String(otp.classList.contains("busy")),
          );
        });
        if (otp)
          inputState.observe(otp, {
            attributes: true,
            attributeFilter: ["class"],
          });

        const proceed = () => {
          if (verified.current) continuation.current();
        };
        element.addEventListener("email-verify:continue", proceed);
        // The original allows resend while verification is in flight. Prevent that
        // race in the adapter without modifying the distributed component file.
        const preventConcurrentResend = (event: Event) => {
          const target = event.composedPath()[0];
          if (
            target instanceof Element &&
            target.closest(".again") &&
            element.shadowRoot?.querySelector(".otp.busy, .otp.bad")
          ) {
            event.preventDefault();
            event.stopImmediatePropagation();
          }
        };
        element.addEventListener("click", preventConcurrentResend, true);
        cleanup = () => {
          element.removeEventListener("email-verify:continue", proceed);
          element.removeEventListener("click", preventConcurrentResend, true);
          inputState.disconnect();
          reducedMotionFix.remove();
          element.verify = undefined;
          element.resend = undefined;
        };
      })
      .catch(() => {
        if (active) setFailure(true);
      });
    return () => {
      active = false;
      cleanup?.();
    };
  }, [verify, resend, retry]);

  if (failure)
    return (
      <div role="alert">
        <p>The verification form could not load.</p>
        <button
          type="button"
          onClick={() => {
            setFailure(false);
            setRetry((value) => value + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  return createElement("email-verify", {
    ref,
    email,
    theme,
    style: { width: "100%" },
  });
}
