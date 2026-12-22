import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Shell } from "./components/Shell";
import {
  OverviewPage,
  ContactsPage,
  AccountsPage,
  SendingPage,
  AnalyticsPage,
  NotificationsPage,
  SettingsPage,
  StateScreen,
  InboxPage,
  ComposePage,
  DraftsPage,
} from "./pages/AppPages";
import { screens } from "./data/screens";
import "./styles.css";
import "./visual-depth.css";
const AuthScreen = React.lazy(() =>
  import("./pages/PublicPages").then((m) => ({ default: m.AuthScreen })),
);
const LegalPage = React.lazy(() =>
  import("./pages/PublicPages").then((m) => ({ default: m.LegalPage })),
);
const Onboarding = React.lazy(() =>
  import("./pages/PublicPages").then((m) => ({ default: m.Onboarding })),
);
const MarketingHome = React.lazy(() =>
  import("./pages/MarketingHome").then((m) => ({ default: m.MarketingHome })),
);
function Page({ component: Component }: { component: React.ComponentType }) {
  return (
    <React.Suspense fallback={<p role="status">Loading page…</p>}>
      <Component />
    </React.Suspense>
  );
}
const componentMap: Record<string, React.ComponentType> = {
  OverviewPage,
  InboxPage,
  ContactsPage,
  DraftsPage,
  AccountsPage,
  SendingPage,
  AnalyticsPage,
  NotificationsPage,
  SettingsPage,
  ComposePage,
  StateScreen,
  AuthScreen,
  LegalPage,
  Onboarding,
  MarketingHome,
};
function App() {
  return (
    <BrowserRouter
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/" element={<Page component={MarketingHome} />} />
        <Route path="/auth/*" element={<Page component={AuthScreen} />} />
        <Route path="/legal/*" element={<Page component={LegalPage} />} />
        <Route
          path="/onboarding/ready"
          element={<Page component={Onboarding} />}
        />
        <Route path="/m/auth/*" element={<Page component={AuthScreen} />} />
        <Route
          path="/m/loading-hero"
          element={<Navigate to="/m/overview" replace />}
        />
        <Route path="/mobile/*" element={<Page component={MarketingHome} />} />
        <Route path="/tablet/*" element={<Page component={MarketingHome} />} />
        <Route element={<Shell />}>
          {screens
            .filter(
              (s) =>
                !s.route.startsWith("/app/inbox") &&
                !s.route.startsWith("/m/inbox") &&
                (s.route.startsWith("/app/") ||
                  s.route.startsWith("/m/") ||
                  s.route.startsWith("/catalog/")),
            )
            .map((s) => {
              const C = componentMap[s.component] || StateScreen;
              return (
                <Route
                  key={s.route}
                  path={s.route}
                  element={<Page component={C} />}
                />
              );
            })}
          <Route
            path="/app/inbox/conversation"
            element={<Navigate to="/app/overview" replace />}
          />
          <Route
            path="/app/inbox/reply"
            element={<Navigate to="/app/overview" replace />}
          />
          <Route path="*" element={<Navigate to="/app/overview" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
