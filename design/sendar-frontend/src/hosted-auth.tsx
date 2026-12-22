import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthScreen } from "./pages/PublicPages";
import "./styles.css";
import "./pages/auth.css";

document.addEventListener("maildash:auth-request", (event) => {
  if (!(event instanceof CustomEvent) || event.detail?.action !== "google")
    return;
  event.preventDefault();
  const detail = event.detail as {
    action: "google";
    intent: "sign-in" | "sign-up";
    setStatus: (message: string) => void;
  };
  detail.setStatus(
    detail.intent === "sign-up"
      ? "Opening Google account setup…"
      : "Opening Google sign-in…",
  );
  void fetch("/api/auth/google/start", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
    .then(async (response) => {
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.url !== "string")
        throw new Error(result?.error || "Google sign-in could not start.");
      const destination = new URL(result.url, window.location.origin);
      if (destination.origin !== "https://accounts.google.com")
        throw new Error("Invalid Google sign-in destination.");
      window.location.assign(destination.href);
    })
    .catch((error) => {
      detail.setStatus(
        error instanceof Error
          ? error.message
          : "Google sign-in could not start.",
      );
    });
});

createRoot(document.getElementById("root")!).render(
  <BrowserRouter
    future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
  >
    <Routes>
      <Route path="*" element={<AuthScreen hosted />} />
    </Routes>
  </BrowserRouter>,
);

import "./uploaded/theme.css";
