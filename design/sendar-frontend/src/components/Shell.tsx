import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  ChevronDown,
  CircleHelp,
  Contact,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { screens } from "../data/screens";
import { profileInitials } from "../lib/profile";
import "./mobile-shell.css";

const nav = [
  ["Overview", "/app/overview", LayoutDashboard],
  ["Contacts", "/app/contacts", Contact],
  ["Drafts", "/app/drafts", FileText],
  ["Connected accounts", "/app/accounts", Users],
  ["Sending", "/app/sending", Bot],
  ["Analytics", "/app/analytics", BarChart3],
  ["Notifications", "/app/notifications", Bell],
  ["Settings", "/app/settings/profile", Settings],
] as const;

const mobileNav = [
  ["Overview", "/m/overview", LayoutDashboard],
  ["Contacts", "/m/contacts", Contact],
  ["More", "/m/more", MoreHorizontal],
] as const;

const mobileMore = [
  ["Drafts", "/m/drafts", FileText],
  ["Connected accounts", "/m/accounts", Users],
  ["Sending", "/m/sending", Bot],
  ["Analytics", "/m/analytics", BarChart3],
  ["Notifications", "/m/notifications", Bell],
  ["Settings", "/m/settings", Settings],
] as const;

type OwnerProfile = { name: string; email: string; avatarUrl: string };
function OwnerAvatar({
  src,
  name,
  email,
  className = "",
}: {
  src: string;
  name: string;
  email: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? (
    <img
      className={"owner-avatar " + className}
      src={src}
      alt={`${name || email || "Your"} profile photo`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className={"avatar avatar-blue " + className} aria-hidden="true">
      {profileInitials(name, email)}
    </span>
  );
}

export function LogoutAction({
  mobile = false,
  profile = false,
}: {
  mobile?: boolean;
  profile?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function logout() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      // The customer auth contract is /api/auth/signout.  Keep the request
      // same-origin and JSON-shaped so the production middleware accepts it.
      const response = await fetch("/api/auth/signout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(
          typeof result.error === "string"
            ? result.error
            : "Could not sign out. Try again.",
        );
      window.location.replace("/login");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not sign out. Try again.",
      );
      setBusy(false);
    }
  }
  return (
    <div className={mobile ? "logout-action mobile" : "logout-action"}>
      <button
        className={profile ? "btn secondary" : undefined}
        type="button"
        onClick={() => void logout()}
        disabled={busy}
      >
        <LogOut size={17} />
        <span>{busy ? "Signing out…" : "Log out"}</span>
      </button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}

function MobileShell({
  current,
  isDark,
  profile,
  workspaceName,
  onToggleTheme,
}: {
  current: string;
  isDark: boolean;
  profile: OwnerProfile;
  workspaceName: string;
  onToggleTheme: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const active = mobileNav.some(([label]) => label === current)
    ? current
    : "More";

  return (
    <div
      className={isDark ? "app dark mobile-app-shell" : "app mobile-app-shell"}
    >
      <div className="mobile-status-bar" aria-label="Device status">
        <span>9:41</span>
        <span aria-hidden="true">••• ▰</span>
      </div>
      <header className="mobile-app-header">
        <Link
          className="mobile-workspace"
          to="/m/overview"
          aria-label="Forma studio workspace home"
        >
          <img src="/assets/sendar-logo.jpg" alt="" />
          <span>{workspaceName}</span>
        </Link>
        <div className="mobile-header-actions">
          <Link
            className="profile-avatar-link"
            to="/m/settings/profile"
            aria-label="Open profile settings"
          >
            <OwnerAvatar
              src={profile.avatarUrl}
              name={profile.name}
              email={profile.email}
            />
          </Link>
          <Link
            className="icon-btn"
            to="/m/notifications"
            aria-label="Notifications"
          >
            <Bell size={18} />
          </Link>
          <button
            className="icon-btn"
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label={
              menuOpen ? "Close navigation menu" : "Open navigation menu"
            }
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>

      {menuOpen && (
        <>
          <button
            className="mobile-menu-scrim"
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMenuOpen(false)}
          />
          <nav className="mobile-more-menu" aria-label="More workspace pages">
            {mobileMore.map(([label, path, Icon]) => (
              <NavLink key={path} to={path} onClick={() => setMenuOpen(false)}>
                <Icon size={18} />
                <span>{label}</span>
              </NavLink>
            ))}
            <button type="button" onClick={onToggleTheme}>
              {isDark ? <Sun size={18} /> : <Moon size={18} />}
              <span>{isDark ? "Light appearance" : "Dark appearance"}</span>
            </button>
            <LogoutAction mobile />
          </nav>
        </>
      )}

      <main className="mobile-main">
        <div className="page-wrap">
          <Outlet />
        </div>
      </main>

      <nav className="mobile-bottom-nav" aria-label="Primary navigation">
        {mobileNav.map(([label, path, Icon]) => (
          <Link
            className={
              active === label ? "mobile-nav-item active" : "mobile-nav-item"
            }
            key={path}
            to={path}
            aria-current={active === label ? "page" : undefined}
          >
            <Icon size={19} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function Shell() {
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [profile, setProfile] = useState<OwnerProfile>({
    name: "",
    email: "",
    avatarUrl: "",
  });
  const [workspaceName, setWorkspaceName] = useState("Workspace");
  const [mailboxCount, setMailboxCount] = useState<number | null>(null);
  const loc = useLocation();
  const screen = screens.find((item) => item.route === loc.pathname);
  const parts = screen?.name.split(" / ") || [];
  const frameArea = parts[1] === "Prototype" ? parts[2] : parts[1];
  const current =
    nav.find((item) => loc.pathname.startsWith(item[1]))?.[0] ||
    frameArea ||
    "Overview";
  const isDark =
    dark ||
    loc.pathname.endsWith("/dark") ||
    screen?.name.toLowerCase().includes("dark mode") === true;

  useEffect(() => {
    let active = true;
    const apply = (value: Partial<OwnerProfile>) =>
      setProfile((current) => ({ ...current, ...value }));
    const load = async () => {
      try {
        const response = await fetch("/api/auth/session", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (response.ok) {
          const data = await response.json(),
            user = data?.user || {};
          if (active) {
            apply({
              name: typeof user.name === "string" ? user.name : "",
              email: typeof user.email === "string" ? user.email : "",
              avatarUrl: typeof user.photoUrl === "string" ? user.photoUrl : "",
            });
            if (
              typeof data?.workspace?.name === "string" &&
              data.workspace.name.trim()
            )
              setWorkspaceName(data.workspace.name.trim());
          }
          return;
        }
      } catch {}
      try {
        const response = await fetch("/api/state", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!response.ok) return;
        const data = await response.json();
        if (active) {
          apply({
            name:
              typeof data.viewerName === "string"
                ? data.viewerName
                : typeof data.profileName === "string"
                  ? data.profileName
                  : "",
            email: typeof data.viewerEmail === "string" ? data.viewerEmail : "",
            avatarUrl:
              typeof data.viewerAvatarUrl === "string"
                ? data.viewerAvatarUrl
                : "",
          });
          if (
            typeof data.workspaceName === "string" &&
            data.workspaceName.trim()
          )
            setWorkspaceName(data.workspaceName.trim());
        }
      } catch {}
    };
    const updated = (event: Event) => {
      const detail = (event as CustomEvent<Partial<OwnerProfile>>).detail;
      if (detail && active) apply(detail);
    };
    window.addEventListener("sendar:profile-updated", updated);
    void load();
    void fetch("/api/accounts", {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then((response) =>
        response.ok
          ? response.json()
          : Promise.reject(new Error("Mailbox status unavailable")),
      )
      .then((data) => {
        if (active)
          setMailboxCount(
            Array.isArray(data.accounts)
              ? data.accounts.filter(
                  (account: any) => account.hasCredentials && !account.paused,
                ).length
              : 0,
          );
      })
      .catch(() => {
        if (active) setMailboxCount(null);
      });
    return () => {
      active = false;
      window.removeEventListener("sendar:profile-updated", updated);
    };
  }, []);

  if (
    (screen?.mode === "mobile" || loc.pathname.startsWith("/m/")) &&
    !loc.pathname.startsWith("/mobile/")
  ) {
    return (
      <MobileShell
        current={current}
        isDark={isDark}
        profile={profile}
        workspaceName={workspaceName}
        onToggleTheme={() => setDark(!dark)}
      />
    );
  }

  return (
    <div className={isDark ? "app dark" : "app"}>
      <aside className={open ? "sidebar open" : "sidebar"}>
        <div className="brand">
          <span className="brand-mark">
            <img src="/assets/sendar-logo.jpg" alt="" />
          </span>
          <b>Sendar</b>
          <button
            className="icon-btn mobile-only"
            onClick={() => setOpen(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>
        <button className="workspace">
          <span>
            <b>{workspaceName}</b>
            <small>Workspace</small>
          </span>
          <ChevronDown size={16} />
        </button>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(([label, path, Icon]) => (
            <NavLink
              key={path}
              to={path}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                "nav-item " +
                (isActive ||
                (loc.pathname.startsWith("/catalog/") && current === label)
                  ? "active"
                  : "")
              }
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="health-card">
          <ShieldCheck size={18} />
          <b>Workspace status</b>
          <span>
            {mailboxCount === null
              ? "Mailbox status unavailable"
              : `${mailboxCount} connected mailbox${mailboxCount === 1 ? "" : "es"}`}
          </span>
          <div className="health-line">
            <i />
          </div>
        </div>
        <div className="sidebar-bottom">
          <a>
            <CircleHelp size={18} /> Help &amp; support
          </a>
          <Link
            className="profile"
            to="/app/settings/profile"
            aria-label="Open profile settings"
          >
            <OwnerAvatar
              src={profile.avatarUrl}
              name={profile.name}
              email={profile.email}
            />
            <span>
              <b>{profile.name || "Your profile"}</b>
              <small>{profile.email || "Profile settings"}</small>
            </span>
            <ChevronDown size={16} />
          </Link>
          <LogoutAction />
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button
            className="icon-btn mobile-only"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <div className="crumb">
            Workspace <span>/</span> <b>{current}</b>
          </div>
          <div className="top-actions">
            <label className="searchbox">
              <Search size={16} />
              <input placeholder="Search anything..." />
              <kbd>⌘ K</kbd>
            </label>
            <button
              className="icon-btn"
              onClick={() => setDark(!dark)}
              title="Toggle theme"
              aria-label="Toggle theme"
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <Link
              className="icon-btn notification"
              to="/app/notifications"
              title="Notifications"
              aria-label="Open notifications"
            >
              <Bell size={18} />
              <i />
            </Link>
            <Link
              className="profile-avatar-link"
              to="/app/settings/profile"
              aria-label="Open profile settings"
            >
              <OwnerAvatar
                src={profile.avatarUrl}
                name={profile.name}
                email={profile.email}
              />
            </Link>
          </div>
        </header>
        <div className="page-wrap">
          <Outlet />
        </div>
      </main>
      {open && (
        <button
          className="scrim"
          onClick={() => setOpen(false)}
          aria-label="Close menu"
        />
      )}
    </div>
  );
}
