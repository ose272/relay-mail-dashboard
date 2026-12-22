import "./overview.css";
import "./state-screen.css";
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Bell,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Download,
  Upload,
  Filter,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Users,
  Mail,
  Inbox,
  AlertCircle,
  CheckCircle2,
  Pause,
  Play,
  Trash2,
  X,
  Eye,
  MousePointerClick,
} from "lucide-react";
import { screens, workspacePrefix } from "../data/screens";
import { FollowUpPanel } from "./FollowUpPanel";
import { syncMailboxAccount } from "../lib/sync";
import { profileInitials } from "../lib/profile";
import { LogoutAction } from "../components/Shell";
import { loadManualQueue } from "./manualQueue";
import { ManualContactList, readMode, rememberMode } from "./ManualContactList";

async function appApi(path: string, body?: unknown) {
  const method = body === undefined ? "GET" : "POST";
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch("/api/" + path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers:
          body === undefined ? {} : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) return data;
      if (
        method === "GET" &&
        [502, 503, 504].includes(response.status) &&
        attempt < 2
      ) {
        await new Promise((resolve) =>
          setTimeout(resolve, 250 * (attempt + 1)),
        );
        continue;
      }
      throw new Error(
        typeof data.error === "string"
          ? data.error
          : "Workspace request failed.",
      );
    } catch (error) {
      lastError = error;
      if (method !== "GET" || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Workspace request failed.");
}
function Header({
  eyebrow,
  title,
  desc,
  action,
  actionLabel,
}: {
  eyebrow?: string;
  title: string;
  desc?: string;
  action?: () => void;
  actionLabel?: string;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow || "WORKSPACE"}</div>
        <h1>{title}</h1>
        {desc && <p>{desc}</p>}
      </div>
      {actionLabel && (
        <button className="btn primary" onClick={action}>
          <Plus size={16} />
          {actionLabel}
        </button>
      )}
    </div>
  );
}
function Metric({
  label,
  value,
  change,
  icon: Icon,
  negative = false,
  showTrend = false,
}: {
  label: string;
  value: string;
  change: string;
  icon: any;
  negative?: boolean;
  showTrend?: boolean;
}) {
  return (
    <div className="metric card">
      <div className="metric-top">
        <span>{label}</span>
        <span className="metric-icon">
          <Icon size={17} />
        </span>
      </div>
      <div className="metric-value">{value}</div>
      <div className={negative ? "metric-change down" : "metric-change"}>
        {showTrend &&
          (negative ? <ArrowDown size={13} /> : <ArrowUp size={13} />)}{" "}
        {change} {showTrend && <span>vs last month</span>}
      </div>
    </div>
  );
}
type ActivityDay = { day: string; received: number; replies: number };
function ActivityChart({ range }: { range: number }) {
  const [days, setDays] = useState<ActivityDay[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [hover, setHover] = useState<{
      index: number;
      series: "received" | "replies";
    } | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetch("/api/analytics/activity?days=" + range, {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(
            result.error || "Activity chart could not be loaded.",
          );
        if (!Array.isArray(result.days))
          throw new Error("Activity data is unavailable.");
        if (active)
          setDays(
            result.days.map((item: any) => ({
              day: String(item.day),
              received: Number(item.received || 0),
              replies: Number(item.replies || 0),
            })),
          );
      })
      .catch((e) => {
        if (active)
          setError(
            e instanceof Error
              ? e.message
              : "Activity chart could not be loaded.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range]);
  const width = 720,
    height = 220,
    left = 2,
    right = 718,
    top = 10,
    bottom = 188,
    maxValue = Math.max(
      10,
      ...days.flatMap((day) => [day.received, day.replies]),
    ),
    scale = Math.ceil(maxValue / 10) * 10;
  const point = (index: number, value: number) => ({
    x:
      days.length <= 1
        ? (left + right) / 2
        : left + (index * (right - left)) / (days.length - 1),
    y: bottom - (value / scale) * (bottom - top),
  });
  const pathFor = (key: "received" | "replies") =>
    days
      .map((day, index) => {
        const p = point(index, day[key]);
        return `${index ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      })
      .join(" ");
  const active =
    hover && days[hover.index]
      ? {
          ...point(hover.index, days[hover.index][hover.series]),
          ...days[hover.index],
          series: hover.series,
        }
      : null;
  const labels = days.length
    ? [
        days[0].day,
        days[Math.floor((days.length - 1) / 2)].day,
        days.at(-1)!.day,
      ]
    : [];
  if (loading)
    return (
      <div className="overview-chart-state" role="status">
        Loading workspace activity…
      </div>
    );
  if (error)
    return (
      <div className="overview-chart-state" role="alert">
        {error}
      </div>
    );
  return (
    <div
      className="overview-chart"
      aria-label={`Workspace email activity for the last ${range} days`}
    >
      <div className="overview-y-labels">
        {[
          scale,
          Math.round(scale * 0.75),
          Math.round(scale * 0.5),
          Math.round(scale * 0.25),
          0,
        ].map((value, index) => (
          <span key={index}>{value}</span>
        ))}
      </div>
      <div className="overview-plot">
        <div className="overview-gridlines">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label="Interactive daily inbound and outbound mail chart"
        >
          <path
            d={pathFor("received")}
            fill="none"
            stroke="#3158ed"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d={pathFor("replies")}
            fill="none"
            stroke="#9e8ae9"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {days.map((day, index) => {
            const p = point(index, day.received);
            return (
              <circle
                key={"r" + day.day}
                cx={p.x}
                cy={p.y}
                r="9"
                fill="transparent"
                tabIndex={0}
                aria-label={`${day.day}: ${day.received} received`}
                onPointerEnter={() => setHover({ index, series: "received" })}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover({ index, series: "received" })}
                onBlur={() => setHover(null)}
              />
            );
          })}
          {days.map((day, index) => {
            const p = point(index, day.replies);
            return (
              <circle
                key={"p" + day.day}
                cx={p.x}
                cy={p.y}
                r="9"
                fill="transparent"
                tabIndex={0}
                aria-label={`${day.day}: ${day.replies} sent`}
                onPointerEnter={() => setHover({ index, series: "replies" })}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover({ index, series: "replies" })}
                onBlur={() => setHover(null)}
              />
            );
          })}
          {active && (
            <circle
              cx={active.x}
              cy={active.y}
              r="5"
              fill={active.series === "received" ? "#3158ed" : "#9e8ae9"}
              stroke="white"
              strokeWidth="2"
            />
          )}
        </svg>
        {active && (
          <div
            className="activity-tooltip"
            style={{
              left: `${Math.min(88, Math.max(3, (active.x / width) * 100))}%`,
              top: `${Math.max(0, (active.y / height) * 100 - 15)}%`,
            }}
            role="status"
          >
            <b>{active.day}</b>
            <span>
              {active.series === "received" ? "Received" : "Sent"}:{" "}
              {active[active.series]}
            </span>
          </div>
        )}
        <div className="overview-x-labels">
          {labels.map((day, index) => (
            <span key={index}>
              {new Date(day + "T00:00:00Z").toLocaleDateString("en", {
                month: "short",
                day: "numeric",
                timeZone: "UTC",
              })}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
export function OverviewPage() {
  const loc = useLocation();
  const navigate = useNavigate();
  const root = workspacePrefix(loc.pathname);
  const [activityRange, setActivityRange] = useState(30);
  const [state, setState] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    appApi("state")
      .then((value) => {
        if (live) setState(value);
      })
      .catch((reason) => {
        if (live)
          setError(
            reason instanceof Error
              ? reason.message
              : "Workspace data could not be loaded.",
          );
      });
    return () => {
      live = false;
    };
  }, []);
  const accounts = state?.accounts || [],
    threads = state?.threads || [],
    campaigns = state?.campaigns || [],
    leads = Number(state?.leadCounts?.active || 0),
    sent = campaigns.reduce(
      (sum: number, item: any) => sum + Number(item.sent || 0),
      0,
    ),
    unread = Number(
      state?.unreadThreadCount ??
        state?.threadCounts?.unread ??
        threads.filter((item: any) => item.unread && !item.archived).length,
    ),
    threadCount = Number(
      state?.threadCount ?? state?.threadCounts?.total ?? threads.length,
    ),
    healthIssues = accounts.filter(
      (account: any) =>
        account.healthStatus && account.healthStatus !== "Healthy",
    ).length,
    used = accounts.reduce(
      (sum: number, item: any) => sum + Number(item.used || 0),
      0,
    ),
    capacity = accounts.reduce(
      (sum: number, item: any) => sum + Number(item.cap || 0),
      0,
    ),
    recent = threads
      .filter((item: any) => !item.archived)
      .sort((a: any, b: any) =>
        String(b.messages?.[0]?.time || "").localeCompare(
          String(a.messages?.[0]?.time || ""),
        ),
      )
      .slice(0, 3);
  return (
    <div className="overview-page">
      <Header
        title="Your workspace, at a glance"
        desc="A clear view of your conversations, connected mailboxes, and sending activity."
        actionLabel="Connect mailbox"
        action={() => navigate(root + "/accounts/add")}
      />
      <div className="overview-controls">
        <span className="overview-status">
          <i />
          {error
            ? "Workspace data unavailable"
            : accounts.some(
                  (account: any) =>
                    account.healthStatus && account.healthStatus !== "Healthy",
                )
              ? "Mailbox attention needed"
              : "Live workspace data"}
        </span>
        <span className="select-btn">
          <CalendarDays size={14} />
          Live workspace totals
        </span>
        <button
          className="select-btn"
          onClick={() =>
            void appApi("state")
              .then(setState)
              .catch((reason) => setError(reason.message))
          }
        >
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      <section className="overview-stat-grid" aria-label="Workspace summary">
        <article className="card overview-stat">
          <span>Connected mailboxes</span>
          <strong>{accounts.length}</strong>
          <small>
            {
              accounts.filter(
                (item: any) =>
                  item.hasCredentials && item.connection === "Connected",
              ).length
            }{" "}
            verified and connected
          </small>
        </article>
        <article className="card overview-stat">
          <span>Synced conversations</span>
          <strong>{threadCount.toLocaleString()}</strong>
          <small>{unread.toLocaleString()} unread</small>
        </article>
        <article className="card overview-stat">
          <span>Confirmed campaign sends</span>
          <strong>{sent.toLocaleString()}</strong>
          <small>Across this workspace</small>
        </article>
        <article className="card overview-stat">
          <span>Active contacts</span>
          <strong>{leads.toLocaleString()}</strong>
          <small>Imported into this workspace</small>
        </article>
      </section>
      <div className="overview-main-grid">
        <section className="card overview-panel overview-activity">
          <div className="overview-panel-head">
            <div>
              <h2>Conversation activity</h2>
              <p>
                Inbound and outbound messages recorded from connected mailboxes
              </p>
            </div>
            <select
              className="select-btn"
              aria-label="Activity chart date range"
              value={activityRange}
              onChange={(event) => setActivityRange(Number(event.target.value))}
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </div>
          <div className="overview-legend">
            <span>
              <i className="received" />
              Received
            </span>
            <span>
              <i className="replies" />
              Sent
            </span>
          </div>
          <ActivityChart range={activityRange} />
        </section>
        <div className="overview-aside">
          <section className="card overview-panel attention-card">
            <div className="overview-panel-head">
              <div>
                <h2>Needs attention</h2>
                <p>Mailbox status from the latest checks</p>
              </div>
              <span className="attention-count">
                {
                  accounts.filter(
                    (item: any) =>
                      item.healthStatus && item.healthStatus !== "Healthy",
                  ).length
                }
              </span>
            </div>
            {accounts.some(
              (item: any) =>
                item.healthStatus && item.healthStatus !== "Healthy",
            ) ? (
              <div className="attention-item">
                <span className="attention-icon">
                  <RefreshCw size={17} />
                </span>
                <div>
                  <b>
                    {
                      accounts.filter(
                        (item: any) =>
                          item.healthStatus && item.healthStatus !== "Healthy",
                      ).length
                    }{" "}
                    mailbox(es) need attention
                  </b>
                  <p>
                    {accounts.find(
                      (item: any) =>
                        item.healthStatus && item.healthStatus !== "Healthy",
                    )?.healthMessage ||
                      "Review connection health and credentials."}
                  </p>
                  <Link to={root + "/accounts"}>
                    Review accounts <ArrowUpRight size={13} />
                  </Link>
                </div>
              </div>
            ) : (
              <p className="overview-empty-note">
                No reported mailbox health issues.
              </p>
            )}
          </section>
          <section className="card overview-panel capacity-card">
            <div className="overview-panel-head">
              <div>
                <h2>Daily capacity</h2>
                <p>Sending usage across mailboxes</p>
              </div>
              <Link to={root + "/accounts"}>
                View accounts <ArrowUpRight size={13} />
              </Link>
            </div>
            <div className="capacity-total">
              <strong>{used.toLocaleString()}</strong>
              <span>of {capacity.toLocaleString()} messages per day</span>
            </div>
            <div className="capacity-track">
              <i
                style={{
                  width: `${capacity ? Math.min(100, (used / capacity) * 100) : 0}%`,
                }}
              />
            </div>
            <small className="capacity-caption">
              {Math.max(0, capacity - used).toLocaleString()} capacity remaining
            </small>
          </section>
        </div>
      </div>
      <div className="overview-lower-grid">
        <section className="card overview-panel">
          <div className="overview-panel-head">
            <div>
              <h2>Recent replies</h2>
              <p>Latest conversations from your mailboxes</p>
            </div>
            <Link to={root + "/inbox"}>
              Open inbox <ArrowUpRight size={13} />
            </Link>
          </div>
          <div className="overview-replies">
            {recent.length ? (
              recent.map((thread: any) => (
                <Link
                  key={thread.id}
                  to={
                    root +
                    "/inbox/conversation?thread=" +
                    encodeURIComponent(thread.id)
                  }
                >
                  <span className="avatar avatar-blue">
                    {profileInitials(thread.name, thread.email)}
                  </span>
                  <span>
                    <b>{thread.name || thread.email}</b>
                    <small>
                      {thread.subject || "No subject"} · {thread.email}
                    </small>
                  </span>
                  <time>
                    {thread.messages?.[0]?.time
                      ? new Date(thread.messages[0].time).toLocaleTimeString(
                          "en",
                          { hour: "2-digit", minute: "2-digit" },
                        )
                      : ""}
                  </time>
                </Link>
              ))
            ) : (
              <p className="overview-empty-note">
                No conversations are available yet.
              </p>
            )}
          </div>
        </section>
        <section className="card overview-panel overview-health">
          <div className="overview-panel-head">
            <div>
              <h2>Account health</h2>
              <p>Status of connected mailboxes</p>
            </div>
            <Link to={root + "/accounts"}>
              View all <ArrowUpRight size={13} />
            </Link>
          </div>
          {accounts.length ? (
            accounts.map((account: any) => (
              <div className="health-account" key={account.id}>
                <span
                  className={
                    "health-indicator " +
                    (account.healthStatus === "Healthy" ? "healthy" : "warning")
                  }
                />
                <span>{account.email}</span>
                <b
                  className={
                    account.healthStatus === "Healthy"
                      ? "healthy-text"
                      : "warning-text"
                  }
                >
                  {account.healthStatus || account.connection || "Unknown"}
                </b>
              </div>
            ))
          ) : (
            <p className="overview-empty-note">No connected mailboxes.</p>
          )}
        </section>
      </div>
      <section
        className="overview-bottom-stats"
        aria-label="Engagement summary"
      >
        <article className="card overview-stat">
          <span>Contacts</span>
          <strong>{leads.toLocaleString()}</strong>
          <small>Active workspace contacts</small>
        </article>
        <article className="card overview-stat">
          <span>Unread conversations</span>
          <strong>{unread.toLocaleString()}</strong>
          <small>From synced mailboxes</small>
        </article>
        <article className="card overview-stat">
          <span>Mailboxes needing attention</span>
          <strong>{healthIssues.toLocaleString()}</strong>
          <small>Based on saved connection health</small>
        </article>
        <article className="card overview-stat">
          <span>Campaigns</span>
          <strong>{campaigns.length.toLocaleString()}</strong>
          <small>Recorded in this workspace</small>
        </article>
      </section>
    </div>
  );
}
function CampaignDeliveryReview({ campaignId }: { campaignId: string }) {
  const [deliveries, setDeliveries] = useState<
    | {
        id: string;
        recipient: string;
        sender: string;
        started_at: string | null;
        last_error: string | null;
      }[]
    | null
  >(null);
  const [error, setError] = useState(""),
    [open, setOpen] = useState(false),
    [loading, setLoading] = useState(false);
  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setLoading(true);
    setError("");
    try {
      const data = await appApi("campaign/uncertain", { campaignId });
      setDeliveries(Array.isArray(data.deliveries) ? data.deliveries : []);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not load the unconfirmed deliveries.",
      );
    } finally {
      setLoading(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        className="btn secondary"
        aria-expanded={open}
        onClick={() => void toggle()}
      >
        {open ? "Hide delivery review" : "Review deliveries"}
      </button>
      {open && (
        <div className="campaign-resume-hint">
          <p>
            Check Gmail Sent in the listed mailbox for each recipient and send
            time.
          </p>
          {loading ? (
            <p role="status">Loading unconfirmed deliveries…</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : deliveries?.length ? (
            <ul>
              {deliveries.map((item) => (
                <li key={item.id}>
                  <b>{item.recipient}</b>
                  <br />
                  {item.sender}
                  {item.started_at
                    ? " · " + new Date(item.started_at).toLocaleString()
                    : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p>No unconfirmed deliveries remain.</p>
          )}
        </div>
      )}
    </div>
  );
}

function CampaignTable({
  campaigns,
  onResume,
  onPause,
  onStop,
  resumingId = "",
  pausingId = "",
  stoppingId = "",
}: {
  campaigns: any[];
  onResume?: (campaign: any) => void;
  onPause?: (campaign: any) => void;
  onStop?: (campaign: any) => void;
  resumingId?: string;
  pausingId?: string;
  stoppingId?: string;
}) {
  const [confirmStopId, setConfirmStopId] = useState("");
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>CAMPAIGN</th>
            <th>TYPE</th>
            <th>STATUS</th>
            <th>CONFIRMED SENT</th>
            <th>PENDING</th>
            <th>FAILED</th>
            <th>DATE</th>
            <th>ACTION</th>
          </tr>
        </thead>
        <tbody>
          {!campaigns.length && (
            <tr>
              <td colSpan={8}>
                <div className="empty-state" role="status">
                  <b>No campaigns yet</b>
                  <span>Choose a saved list above to prepare your first campaign.</span>
                </div>
              </td>
            </tr>
          )}
          {campaigns.map((campaign: any) => {
            const running = ["Sending", "Scheduled"].includes(campaign.status),
              canPause =
                campaign.sendKind !== "follow-up" &&
                running &&
                Number(campaign.pending || 0) > 0,
              canResume =
                campaign.sendKind !== "follow-up" &&
                !running &&
                ["User paused", "Paused", "Needs review"].includes(
                  campaign.status,
                ) &&
                Number(campaign.pending || 0) > 0,
              hasUncertainty =
                Number(campaign.uncertain || 0) > 0 ||
                Number(campaign.inFlight || 0) > 0,
              canStop =
                onStop &&
                !["Complete", "Cancelled"].includes(campaign.status) &&
                (Number(campaign.pending || 0) > 0 ||
                  Number(campaign.inFlight || 0) > 0 ||
                  Number(campaign.uncertain || 0) > 0 ||
                  campaign.status === "Preparing"),
              busy =
                resumingId === campaign.id ||
                pausingId === campaign.id ||
                stoppingId === campaign.id;
            return (
              <tr key={campaign.id}>
                <td>
                  <b>{campaign.name}</b>
                </td>
                <td>
                  {campaign.sendKind === "follow-up" ? "Follow-up" : "Initial"}
                </td>
                <td>
                  <span
                    className={
                      "pill " +
                      String(campaign.status).toLowerCase().replaceAll(" ", "-")
                    }
                  >
                    {campaign.status === "Complete" &&
                    Number(campaign.uncertain) > 0
                      ? "Complete · Needs review"
                      : campaign.status === "Complete" &&
                          Number(campaign.failed) > 0
                        ? "Complete with failures"
                        : campaign.status}
                  </span>
                  {["Complete", "Needs review"].includes(campaign.status) &&
                    Number(campaign.uncertain) > 0 && (
                      <small className="campaign-resume-hint">
                        {Number(campaign.uncertain).toLocaleString()}{" "}
                        unconfirmed · Check Gmail Sent
                      </small>
                    )}
                </td>
                <td>{Number(campaign.sent || 0).toLocaleString()}</td>
                <td>{Number(campaign.pending || 0).toLocaleString()}</td>
                <td>{Number(campaign.failed || 0).toLocaleString()}</td>
                <td>
                  {campaign.created
                    ? new Date(campaign.created).toLocaleDateString("en", {
                        timeZone: "Africa/Lagos",
                      })
                    : "—"}
                </td>
                <td className="campaign-actions">
                  {Number(campaign.uncertain) > 0 && (
                    <CampaignDeliveryReview campaignId={campaign.id} />
                  )}
                  {canPause && onPause && (
                    <button
                      type="button"
                      className="btn secondary campaign-resume-button"
                      disabled={busy}
                      title="Pause further queued deliveries. In-progress deliveries will finish."
                      onClick={() => onPause(campaign)}
                    >
                      <Pause size={14} />
                      {pausingId === campaign.id ? "Pausing…" : "Pause"}
                    </button>
                  )}
                  {canResume && onResume && (
                    <>
                      <button
                        type="button"
                        className="btn secondary campaign-resume-button"
                        disabled={busy}
                        title="Resume queued deliveries; uncertain deliveries will remain on hold and will not be resent."
                        onClick={() => onResume(campaign)}
                      >
                        <Play size={14} />
                        {resumingId === campaign.id ? "Resuming…" : "Resume"}
                      </button>
                      {hasUncertainty && (
                        <small className="campaign-resume-hint">
                          Uncertain sends stay on hold; only queued deliveries
                          resume.
                        </small>
                      )}
                    </>
                  )}
                  {canStop && confirmStopId !== campaign.id && (
                    <button
                      type="button"
                      className="btn secondary campaign-resume-button"
                      disabled={busy}
                      title="Stop this campaign and remove its queued deliveries."
                      onClick={() => setConfirmStopId(campaign.id)}
                    >
                      <X size={14} />
                      Stop
                    </button>
                  )}
                  {canStop && confirmStopId === campaign.id && (
                    <div
                      className="campaign-stop-confirm"
                      role="alertdialog"
                      aria-label="Confirm stopping campaign"
                    >
                      <small>
                        Queued sends will be removed. In-progress emails may
                        finish.
                      </small>
                      <button
                        type="button"
                        className="btn secondary campaign-resume-button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmStopId("");
                          onStop?.(campaign);
                        }}
                      >
                        {stoppingId === campaign.id
                          ? "Stopping…"
                          : "Confirm stop"}
                      </button>
                      <button
                        type="button"
                        className="btn secondary campaign-stop-cancel"
                        disabled={busy}
                        onClick={() => setConfirmStopId("")}
                      >
                        Keep campaign
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!campaigns.length && (
        <p className="overview-empty-note">
          No campaigns have been recorded in this workspace.
        </p>
      )}
    </div>
  );
}
function CampaignSendProgress({
  campaign,
  updatedAt,
}: {
  campaign: any;
  updatedAt: number;
}) {
  const total = Math.max(0, Number(campaign.plannedSends || 0)),
    sent = Number(campaign.sent || 0),
    queued = Math.max(0, Number(campaign.pending || 0)),
    sending = Number(campaign.inFlight || 0),
    uncertain = Number(campaign.uncertain || 0),
    failed = Number(campaign.failed || 0),
    cancelled = Number(campaign.cancelled || 0),
    handled = Math.min(total, sent + uncertain + failed + cancelled + sending),
    percent = total ? Math.min(100, Math.round((handled / total) * 100)) : 0,
    unavailable = Number(campaign.unavailable || 0),
    ready = Number(campaign.ready || 0),
    quotaWait =
      campaign.nextSendAt && Date.parse(campaign.nextSendAt) > Date.now(),
    nextSendLabel = quotaWait
      ? new Date(campaign.nextSendAt).toLocaleString("en", {
          timeZone: "Africa/Lagos",
          weekday: "short",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "";
  const waitLabels: Record<string, string> = {
    "Rolling sender capacity": "Waiting for mailbox sending capacity",
    "Provider cooldown": "Waiting for Gmail cooldown",
    "Gmail rate limit": "Waiting for Gmail cooldown",
    "Shared sender cooldown": "Waiting for sender cooldown",
    "Sender in use by Relay Mail": "Waiting for the shared mailbox",
    "Mailbox unavailable or paused":
      "Waiting for the mailbox to become available",
  };
  const width = (value: number) =>
    total ? `${Math.min(100, (value / total) * 100)}%` : "0%";
  return (
    <section
      className="campaign-progress card"
      aria-label="Campaign sending progress"
    >
      <div className="campaign-progress-heading">
        <b>
          {unavailable === queued &&
          queued > 0 &&
          campaign.status !== "User paused"
            ? "Waiting for connected mailboxes"
            : quotaWait && !ready
              ? waitLabels[campaign.waitReason] || "Waiting for scheduled retry"
              : campaign.status === "User paused"
                ? "Campaign paused"
                : campaign.status === "Needs review"
                  ? "Campaign needs review"
                  : campaign.status === "Preparing"
                    ? "Preparing campaign"
                    : "Campaign sending progress"}
        </b>
        <span>{`${sent.toLocaleString()} confirmed sent · ${queued.toLocaleString()} queued · ${sending.toLocaleString()} in progress`}</span>
      </div>
      {campaign.status !== "User paused" &&
        (unavailable > 0 || ready > 0 || quotaWait) && (
          <div className="campaign-send-progress-foot">
            <span>
              {unavailable > 0 &&
                unavailable.toLocaleString() +
                  " queued for paused or disconnected mailboxes"}
              {unavailable > 0 && ready > 0 && " · "}
              {ready > 0 &&
                ready.toLocaleString() + " eligible for the scheduler"}
            </span>
            {quotaWait && (
              <span>Next scheduled retry {nextSendLabel} (Lagos time)</span>
            )}
          </div>
        )}
      <div
        className="campaign-send-progress-track"
        role="progressbar"
        aria-label="Campaign delivery progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={handled}
        aria-valuetext={`${sent} confirmed sent, ${queued} queued, ${sending} in progress, ${uncertain} uncertain, ${failed} failed`}
      >
        <i className="sent" style={{ width: width(sent) }} />
        <i className="sending" style={{ width: width(sending) }} />
        <i className="uncertain" style={{ width: width(uncertain) }} />
        <i className="failed" style={{ width: width(failed) }} />
        <i className="cancelled" style={{ width: width(cancelled) }} />
      </div>
      <div className="campaign-send-progress-foot">
        <span>
          {percent}% attempted · {total.toLocaleString()} planned
        </span>
        <span>
          {uncertain.toLocaleString()} need review
          {failed ? ` · ${failed.toLocaleString()} failed` : ""} · Live,
          refreshes every 2 seconds
          {updatedAt
            ? ` · ${new Date(updatedAt).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
            : ""}
        </span>
      </div>
    </section>
  );
}

function BounceBackPanel() {
  const [bounces, setBounces] = useState<any[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busyId, setBusyId] = useState(""),
    [bulkBusy, setBulkBusy] = useState(false),
    [notice, setNotice] = useState("");
  const refresh = async () => {
    const data = await appApi("state?view=overview");
    const next = Array.isArray(data.bounces) ? data.bounces : [];
    setBounces(next);
    setSelected((current) =>
      current.filter((id) =>
        next.some((item: any) => item.deliveryId === id && item.canMoveToTrash),
      ),
    );
  };
  useEffect(() => {
    let live = true;
    appApi("state?view=overview")
      .then((data) => {
        if (live) setBounces(Array.isArray(data.bounces) ? data.bounces : []);
      })
      .catch((e) => {
        if (live)
          setError(
            e instanceof Error
              ? e.message
              : "Bounce reports could not be loaded.",
          );
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  const eligible = bounces.filter((bounce) => bounce.canMoveToTrash),
    allSelected =
      eligible.length > 0 &&
      eligible.every((bounce) => selected.includes(bounce.deliveryId));
  function toggleSelected(id: string, checked: boolean) {
    setSelected((current) =>
      checked
        ? [...new Set([...current, id])]
        : current.filter((item) => item !== id),
    );
  }
  async function moveToTrash(bounce: any) {
    if (busyId || bulkBusy) return;
    setBusyId(bounce.deliveryId);
    setError("");
    setNotice("");
    try {
      await appApi("bounces/trash", { deliveryId: bounce.deliveryId });
      setBounces((current) =>
        current.filter((item) => item.deliveryId !== bounce.deliveryId),
      );
      setSelected((current) =>
        current.filter((id) => id !== bounce.deliveryId),
      );
      setNotice("Bounce report moved to Gmail Trash and cleared from Sendar.");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Bounce report could not be moved to Gmail Trash.",
      );
    } finally {
      setBusyId("");
    }
  }
  async function moveSelectedToTrash() {
    if (bulkBusy || busyId || !selected.length) return;
    setBulkBusy(true);
    setError("");
    setNotice("");
    let cleared = 0;
    const failed: string[] = [];
    for (const id of selected) {
      const bounce = bounces.find(
        (item) => item.deliveryId === id && item.canMoveToTrash,
      );
      if (!bounce) continue;
      try {
        await appApi("bounces/trash", { deliveryId: id });
        cleared++;
        setBounces((current) =>
          current.filter((item) => item.deliveryId !== id),
        );
      } catch {
        failed.push(id);
      }
    }
    setSelected(failed);
    setBulkBusy(false);
    if (failed.length) {
      setError(
        `${cleared} bounce ${cleared === 1 ? "notice was" : "notices were"} moved to Gmail Trash. ${failed.length} could not be cleared; they remain selected so you can retry.`,
      );
    } else
      setNotice(
        `${cleared} bounce ${cleared === 1 ? "notice" : "notices"} moved to Gmail Trash and cleared from Sendar.`,
      );
  }
  return (
    <section className="card panel">
      <div className="panel-head">
        <div>
          <h2>Bounce backs</h2>
          <p>
            Failed delivery notices from your connected mailboxes. Clearing
            moves the original notice to Gmail Trash.
          </p>
        </div>
        <button
          className="btn secondary"
          type="button"
          disabled={loading || busyId !== "" || bulkBusy}
          onClick={() =>
            void refresh().catch((e) =>
              setError(
                e instanceof Error
                  ? e.message
                  : "Bounce reports could not be loaded.",
              ),
            )
          }
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      {notice && (
        <p className="saved-note notice success" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Loading bounce reports…</p>
      ) : bounces.length ? (
        <>
          <div className="bounce-selection-toolbar">
            <label>
              <input
                type="checkbox"
                aria-label="Select all bounce backs that can be moved to Gmail Trash"
                checked={allSelected}
                disabled={!eligible.length || busyId !== "" || bulkBusy}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? eligible.map((bounce) => bounce.deliveryId)
                      : [],
                  )
                }
              />
              <span>Select all clearable ({eligible.length})</span>
            </label>
            <button
              className="btn secondary"
              type="button"
              disabled={!selected.length || busyId !== "" || bulkBusy}
              onClick={() => void moveSelectedToTrash()}
            >
              <Trash2 size={14} />
              {bulkBusy
                ? `Clearing ${selected.length} selected…`
                : `Move selected to Gmail Trash (${selected.length})`}
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th aria-label="Select bounce backs"></th>
                  <th>RECIPIENT</th>
                  <th>SENDER</th>
                  <th>CAMPAIGN</th>
                  <th>RECEIVED</th>
                  <th>DETAIL</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {bounces.map((bounce: any) => (
                  <tr key={bounce.deliveryId}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select bounce back for ${bounce.recipient}`}
                        checked={selected.includes(bounce.deliveryId)}
                        disabled={
                          !bounce.canMoveToTrash || busyId !== "" || bulkBusy
                        }
                        onChange={(event) =>
                          toggleSelected(
                            bounce.deliveryId,
                            event.target.checked,
                          )
                        }
                      />
                    </td>
                    <td>
                      <b>{bounce.recipientName || bounce.recipient}</b>
                      <small>{bounce.recipient}</small>
                    </td>
                    <td>{bounce.sender}</td>
                    <td>{bounce.campaignName}</td>
                    <td>
                      {bounce.receivedAt
                        ? new Date(bounce.receivedAt).toLocaleString("en", {
                            timeZone: "Africa/Lagos",
                          })
                        : "—"}
                    </td>
                    <td>
                      {String(bounce.code || "")
                        .replaceAll("_", ".")
                        .replace(/^DSN\./, "")}
                    </td>
                    <td>
                      {bounce.canMoveToTrash ? (
                        <button
                          className="btn secondary"
                          type="button"
                          disabled={busyId !== "" || bulkBusy}
                          onClick={() => void moveToTrash(bounce)}
                        >
                          <Trash2 size={14} />
                          {busyId === bounce.deliveryId
                            ? "Moving…"
                            : "Move to Gmail Trash"}
                        </button>
                      ) : (
                        <span title="This report lacks a safe reference to its original Gmail message.">
                          Not available
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="overview-empty-note">
          No bounce backs are recorded for this workspace.
        </p>
      )}
    </section>
  );
}
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty">
      <span>
        <Inbox size={25} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
type ContactRow = {
  id: string;
  name: string;
  email: string;
  store: string;
  status: string;
};
type ContactBatch = {
  id: string;
  fileName: string;
  createdAt: string;
  importedCount: number;
  duplicateCount: number;
  invalidCount: number;
  leadCount: number;
};
export function ContactsPage() {
  const root = workspacePrefix(useLocation().pathname);
  const [q, setQ] = useState("");
  const [modal, setModal] = useState(false);
  const [people, setPeople] = useState<ContactRow[]>([]);
  const [batches, setBatches] = useState<ContactBatch[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState("");
  const [feedback, setFeedback] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [form, setForm] = useState({ name: "", email: "", store: "" });
  const [selected, setSelected] = useState<string[]>([]);
  const [allActiveSelected, setAllActiveSelected] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const contactsRef = useRef<HTMLDivElement>(null);
  const loadingMoreRef = useRef(false);
  function applyState(data: any, cursor = "") {
    const rows = (data.leads || []).map((lead: any) => ({
      id: lead.id,
      name: lead.name || "",
      email: lead.email,
      store: lead.store || "",
      status: lead.status || "Ready",
    }));
    setPeople((current) => (cursor ? [...current, ...rows] : rows));
    setBatches(
      Array.isArray(data.leadImportBatches) ? data.leadImportBatches : [],
    );
    setActiveCount(Number(data.leadCounts?.active || 0));
    setHasMore(Boolean(data.leadPage?.hasMore));
    setNextCursor(data.leadPage?.nextCursor || "");
  }
  async function load(cursor = "") {
    if (cursor && loadingMoreRef.current) return;
    if (cursor) loadingMoreRef.current = true;
    try {
      const data = await appApi(
        "state?view=contacts&leadScope=active" +
          (cursor ? "&leadCursor=" + encodeURIComponent(cursor) : ""),
      );
      applyState(data, cursor);
    } finally {
      if (cursor) loadingMoreRef.current = false;
    }
  }
  useEffect(() => {
    const node = contactsRef.current;
    const onScroll = () => {
      const nearNode =
        !!node && node.scrollHeight - node.scrollTop - node.clientHeight < 320;
      const nearPage =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 420;
      if ((nearNode || nearPage) && hasMore && nextCursor) {
        void load(nextCursor).catch(() => undefined);
      }
    };
    node?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      node?.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, [hasMore, nextCursor, people.length]);
  useEffect(() => {
    let live = true;
    appApi("state?view=contacts&leadScope=active")
      .then((data) => {
        if (live) applyState(data);
      })
      .catch((e) => {
        if (live)
          setFeedback({
            message: e.message || "Contacts could not be loaded.",
            error: true,
          });
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  async function importContacts(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy) return;
    if (!/\.(csv|txt)$/i.test(file.name) || file.size > 9_500_000) {
      setFeedback({
        message: "Choose a CSV or TXT file under 9.5 MB.",
        error: true,
      });
      return;
    }
    setBusy(true);
    setFeedback({ message: "Reading your list…", error: false });
    try {
      const text = (await file.text()).replace(/^\uFEFF/, "");
      const body = JSON.stringify({ fileName: file.name, text });
      if (text.length > 2_000_000 || body.length > 2_100_000)
        throw new Error(
          "This list is too large. Split it into smaller files and try again.",
        );
      setFeedback({ message: "Preparing your import…", error: false });
      const response = await fetch("/api/import/progress", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Could not start the import.");
      }
      if (!response.body)
        throw new Error(
          "The import status is unavailable. Check the saved list before retrying.",
        );
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      let buffered = "";
      let result:
        { imported: number; duplicates: number; invalid: number } | undefined;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const lines = (buffered + value).split("\n");
          buffered = lines.pop() || "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const update = JSON.parse(line);
            if (update.phase === "error") throw new Error(update.error);
            if (update.phase === "complete") result = update.result;
            if (update.phase === "importing")
              setFeedback({
                message: `Processing contacts… ${update.completed.toLocaleString()} of ${update.total.toLocaleString()}`,
                error: false,
              });
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (!result)
        throw new Error(
          "The import connection closed. Check the saved list before retrying.",
        );
      setSelected([]);
      setAllActiveSelected(false);
      const summary = `${result.imported} imported · ${result.duplicates} duplicates · ${result.invalid} invalid rows. Saved to this workspace.`;
      setFeedback({ message: summary, error: false });
      await load().catch(() =>
        setFeedback({
          message: summary + " Refresh the page to see the updated list.",
          error: false,
        }),
      );
    } catch (e) {
      setFeedback({
        message: e instanceof Error ? e.message : "Could not import this file.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }
  async function addContact(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const csv = [
        "name,email,store",
        [form.name, form.email, form.store]
          .map((value) => '"' + value.replaceAll('"', '""') + '"')
          .join(","),
      ].join("\n");
      const data = await appApi("import", {
        fileName: "Added contact.csv",
        text: csv,
      });
      if (data.invalid) throw new Error("Enter a valid email address.");
      await load();
      setFeedback({
        message: data.imported
          ? "Contact saved."
          : "This contact is already in the workspace.",
        error: false,
      });
      setForm({ name: "", email: "", store: "" });
      setModal(false);
    } catch (e) {
      setFeedback({
        message: e instanceof Error ? e.message : "Contact could not be saved.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }
  async function removeContact(id: string) {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      await appApi("lead/delete", { id });
      setSelected((current) => current.filter((value) => value !== id));
      await load();
      setFeedback({
        message:
          "Contact removed from active contacts. Previously used campaign records are preserved.",
        error: false,
      });
    } catch (e) {
      setFeedback({
        message:
          e instanceof Error ? e.message : "Contact could not be removed.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }
  async function removeBatch(batch: ContactBatch) {
    if (busy) return;
    const count = Number(batch.leadCount || 0);
    if (
      !window.confirm(
        `Remove “${batch.fileName}” and its ${count.toLocaleString()} imported contacts from active contacts? Past campaign delivery records will be preserved.`,
      )
    )
      return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await appApi("import/batch/delete", { batchId: batch.id });
      setSelected([]);
      setAllActiveSelected(false);
      await load();
      setFeedback({
        message: `List removed. ${Number(result.deleted || 0).toLocaleString()} contacts deleted, ${Number(result.archived || 0).toLocaleString()} archived for campaign history, ${Number(result.retained || 0).toLocaleString()} retained because they are in another list.`,
        error: false,
      });
    } catch (e) {
      setFeedback({
        message:
          e instanceof Error
            ? e.message
            : "The uploaded list could not be removed.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }
  const rows = people.filter((c) =>
    (c.name + c.email + c.store).toLowerCase().includes(q.toLowerCase()),
  );
  const visibleIds = rows.map((c) => c.id);
  const visibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));
  function toggleVisible(checked: boolean) {
    setAllActiveSelected(false);
    setSelected((current) =>
      checked
        ? [...new Set([...current, ...visibleIds])]
        : current.filter((id) => !visibleIds.includes(id)),
    );
  }
  async function removeSelected() {
    if (busy || (!selected.length && !allActiveSelected)) return;
    const count = allActiveSelected ? activeCount : selected.length;
    if (
      !window.confirm(
        `Remove ${count.toLocaleString()} ${allActiveSelected ? "active contacts" : "selected contacts"} from active contacts? Contacts used in sent campaigns will be archived to preserve history.`,
      )
    )
      return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await appApi(
        "lead/delete-many",
        allActiveSelected ? { allActive: true } : { ids: selected },
      );
      setSelected([]);
      setAllActiveSelected(false);
      await load();
      setFeedback({
        message: `${Number(result.total || 0).toLocaleString()} contacts removed from active contacts. ${Number(result.archived || 0).toLocaleString()} with campaign history were archived; ${Number(result.deleted || 0).toLocaleString()} unused contacts were deleted.`,
        error: false,
      });
    } catch (e) {
      setFeedback({
        message:
          e instanceof Error
            ? e.message
            : "Selected contacts could not be removed.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }
  function exportRows() {
    const csv = [
      "name,email,store,status",
      ...rows.map((c) =>
        [c.name, c.email, c.store, c.status]
          .map((v) => '"' + v.replaceAll('"', '""') + '"')
          .join(","),
      ),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "sendar-contacts.csv";
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <>
      <Header
        title="Contacts"
        desc="Manage your people and organize your outreach."
        actionLabel="Add contact"
        action={() => setModal(true)}
      />
      <details className="card panel contact-batches">
        <summary>Imported lists</summary>
        <div className="panel-head">
          <div>
            <h2>Imported lists</h2>
            <p>
              Each CSV or TXT upload is kept as a separate list. Remove a whole
              upload here.
            </p>
          </div>
          <span className="pill">
            {batches.length} {batches.length === 1 ? "list" : "lists"}
          </span>
        </div>
        {loading ? (
          <p role="status">Loading uploaded lists…</p>
        ) : !batches.length ? (
          <p className="overview-empty-note">
            No uploaded lists yet. Import a CSV or TXT file to see it here.
          </p>
        ) : (
          <div className="contact-batch-list">
            {batches.map((batch) => (
              <div className="contact-batch-row" key={batch.id}>
                <span className="contact-batch-icon">
                  <Users size={17} />
                </span>
                <span className="contact-batch-info">
                  <b>{batch.fileName}</b>
                  <small>
                    {Number(batch.leadCount || 0).toLocaleString()} contacts
                    currently in this list · imported{" "}
                    {batch.createdAt
                      ? new Date(batch.createdAt).toLocaleDateString("en", {
                          timeZone: "Africa/Lagos",
                        })
                      : "date unavailable"}
                  </small>
                  <small>
                    {Number(batch.duplicateCount || 0).toLocaleString()}{" "}
                    duplicates ·{" "}
                    {Number(batch.invalidCount || 0).toLocaleString()} invalid
                    rows
                  </small>
                </span>
                <button
                  className="btn secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => void removeBatch(batch)}
                >
                  Remove list
                </button>
              </div>
            ))}
          </div>
        )}
      </details>
      <section className="card panel">
        <div className="toolbar">
          <label className="field-search">
            <Search size={15} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search contacts"
            />
          </label>
          <input
            ref={importInput}
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            aria-label="Choose leads file"
            hidden
            onChange={importContacts}
          />
          <button
            className="btn secondary"
            type="button"
            disabled={busy}
            onClick={() => importInput.current?.click()}
          >
            <Upload size={15} />
            {busy ? "Importing…" : "Import"}
          </button>
          <button className="btn secondary" type="button" onClick={exportRows}>
            <Download size={15} /> Export
          </button>
        </div>
        {feedback && (
          <p
            role={feedback.error ? "alert" : "status"}
            className={feedback.error ? "profile-form-error" : "saved-note"}
          >
            {feedback.message}
          </p>
        )}
        {!loading && selected.length > 0 && !allActiveSelected && (
          <div className="contact-selection-bar">
            <span>
              {selected.length} contact{selected.length === 1 ? "" : "s"}{" "}
              selected
            </span>
            <button
              className="btn danger"
              type="button"
              disabled={busy}
              onClick={() => void removeSelected()}
            >
              <Trash2 size={15} />
              {busy ? "Removing…" : "Delete selected"}
            </button>
          </div>
        )}
        {!loading && hasMore && (
          <div className="contact-select-all-active">
            <span>
              Select all {activeCount.toLocaleString()} active contacts across
              every page.
            </span>
            <button
              type="button"
              className="text-button"
              disabled={busy || allActiveSelected}
              onClick={() => {
                setSelected([]);
                setAllActiveSelected(true);
              }}
            >
              Select all active contacts
            </button>
          </div>
        )}
        {allActiveSelected && (
          <div className="contact-selection-bar">
            <span>
              All {activeCount.toLocaleString()} active contacts selected
            </span>
            <button
              className="btn danger"
              type="button"
              disabled={busy}
              onClick={() => void removeSelected()}
            >
              <Trash2 size={15} />
              {busy ? "Removing…" : "Delete all"}
            </button>
            <button
              className="btn secondary"
              type="button"
              onClick={() => setAllActiveSelected(false)}
            >
              Clear selection
            </button>
          </div>
        )}
        {loading ? (
          <p role="status" className="panel">
            Loading contacts…
          </p>
        ) : (
          <div ref={contactsRef} className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>
                    <label className="contact-select-label">
                      <input
                        type="checkbox"
                        aria-label="Select all contacts shown on this page"
                        checked={visibleSelected}
                        disabled={!rows.length || busy || allActiveSelected}
                        onChange={(event) =>
                          toggleVisible(event.target.checked)
                        }
                      />
                      Select all
                    </label>
                  </th>
                  <th>NAME</th>
                  <th>COMPANY</th>
                  <th>STATUS</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.name || c.email}`}
                        checked={allActiveSelected || selected.includes(c.id)}
                        disabled={busy || allActiveSelected}
                        onChange={(event) => {
                          setSelected((current) =>
                            event.target.checked
                              ? [...current, c.id]
                              : current.filter((id) => id !== c.id),
                          );
                        }}
                      />
                    </td>
                    <td>
                      <div className="person">
                        <span className="avatar avatar-blue">
                          {profileInitials(c.name, c.email)}
                        </span>
                        <span>
                          <b>
                            {c.status === "Unsubscribed" ? (
                              c.name || c.email
                            ) : (
                              <Link
                                aria-label={`Message ${c.name || c.email}`}
                                to={
                                  root +
                                  "/compose?contact=" +
                                  encodeURIComponent(c.id)
                                }
                              >
                                {c.name || c.email}
                              </Link>
                            )}
                          </b>
                          <small>{c.email}</small>
                        </span>
                      </div>
                    </td>
                    <td>{c.store || "—"}</td>
                    <td>
                      <span className={"pill " + c.status.toLowerCase()}>
                        {c.status}
                      </span>
                    </td>
                    <td>
                      <div className="inline-actions">
                        {c.status !== "Unsubscribed" && (
                          <Link
                            className="btn secondary"
                            to={
                              root +
                              "/compose?contact=" +
                              encodeURIComponent(c.id)
                            }
                          >
                            <Mail size={14} />
                            Message
                          </Link>
                        )}
                        <button
                          type="button"
                          className="btn secondary"
                          disabled={busy}
                          onClick={() => void removeContact(c.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="overview-empty-note">
                {people.length
                  ? "No contacts match your search."
                  : "No active contacts yet. Import a CSV or TXT list to get started."}
              </p>
            )}
          </div>
        )}
        <div className="table-footer">
          Showing {rows.length} loaded contacts · {activeCount.toLocaleString()}{" "}
          active in total
        </div>
      </section>
      {modal && (
        <Modal title="Add a contact" onClose={() => setModal(false)}>
          <form onSubmit={(event) => void addContact(event)}>
            <label className="form-label">
              Full name
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Alex Morgan"
              />
            </label>
            <label className="form-label">
              Email address
              <input
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="name@company.com"
                type="email"
              />
            </label>
            <label className="form-label">
              Company
              <input
                value={form.store}
                onChange={(e) => setForm({ ...form, store: e.target.value })}
                placeholder="Company name"
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="btn secondary"
                onClick={() => setModal(false)}
              >
                Cancel
              </button>
              <button type="submit" disabled={busy} className="btn primary">
                <Plus size={15} />
                {busy ? "Saving…" : "Add contact"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
type LiveMailbox = {
  id: string;
  email: string;
  cap: number;
  used: number;
  paused: boolean;
  connection: string;
  lastSyncAt: string | null;
  healthStatus: string | null;
  healthMessage: string | null;
  hasCredentials: boolean;
};
async function mailboxApi(path: string, body?: unknown) {
  const response = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      typeof data.error === "string" ? data.error : "Mailbox request failed.",
    );
  return data;
}
export function AccountsPage() {
  const [modal, setModal] = useState(false),
    [accounts, setAccounts] = useState<LiveMailbox[]>([]),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [syncingAccount, setSyncingAccount] = useState(""),
    [syncStatus, setSyncStatus] = useState(""),
    [confirmDisconnect, setConfirmDisconnect] = useState(""),
    [email, setEmail] = useState(""),
    [appPassword, setAppPassword] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [mailboxQuery, setMailboxQuery] = useState("");
  const [visibleMailboxCount, setVisibleMailboxCount] = useState(24);
  const mailboxSentinel = useRef<HTMLDivElement>(null);
  const normalizedQuery = mailboxQuery.trim().toLowerCase();
  const matchingMailboxes = accounts.filter((account) =>
    account.email.toLowerCase().includes(normalizedQuery),
  );
  useEffect(() => {
    const node = mailboxSentinel.current;
    if (!node || visibleMailboxCount >= matchingMailboxes.length) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting)
          setVisibleMailboxCount((count) =>
            Math.min(count + 24, matchingMailboxes.length),
          );
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, visibleMailboxCount, matchingMailboxes.length, normalizedQuery]);
  const syncRun = useRef<{ id: string; controller: AbortController } | null>(
    null,
  );
  const refresh = async () => {
    const data = await mailboxApi("accounts");
    setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
  };
  useEffect(() => () => syncRun.current?.controller.abort(), []);
  useEffect(() => {
    let active = true;
    void mailboxApi("accounts")
      .then((data) => {
        if (active)
          setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("Checking Gmail IMAP and SMTP access…");
    try {
      await mailboxApi("account/connect", { email, appPassword });
      setEmail("");
      setAppPassword("");
      setModal(false);
      setNotice("Mailbox connected and verified.");
      await refresh().catch(() =>
        setError(
          "The mailbox was saved. Refresh the page to update the mailbox list.",
        ),
      );
    } catch (e) {
      setNotice("");
      setError(e instanceof Error ? e.message : "Mailbox connection failed.");
    } finally {
      setBusy(false);
    }
  }
  async function toggle(account: LiveMailbox) {
    if (busy) return;
    const paused = !account.paused;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await mailboxApi("account/pause", { id: account.id, paused });
      setAccounts((current) =>
        current.map((mailbox) =>
          mailbox.id === account.id ? { ...mailbox, paused } : mailbox,
        ),
      );
      setNotice(
        paused
          ? "Sending paused for this mailbox."
          : "Sending resumed for this mailbox.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Mailbox update failed.");
    } finally {
      setBusy(false);
    }
  }
  async function disconnect(account: LiveMailbox) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await mailboxApi("account/disconnect", { id: account.id });
      if (syncRun.current?.id === account.id) {
        syncRun.current.controller.abort();
        setSyncStatus("");
      }
      setAccounts((current) =>
        current.filter((mailbox) => mailbox.id !== account.id),
      );
      setConfirmDisconnect("");
      setNotice(
        `${account.email} was disconnected. Its messages and campaign history are preserved.`,
      );
      window.dispatchEvent(new CustomEvent("sendar:inbox-updated"));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Mailbox could not be disconnected.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function syncAccount(account: LiveMailbox) {
    if (busy || syncRun.current) return;
    const controller = new AbortController();
    syncRun.current = { id: account.id, controller };
    setSyncingAccount(account.id);
    setSyncStatus("Checking Gmail for messages…");
    try {
      const result = await syncMailboxAccount(account.id, 5, {
        signal: controller.signal,
        onProgress: (progress) =>
          setSyncStatus(
            progress.checked +
              " checked · " +
              progress.imported +
              " conversations updated",
          ),
      });
      if (controller.signal.aborted) return;
      setAccounts((current) =>
        current.map((mailbox) =>
          mailbox.id === account.id
            ? {
                ...mailbox,
                lastSyncAt: result.lastSyncAt || mailbox.lastSyncAt,
              }
            : mailbox,
        ),
      );
      window.dispatchEvent(new CustomEvent("sendar:inbox-updated"));
      setSyncStatus(
        result.checked +
          " messages checked · " +
          result.imported +
          " conversations updated" +
          (result.caughtUp ? "" : " · Sync again to check more mail") +
          ".",
      );
    } catch (e) {
      if (!controller.signal.aborted)
        setSyncStatus(e instanceof Error ? e.message : "Mailbox sync failed.");
    } finally {
      syncRun.current = null;
      setSyncingAccount("");
    }
  }
  return (
    <>
      <Header
        title="Connected accounts"
        desc="Manage the mailboxes you send and receive email from."
        actionLabel="Connect mailbox"
        action={() => {
          setError("");
          setNotice("");
          setModal(true);
        }}
      />
      {notice && (
        <div role="status" className="notice success">
          <CheckCircle2 size={17} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="notice error">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      {syncStatus && <p role="status">{syncStatus}</p>}
      {loading ? (
        <section className="card panel" aria-live="polite">
          Loading connected mailboxes…
        </section>
      ) : accounts.length === 0 ? (
        <Empty
          title="No mailboxes connected"
          text="Connect a Gmail account with a Google app password. Your password is checked securely and stored encrypted."
        />
      ) : (
        <>
          <label className="form-label">
            Find a mailbox
            <input
              type="search"
              value={mailboxQuery}
              onChange={(event) => {
                setMailboxQuery(event.target.value);
                setVisibleMailboxCount(24);
              }}
            />
          </label>
          {!matchingMailboxes.length ? (
            <Empty
              title="No matching mailboxes"
              text="Try a different email address."
            />
          ) : (
            <div className="account-grid">
              {matchingMailboxes
                .slice(0, visibleMailboxCount)
                .map((account) => {
                  const health =
                    account.healthStatus ||
                    (!account.hasCredentials
                      ? "Needs setup"
                      : account.connection === "Connected"
                        ? "Healthy"
                        : "SMTP unavailable");
                  const healthGood =
                    health === "Healthy" || health === "Connected";
                  return (
                    <section className="card account-card" key={account.id}>
                      <div className="account-top">
                        <span
                          className="mail-icon"
                          style={{ background: "#eef2ff", color: "#2855f9" }}
                        >
                          <Mail size={18} />
                        </span>
                        <span
                          className={
                            "pill " +
                            (account.paused
                              ? "warning"
                              : account.hasCredentials
                                ? "healthy"
                                : "warning")
                          }
                        >
                          {account.paused
                            ? "Paused"
                            : account.hasCredentials
                              ? account.connection
                              : "Needs setup"}
                        </span>
                      </div>
                      <h3>{account.email.split("@")[0]}</h3>
                      <p>{account.email}</p>
                      <div className="account-detail">
                        <span>Provider</span>
                        <b>Gmail · App password</b>
                      </div>
                      <div className="account-detail">
                        <span>Daily sending</span>
                        <b>
                          {Number(account.used || 0).toLocaleString()} /{" "}
                          {Number(account.cap || 0).toLocaleString()}
                        </b>
                      </div>
                      <div className="account-detail">
                        <span>Account health</span>
                        <b className={healthGood ? "green-text" : "warn-text"}>
                          {health}
                        </b>
                      </div>
                      {account.healthMessage && (
                        <p role="status">{account.healthMessage}</p>
                      )}
                      <div className="progress">
                        <i
                          style={{
                            width:
                              Math.max(
                                0,
                                Math.min(
                                  100,
                                  Number(account.cap)
                                    ? (Number(account.used) /
                                        Number(account.cap)) *
                                        100
                                    : 0,
                                ),
                              ) + "%",
                          }}
                        />
                      </div>
                      {confirmDisconnect === account.id && (
                        <div className="notice warning" role="alert">
                          <span>
                            Disconnect {account.email}? New syncs and sends will
                            stop. Existing conversations and campaign history
                            stay in the workspace.
                          </span>
                          <div className="inline-actions">
                            <button
                              className="btn secondary"
                              disabled={busy}
                              onClick={() => setConfirmDisconnect("")}
                            >
                              Keep connected
                            </button>
                            <button
                              className="btn danger"
                              disabled={busy}
                              onClick={() => void disconnect(account)}
                            >
                              {busy ? "Disconnecting…" : "Confirm disconnect"}
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="account-footer">
                        <div className="inline-actions">
                          <button
                            className="btn secondary"
                            disabled={
                              busy ||
                              !!syncingAccount ||
                              !account.hasCredentials
                            }
                            onClick={() => void syncAccount(account)}
                          >
                            <RefreshCw size={14} />
                            {syncingAccount === account.id
                              ? "Syncing…"
                              : "Sync now"}
                          </button>
                          <button
                            className="btn secondary"
                            disabled={busy || !account.hasCredentials}
                            onClick={() => void toggle(account)}
                          >
                            {account.paused ? "Resume" : "Pause"}
                          </button>
                          <button
                            className="btn secondary"
                            disabled={busy || !account.hasCredentials}
                            onClick={() => {
                              setConfirmDisconnect(account.id);
                              setError("");
                              setNotice("");
                            }}
                          >
                            <Trash2 size={14} />
                            Disconnect
                          </button>
                        </div>
                        <small>
                          {account.lastSyncAt
                            ? "Last sync " +
                              new Date(account.lastSyncAt).toLocaleString()
                            : "Not synced yet"}
                        </small>
                      </div>
                    </section>
                  );
                })}
            </div>
          )}
          {matchingMailboxes.length > visibleMailboxCount && (
            <div
              ref={mailboxSentinel}
              className="mailbox-scroll-sentinel"
              role="status"
              aria-label="Loading more mailboxes"
              style={{ height: 1 }}
            />
          )}
        </>
      )}
      {modal && (
        <Modal
          title="Connect a Gmail mailbox"
          onClose={() => !busy && setModal(false)}
        >
          <p>
            Use a Google app password. Sendar verifies mailbox access and
            encrypts the credential before saving it.
          </p>
          <p>
            <a
              href="https://support.google.com/accounts/answer/185833"
              target="_blank"
              rel="noopener noreferrer"
            >
              How to create a Google app password
            </a>
          </p>
          <form onSubmit={connect}>
            <label className="form-label">
              Gmail address
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                disabled={busy}
              />
            </label>
            <label className="form-label">
              16-character app password
              <input
                type="password"
                name="appPassword"
                autoComplete="off"
                required
                minLength={16}
                maxLength={23}
                value={appPassword}
                onChange={(e) => setAppPassword(e.target.value)}
                placeholder="xxxx xxxx xxxx xxxx"
                disabled={busy}
              />
            </label>
            {notice && <p role="status">{notice}</p>}
            {error && <p role="alert">{error}</p>}
            <div className="modal-actions">
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => setModal(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={busy}>
                {busy ? "Verifying…" : "Connect mailbox"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
export function SendingPage() {
  const [state, setState] = useState<any>(null),
    [mode, setMode] = useState<"automatic" | "manual">(readMode),
    [selected, setSelected] = useState<string[]>([]),
    [creating, setCreating] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [campaignId, setCampaignId] = useState(""),
    [preparation, setPreparation] = useState<any>(null),
    [preparationPaused, setPreparationPaused] = useState(false),
    [resumingId, setResumingId] = useState(""),
    [pausingId, setPausingId] = useState(""),
    [stoppingId, setStoppingId] = useState(""),
    [progressUpdatedAt, setProgressUpdatedAt] = useState(0);
  async function refresh() {
    const data = await appApi("state?view=sending");
    setState(data);
    setProgressUpdatedAt(Date.now());
    return data;
  }
  useEffect(() => {
    let live = true;
    appApi("state?view=sending")
      .then((data) => {
        if (!live) return;
        setState(data);
        setProgressUpdatedAt(Date.now());
        const active = (data.campaigns || []).find(
          (campaign: any) => campaign.status === "Preparing",
        );
        if (active) {
          setCampaignId(active.id);
          setPreparation({
            prepared: Number(active.prepared || 0),
            total: Number(active.plannedSends || 0),
            status: active.status,
          });
        }
      })
      .catch((e) => {
        if (live) setError(e.message || "Campaign data could not be loaded.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!campaignId || preparationPaused) return;
    let live = true,
      requesting = false;
    const poll = async () => {
      if (requesting) return;
      requesting = true;
      try {
        const data = await appApi("campaign/prepare", { campaignId });
        if (!live) return;
        const progress = data.preparation;
        if (!progress) return;
        setPreparation(progress);
        if (progress?.error) {
          setPreparationPaused(true);
          setCreating(false);
          setError(
            "Campaign preparation stopped. Resume it to retry the saved progress.",
          );
          return;
        }
        if (progress && progress.status !== "Preparing") {
          setCreating(false);
          setCampaignId("");
          setNotice(
            "Campaign preparation is complete. Sending will continue automatically.",
          );
          void refresh().catch((e) =>
            setError(
              e instanceof Error
                ? e.message
                : "Campaign activity could not be refreshed.",
            ),
          );
        }
      } catch (e) {
        if (live) {
          setError(
            e instanceof Error
              ? e.message
              : "Campaign preparation progress could not be loaded.",
          );
          setPreparationPaused(true);
        }
      } finally {
        requesting = false;
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 2500);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [campaignId, preparationPaused]);
  const campaigns = state?.campaigns || [],
    batches = state?.leadImportBatches || [],
    totals = state?.campaignTotals || {},
    sent = Number(
      totals.sent ??
        campaigns.reduce((n: number, c: any) => n + Number(c.sent || 0), 0),
    ),
    pending = Number(
      totals.pending ??
        campaigns.reduce((n: number, c: any) => n + Number(c.pending || 0), 0),
    ),
    complete = Number(
      totals.completed ??
        campaigns.filter((c: any) => c.status === "Complete").length,
    ),
    recordCount = Number(totals.records ?? campaigns.length);
  const progressCampaign =
    campaigns.find((campaign: any) => campaign.id === campaignId) ||
    campaigns.find(
      (campaign: any) =>
        ["Sending", "Scheduled", "User paused", "Needs review"].includes(
          campaign.status,
        ) && Number(campaign.pending || 0) + Number(campaign.inFlight || 0) > 0,
    );
  const trackedCampaign = campaigns.find(
    (campaign: any) => campaign.id === campaignId,
  );
  useEffect(() => {
    if (trackedCampaign && trackedCampaign.status !== "Preparing") {
      setCampaignId("");
      setPreparation((current: any) =>
        current
          ? {
              ...current,
              status: trackedCampaign.status,
              prepared: trackedCampaign.prepared,
              total: trackedCampaign.plannedSends,
            }
          : current,
      );
    }
  }, [trackedCampaign]);
  const shouldPollProgress = campaigns.some(
    (campaign: any) =>
      ["Preparing", "Sending", "Scheduled"].includes(campaign.status) ||
      (Number(campaign.inFlight || 0) > 0 &&
        campaign.status !== "Complete" &&
        campaign.status !== "Cancelled"),
  );
  useEffect(() => {
    if (!shouldPollProgress) return;
    let live = true,
      requesting = false;
    const poll = async () => {
      if (requesting || document.hidden) return;
      requesting = true;
      try {
        const data = await appApi("sending/status?summary=1");
        if (live) {
          setState((current: any) => {
            if (!current) return current;
            const prior = new Map(
              (current.campaigns || []).map((campaign: any) => [
                campaign.id,
                campaign,
              ]),
            );
            return {
              ...current,
              campaigns: Array.isArray(data.runs)
                ? data.runs.map((run: any) => ({
                    ...(prior.get(run.id) as object),
                    ...run,
                  }))
                : current.campaigns,
            };
          });
          setProgressUpdatedAt(Date.now());
        }
      } catch (e) {
        if (live)
          setError(
            e instanceof Error
              ? e.message
              : "Live campaign progress could not be refreshed.",
          );
      } finally {
        requesting = false;
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 2000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [shouldPollProgress]);
  async function start() {
    if (!selected.length || creating) return;
    setCreating(true);
    setPreparation(null);
    setCampaignId("");
    setError("");
    setNotice("Submitting your selected lists…");
    try {
      const result = await appApi("sending/start", {
        kind: "initial",
        batchIds: selected,
        requestId: crypto.randomUUID(),
      });
      if (result.status === "Preparing" && result.campaignId)
        setCampaignId(result.campaignId);
      if (result.preparation) setPreparation(result.preparation);
      setNotice(
        result.reused
          ? "A campaign is already active in this workspace."
          : result.status === "Preparing"
            ? "Campaign accepted. Preparing recipients…"
            : "The campaign request was accepted.",
      );
      try {
        await refresh();
      } catch (e) {
        setError(
          e instanceof Error
            ? "Campaign was accepted, but live progress could not be loaded: " +
                e.message
            : "Campaign was accepted, but live progress could not be loaded.",
        );
      }
    } catch (e) {
      setNotice("");
      setError(
        e instanceof Error ? e.message : "Campaign could not be started.",
      );
    } finally {
      setCreating(false);
    }
  }
  function resumePreparation() {
    if (!campaignId || creating) return;
    setError("");
    setCreating(true);
    setPreparationPaused(false);
  }
  async function resumeCampaign(campaign: any) {
    if (resumingId || pausingId) return;
    setResumingId(campaign.id);
    setError("");
    setNotice("");
    try {
      const result = await appApi("campaign/resume-pending", {
        campaignId: campaign.id,
      });
      setNotice(
        `Campaign resumed with ${Number(result.queued || 0).toLocaleString()} queued deliveries. They will continue across the selected mailboxes.`,
      );
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Campaign could not be resumed.",
      );
    } finally {
      setResumingId("");
    }
  }
  async function pauseCampaign(campaign: any) {
    if (resumingId || pausingId) return;
    setPausingId(campaign.id);
    setError("");
    setNotice("");
    try {
      await appApi("campaign/pause", { campaignId: campaign.id });
      setNotice(
        "Campaign paused. In-progress deliveries will finish; queued deliveries are stopped.",
      );
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Campaign could not be paused.",
      );
    } finally {
      setPausingId("");
    }
  }
  async function stopCampaign(campaign: any) {
    if (resumingId || pausingId || stoppingId) return;
    setStoppingId(campaign.id);
    setError("");
    setNotice("");
    try {
      await appApi("campaign/cancel", { campaignId: campaign.id });
      setNotice(
        "Campaign stopped. Queued deliveries were removed; in-progress emails may finish and uncertain sends remain available for review.",
      );
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Campaign could not be stopped.",
      );
    } finally {
      setStoppingId("");
    }
  }
  const preparationTotal = Number(preparation?.total || 0),
    preparationDone = Number(preparation?.prepared || 0),
    senderTotal = Number(preparation?.senders || 0),
    sendersDone = Number(preparation?.readySenders || 0),
    progressTotal = preparationTotal + senderTotal,
    progressDone = preparationDone + sendersDone,
    progressPercent = progressTotal
      ? Math.min(100, Math.round((progressDone / progressTotal) * 100))
      : 0;
  useEffect(() => rememberMode(mode), [mode]);
  const modeToggle = (
    <div className="sending-mode-toggle" role="group" aria-label="Sending mode">
      <button type="button" className={mode === "automatic" ? "active" : ""} aria-pressed={mode === "automatic"} onClick={() => setMode("automatic")}>
        <Bot size={15} /> Automatic
      </button>
      <button type="button" className={mode === "manual" ? "active" : ""} aria-pressed={mode === "manual"} onClick={() => setMode("manual")}>
        <Send size={15} /> Manual
      </button>
    </div>
  );
  if (mode === "manual")
    return <><Header title="Sending" desc="Choose automatic campaigns or open contacts in your mail app." />{modeToggle}<ManualSendingPage embedded /></>;
  if (state?.capabilities?.campaignSending === false)
    return (
      <>
        <Header title="Sending" desc="Review past campaign activity." />
        <section className="card panel">
          <p>Campaign sending is currently paused.</p>
          {campaigns.length > 0 && <CampaignTable campaigns={campaigns} />}
        </section>
      </>
    );
  return (
    <>
      <Header
        title="Sending"
        desc="Select saved lead lists for an initial campaign and follow up on earlier sends."
      />
      {modeToggle}
      <div className="metrics compact">
        <Metric
          label="Campaign records"
          value={recordCount.toLocaleString()}
          change="Workspace total"
          icon={Send}
        />
        <Metric
          label="Confirmed sent"
          value={sent.toLocaleString()}
          change="Gmail-confirmed"
          icon={Mail}
        />
        <Metric
          label="Pending"
          value={pending.toLocaleString()}
          change="Across campaigns"
          icon={Clock}
        />
        <Metric
          label="Completed campaigns"
          value={complete.toLocaleString()}
          change="Workspace total"
          icon={CheckCircle2}
        />
      </div>
      {progressCampaign && (
        <CampaignSendProgress
          campaign={progressCampaign}
          updatedAt={progressUpdatedAt}
        />
      )}
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="saved-note" role="status">
          {notice}
        </p>
      )}
      {creating && !preparation && (
        <div className="campaign-progress card" role="status" aria-live="polite">
          <div className="campaign-progress-heading">
            <b>Submitting campaign</b>
            <span>Saving the selected recipients and sender assignments…</span>
          </div>
          <div
            className="campaign-progress-track"
            role="progressbar"
            aria-label="Submitting campaign"
            aria-valuetext="Saving selected recipients"
          >
            <i className="campaign-progress-indeterminate" />
          </div>
        </div>
      )}
      {preparation && (
        <div className={`campaign-progress card${preparation.status !== "Preparing" ? " campaign-complete" : ""}`} role="status" aria-live="polite">
          <div className="campaign-progress-heading">
            <b>
              {preparation.status === "Preparing"
                ? "Preparing campaign"
                : "Campaign preparation complete"}
            </b>
            <span>
              {preparationDone.toLocaleString()} of{" "}
              {preparationTotal.toLocaleString()} contacts prepared ·{" "}
              {sendersDone.toLocaleString()} of {senderTotal.toLocaleString()}{" "}
              senders ready
            </span>
          </div>
          <div
            className="campaign-progress-track"
            role="progressbar"
            aria-label="Campaign preparation progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
          >
            <i style={{ width: progressPercent + "%" }} />
          </div>
          <small>
            {progressPercent}% ·{" "}
            {preparation.phase === "senders"
              ? "Configuring sender queues"
              : preparation.status === "Preparing"
                ? "Saving recipient records"
                : "Ready to send"}
          </small>
          {preparationPaused && campaignId && (
            <button
              className={`btn secondary campaign-progress-resume${creating ? " is-loading" : ""}`}
              type="button"
              onClick={resumePreparation}
              disabled={creating}
              aria-busy={creating}
            >
              <RefreshCw size={14} />
              {creating ? "Resuming…" : "Resume preparation"}
            </button>
          )}
        </div>
      )}
      <details className="card panel campaign-create">
        <summary>Start an initial campaign</summary>
        <div className="panel-head">
          <div>
            <h2>Start an initial campaign</h2>
            <p>
              Select the lists to send to. Sendar can send the same campaign to
              a contact from different mailboxes to fill the allocation. Each
              eligible mailbox can send up to 40 messages per sending window,
              subject to its remaining capacity.
            </p>
          </div>
          <button
            className="btn secondary"
            type="button"
            onClick={() =>
              void refresh().catch((e) =>
                setError(e.message || "Campaign data could not be loaded."),
              )
            }
            disabled={creating}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
        {loading ? (
          <p role="status">Loading saved lists…</p>
        ) : !batches.length ? (
          <Empty
            title="No imported lists"
            text="Import a CSV or TXT contacts list before starting a campaign."
          />
        ) : (
          <fieldset className="follow-up-list">
            <legend>Select lists</legend>
            {batches.map((batch: any) => (
              <label key={batch.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(batch.id)}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, batch.id]
                        : current.filter((id) => id !== batch.id),
                    )
                  }
                />
                <span>
                  <b>{batch.fileName}</b>
                  <small>
                    {Number(batch.leadCount || 0).toLocaleString()} contacts ·
                    imported {new Date(batch.createdAt).toLocaleDateString()}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="modal-actions">
          <button
            className={`btn primary${creating ? " is-loading" : ""}`}
            type="button"
            disabled={creating || loading || !selected.length}
            onClick={() => void start()}
            aria-busy={creating}
          >
            <Send size={15} />
            {creating ? "Starting…" : "Start campaign"}
          </button>
        </div>
      </details>
      <section className="card panel">
        <div className="panel-head">
          <div>
            <h2>Campaign activity</h2>
            <p>Recent campaign status and confirmed counts</p>
          </div>
        </div>
        {loading ? (
          <p role="status">Loading campaigns…</p>
        ) : (
          <CampaignTable
            campaigns={campaigns}
            onResume={resumeCampaign}
            onPause={pauseCampaign}
            onStop={stopCampaign}
            resumingId={resumingId}
            pausingId={pausingId}
            stoppingId={stoppingId}
          />
        )}
      </section>
      {state?.capabilities?.bounceManagement === true && <BounceBackPanel />}
      <FollowUpPanel data={state} loading={loading} onRefresh={refresh} />
    </>
  );
}
export function ManualSendingPage({ embedded = false }: { embedded?: boolean }) {
  const [contacts, setContacts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    setLoading(true);
    void loadManualQueue(appApi, () => active, setContacts)
      .then((all) => {
        if (active) setContacts(all);
      })
      .catch((cause) => active && setError(cause instanceof Error ? cause.message : "Contacts could not be loaded."))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [attempt]);
  return (
    <>
      {!embedded && <Header title="Manual sending" desc="Open imported contacts in your mail app and send one at a time." />}
      {error && <p className="profile-form-error" role="alert">{error}</p>}
      <section className="card panel">
        <div className="panel-head">
          <div>
            <h2>Contact queue</h2>
          </div>
        </div>
        {loading && !contacts.length ? <p role="status">Loading contacts…</p> : error ? (
          <button type="button" className="btn secondary" onClick={() => setAttempt((n) => n + 1)}>
            Retry loading contacts
          </button>
        ) : contacts.length ? (
          <ManualContactList contacts={contacts} loading={loading} />
        ) : <div className="empty-state" role="status"><b>No imported contacts yet</b><span>Import a CSV from Contacts to build the manual queue.</span></div>}
      </section>
    </>
  );
}

function SendingBarChart({ range }: { range: number }) {
  const [days, setDays] = useState<any[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetch(`/api/analytics/activity?days=${range}`, { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => { const result = await response.json(); if (!response.ok) throw new Error(result.error || "Sending chart could not be loaded."); if (active) setDays(result.days || []); })
      .catch((cause) => active && setError(cause instanceof Error ? cause.message : "Sending chart could not be loaded."))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [range]);
  const max = Math.max(1, ...days.map((day) => Math.max(Number(day.sent || 0), Number(day.failed || 0), Number(day.queued || 0))));
  if (loading) return <p role="status">Loading sending volume…</p>;
  if (error) return <p className="profile-form-error" role="alert">{error}</p>;
  if (!days.some((day) => Number(day.sent || day.failed || day.queued))) return <div className="empty-state" role="status"><b>No sending activity yet</b><span>Completed campaign volume will appear here.</span></div>;
  return <div className="sending-chart" aria-label="Sending volume bar chart">{days.map((day) => <div className="sending-chart-day" key={day.day} title={`${day.day}: ${day.sent || 0} sent, ${day.failed || 0} failed, ${day.queued || 0} queued`}><div className="sending-chart-bars"><i className="sent" style={{ height: `${(Number(day.sent || 0) / max) * 100}%` }} /><i className="failed" style={{ height: `${(Number(day.failed || 0) / max) * 100}%` }} /><i className="queued" style={{ height: `${(Number(day.queued || 0) / max) * 100}%` }} /></div><small>{String(day.day).slice(5)}</small></div>)}</div>;
}

export function AnalyticsPage() {
  const [visibleMailboxCount, setVisibleMailboxCount] = useState(24);
  const [state, setState] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    appApi("state?view=analytics")
      .then((value) => {
        if (live) setState(value);
      })
      .catch((e) => {
        if (live) setError(e.message || "Analytics data unavailable.");
      });
    return () => {
      live = false;
    };
  }, []);
  const accounts = state?.accounts || [],
    campaigns = state?.campaigns || [],
    sent = campaigns.reduce((n: number, c: any) => n + Number(c.sent || 0), 0),
    failed = campaigns.reduce(
      (n: number, c: any) => n + Number(c.failed || 0),
      0,
    );
  return (
    <>
      <Header
        title="Analytics"
        desc="Workspace activity from confirmed messages and live account records."
      />
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      <div className="metrics">
        <Metric
          label="Confirmed campaign sends"
          value={sent.toLocaleString()}
          change="Live total"
          icon={Send}
        />
        <Metric
          label="Connected mailboxes"
          value={accounts.length.toLocaleString()}
          change="Workspace total"
          icon={Mail}
        />
        <Metric
          label="Active contacts"
          value={Number(state?.leadCounts?.active || 0).toLocaleString()}
          change="Live total"
          icon={Users}
        />
        <Metric
          label="Failed campaign deliveries"
          value={failed.toLocaleString()}
          change="Needs review"
          icon={AlertCircle}
          negative={failed > 0}
        />
      </div>
      <div className="grid-two">
        <section className="card panel">
          <div className="panel-head">
            <div>
            <h2>Sending volume</h2>
              <p>Confirmed, failed, and queued campaign messages by day</p>
            </div>
          </div>
          <SendingBarChart range={30} />
        </section>
        <section className="card panel">
          <div className="panel-head">
            <div>
              <h2>Mailbox health</h2>
              <p>Current connection and daily capacity</p>
            </div>
          </div>
          {accounts.length ? (
            accounts.slice(0, visibleMailboxCount).map((account: any) => (
              <div className="analytics-mail" key={account.id}>
                <span className="avatar avatar-blue">
                  {profileInitials(account.email, account.email)}
                </span>
                <span>
                  <b>{account.email}</b>
                  <small>
                    {account.healthStatus ||
                      account.connection ||
                      "Status unavailable"}{" "}
                    · {Number(account.used || 0)}/{Number(account.cap || 0)}{" "}
                    sent today
                  </small>
                </span>
                <strong>
                  {account.paused ? "Paused" : account.connection}
                </strong>
              </div>
            ))
          ) : (
            <Empty
              title="No connected mailboxes"
              text="Connect an app-password mailbox to see its status here."
            />
          )}
          {accounts.length > visibleMailboxCount && (
            <button
              className="btn secondary"
              type="button"
              onClick={() => setVisibleMailboxCount((count) => count + 24)}
            >
              Show more mailboxes ({visibleMailboxCount} of {accounts.length})
            </button>
          )}
        </section>
      </div>
      <section className="card panel">
        <div className="panel-head">
          <div>
            <h2>Campaign activity</h2>
            <p>
              Confirmed sends and remaining work from saved campaign records
            </p>
          </div>
        </div>
        <CampaignTable campaigns={campaigns} />
      </section>
    </>
  );
}
export function NotificationsPage() {
  const [events, setEvents] = useState<any[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const refresh = () =>
    appApi("notifications")
      .then((data) => setEvents(Array.isArray(data.events) ? data.events : []))
      .catch((e) =>
        setError(e.message || "Notifications could not be loaded."),
      );
  useEffect(() => {
    let live = true;
    appApi("notifications")
      .then((data) => {
        if (live) setEvents(Array.isArray(data.events) ? data.events : []);
      })
      .catch((e) => {
        if (live) setError(e.message || "Notifications could not be loaded.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  async function act(path: string, eventId?: string) {
    setError("");
    try {
      await appApi(path, eventId ? { eventId } : {});
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Notification action failed.");
    }
  }
  return (
    <>
      <Header
        title="Notifications"
        desc="Mailbox health alerts from this workspace."
        action={refresh}
        actionLabel="Refresh"
      />
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      <section className="card panel">
        {loading ? (
          <p role="status">Loading workspace notifications…</p>
        ) : !events.length ? (
          <Empty
            title="No notifications"
            text="Account connection and sync alerts will appear here when reported by the service."
          />
        ) : (
          events.map((event) => (
            <div className="notification-row" key={event.id}>
              <span className="notification-icon">
                <Bell size={17} />
              </span>
              <span>
                <b>
                  {event.accountEmail} · {event.status}
                </b>
                <small>
                  {event.message} ·{" "}
                  {event.createdAt
                    ? new Date(event.createdAt).toLocaleString("en", {
                        timeZone: "Africa/Lagos",
                      })
                    : ""}
                </small>
              </span>
              <span className="pill healthy">
                {event.resolvedAt ? "Resolved" : event.readAt ? "Read" : "New"}
              </span>
              {!event.readAt && (
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => void act("account/health/read", event.id)}
                >
                  Mark read
                </button>
              )}
              <button
                className="btn secondary"
                type="button"
                onClick={() => void act("notifications/delete", event.id)}
              >
                Delete
              </button>
            </div>
          ))
        )}
      </section>
    </>
  );
}
type ProfileDetails = { name: string; email: string; avatarUrl: string };
async function encodeProfilePhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This image could not be prepared.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let blob: Blob | null = null;
  for (const quality of [0.82, 0.72, 0.62, 0.52]) {
    blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (blob && blob.size <= 100 * 1024) break;
  }
  if (!blob || blob.size > 100 * 1024)
    throw new Error("Choose a smaller image (under 100 KB after compression).");
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("This image could not be read."));
    reader.onerror = () => reject(new Error("This image could not be read."));
    reader.readAsDataURL(blob!);
  });
}
function ProfileSettings() {
  const [profile, setProfile] = useState<ProfileDetails>({
      name: "",
      email: "",
      avatarUrl: "",
    }),
    [initialProfile, setInitialProfile] = useState<ProfileDetails | null>(null),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const [avatarChanged, setAvatarChanged] = useState(false),
    [photoBusy, setPhotoBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let data: any = null;
        const session = await fetch("/api/auth/session", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (session.ok) data = await session.json();
        if (!data?.user) {
          const response = await fetch("/api/state", {
            credentials: "same-origin",
            cache: "no-store",
          });
          if (response.ok) {
            const state = await response.json();
            data = {
              user: {
                name: state.viewerName || state.profileName || "",
                email: state.viewerEmail || "",
                photoUrl: state.viewerAvatarUrl || "",
              },
            };
          }
        }
        const user = data?.user || {},
          next = {
            name: typeof user.name === "string" ? user.name : "",
            email: typeof user.email === "string" ? user.email : "",
            avatarUrl: typeof user.photoUrl === "string" ? user.photoUrl : "",
          };
        if (active) {
          setProfile(next);
          setInitialProfile(next);
        }
      } catch {
        if (active)
          setError("Could not load profile details. Try refreshing this page.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  async function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setPhotoBusy(true);
    setError("");
    setSaved(false);
    try {
      const avatarUrl = await encodeProfilePhoto(file);
      setProfile((current) => ({ ...current, avatarUrl }));
      setAvatarChanged(true);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not use this image.",
      );
    } finally {
      setPhotoBusy(false);
    }
  }
  const profileDirty = Boolean(
    initialProfile &&
    (profile.name.trim().replace(/\s+/g, " ") !== initialProfile.name ||
      avatarChanged),
  );
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !profileDirty) return;
    const name = profile.name.trim().replace(/\s+/g, " ");
    if (!name || name.length > 100) {
      setError("Enter a profile name between 1 and 100 characters.");
      return;
    }
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const payload = {
        profileName: name,
        ...(avatarChanged ? { profileAvatarUrl: profile.avatarUrl } : {}),
      };
      const response = await fetch("/api/settings", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(result.error || "Could not save profile changes.");
      const next = { ...profile, name };
      setProfile(next);
      setInitialProfile(next);
      setAvatarChanged(false);
      window.dispatchEvent(
        new CustomEvent("sendar:profile-updated", { detail: next }),
      );
      setSaved(true);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save profile changes.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <form onSubmit={save}>
      <div className="profile-edit">
        <span className="profile-settings-avatar">
          {profile.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt="Profile photo"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span>{profileInitials(profile.name, profile.email)}</span>
          )}
        </span>
        <div>
          <b>{profile.name || "Your profile"}</b>
          <button
            className="btn secondary"
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={loading || photoBusy}
          >
            {photoBusy ? "Preparing photo…" : "Change photo"}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => void choosePhoto(event)}
          />
        </div>
      </div>
      {loading ? (
        <p role="status">Loading profile…</p>
      ) : (
        <div className="form-grid">
          <label className="form-label span-two">
            Full name
            <input
              autoComplete="name"
              value={profile.name}
              onChange={(event) => {
                setProfile((current) => ({
                  ...current,
                  name: event.target.value,
                }));
                setSaved(false);
              }}
              maxLength={100}
              required
            />
          </label>
          <label className="form-label span-two">
            Email address
            <input
              type="email"
              value={profile.email}
              readOnly
              aria-readonly="true"
            />
            <small>Your sign-in email is managed by your account.</small>
          </label>
        </div>
      )}
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      <div className="settings-save">
        <button
          className="btn primary"
          type="submit"
          disabled={loading || saving || !profileDirty}
        >
          {saving ? "Saving…" : "Save profile"}
        </button>
        <LogoutAction profile />
        {saved && (
          <span className="saved-note">
            <Check size={14} /> Profile updated
          </span>
        )}
      </div>
    </form>
  );
}
function WorkspacePreferences({ section }: { section: string }) {
  const [value, setValue] = useState<any>(null),
    [initialValue, setInitialValue] = useState<any>(null),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  useEffect(() => {
    let live = true;
    appApi("settings")
      .then((data) => {
        if (live) {
          const next = {
            workspaceName: data.workspaceName || "",
            cap: Number(data.cap || 40),
            openTracking: !!data.openTracking,
            planOpenTracking: !!data.planOpenTracking,
            includeSpamFolders: !!data.includeSpamFolders,
            healthNotificationEmail: data.healthNotificationEmail || "",
          };
          setValue(next);
          setInitialValue(next);
        }
      })
      .catch((e) => {
        if (live) setError(e.message || "Settings could not be loaded.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  const sectionKeys =
    section === "Workspace"
      ? ["workspaceName", "cap"]
      : section === "Tracking preferences"
        ? ["openTracking", "planOpenTracking"]
        : section === "Sync preferences"
          ? ["includeSpamFolders"]
          : section === "Notification preferences"
            ? ["healthNotificationEmail"]
            : [];
  const dirty = Boolean(
    value &&
    initialValue &&
    sectionKeys.some((key) => value[key] !== initialValue[key]),
  );
  function update(patch: any) {
    setValue((current: any) => ({ ...current, ...patch }));
    setSaved(false);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !value || !dirty) return;
    setSaving(true);
    setError("");
    setSaved(false);
    const patch =
      section === "Workspace"
        ? { workspaceName: value.workspaceName, cap: Number(value.cap) }
        : section === "Tracking preferences"
          ? {
              openTracking: value.openTracking,
              planOpenTracking: value.planOpenTracking,
            }
          : section === "Sync preferences"
            ? { includeSpamFolders: value.includeSpamFolders }
            : section === "Notification preferences"
              ? { healthNotificationEmail: value.healthNotificationEmail }
              : {};
    try {
      await appApi("settings", patch);
      setInitialValue(value);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }
  if (loading) return <p role="status">Loading workspace settings…</p>;
  if (section === "Tracking preferences")
    return <p>Email tracking is currently unavailable.</p>;
  if (section === "Notification preferences")
    return <p>Mailbox health alerts appear in Notifications.</p>;
  if (!value) return <p role="alert">{error || "Settings unavailable."}</p>;
  return (
    <form onSubmit={(event) => void save(event)}>
      {section === "Workspace" && (
        <>
          <label className="form-label">
            Workspace name
            <input
              value={value.workspaceName}
              maxLength={100}
              onChange={(e) => update({ workspaceName: e.target.value })}
            />
          </label>
          <label className="form-label">
            Daily sending cap
            <input
              type="number"
              min={1}
              max={40}
              value={value.cap}
              onChange={(e) => update({ cap: Number(e.target.value) })}
            />
          </label>
        </>
      )}
      {section === "Tracking preferences" && (
        <div className="settings-options">
          {[
            ["openTracking", "Track email opens"],
            ["planOpenTracking", "Track opens for campaign plans"],
          ].map(([key, label]) => (
            <label key={key}>
              <span>
                <b>{label}</b>
                <small>Uses the current workspace tracking setting.</small>
              </span>
              <input
                type="checkbox"
                checked={value[key]}
                onChange={(e) => update({ [key]: e.target.checked })}
              />
            </label>
          ))}
        </div>
      )}
      {section === "Sync preferences" && (
        <div className="settings-options">
          <label>
            <span>
              <b>Include Gmail Spam</b>
              <small>Include Spam when you sync a connected mailbox.</small>
            </span>
            <input
              type="checkbox"
              checked={value.includeSpamFolders}
              onChange={(e) => update({ includeSpamFolders: e.target.checked })}
            />
          </label>
        </div>
      )}
      {section === "Notification preferences" && (
        <label className="form-label">
          Account health alert email
          <input
            type="email"
            value={value.healthNotificationEmail}
            onChange={(e) =>
              update({ healthNotificationEmail: e.target.value })
            }
            placeholder="Optional email address"
          />
        </label>
      )}
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      <div className="settings-save">
        <button
          className="btn primary"
          type="submit"
          disabled={saving || !dirty}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
        {saved && (
          <span className="saved-note">
            <Check size={14} /> Saved to this workspace
          </span>
        )}
      </div>
    </form>
  );
}
export function SettingsPage() {
  const loc = useLocation(),
    navigate = useNavigate();
  const sections: { label: string; slug: string }[] = [
    { label: "Profile", slug: "profile" },
    { label: "Workspace", slug: "workspace" },
  ];
  const settingsRoot = loc.pathname.startsWith("/m/")
    ? "/m/settings"
    : "/app/settings";
  const tail = loc.pathname
    .slice(settingsRoot.length)
    .replace(/^\//, "")
    .split("/")[0];
  const selected =
    sections.find((section) => section.slug === tail)?.label || "Profile";
  useEffect(() => {
    if (tail && !sections.some((section) => section.slug === tail))
      navigate(settingsRoot + "/profile", { replace: true });
  }, [tail, settingsRoot, navigate]);

  return (
    <>
      <Header
        title="Settings"
        desc="Manage your personal and workspace preferences."
      />
      <div className="settings-layout">
        <aside className="card settings-nav">
          {sections.map((section) => (
            <Link
              key={section.slug}
              className={selected === section.label ? "selected" : ""}
              to={settingsRoot + "/" + section.slug}
            >
              {section.label}
            </Link>
          ))}
        </aside>
        <section className="card panel settings-content">
          <div className="panel-head">
            <div>
              <h2>{selected}</h2>
              <p>
                Update your {selected.toLowerCase()} information and
                preferences.
              </p>
            </div>
          </div>
          {selected === "Profile" ? (
            <ProfileSettings />
          ) : (
            <WorkspacePreferences section={selected} />
          )}
        </section>
      </div>
    </>
  );
}
const frameDestinations: Record<string, string> = {
  overview: "/app/overview",
  inbox: "/app/inbox",
  contacts: "/app/contacts",
  drafts: "/app/drafts",
  "connected accounts": "/app/accounts",
  sending: "/app/sending",
  analytics: "/app/analytics",
  notifications: "/app/notifications",
  settings: "/app/settings/profile",
  privacy: "/app/settings/privacy",
};
function frameDestination(name: string, mode = "desktop") {
  const lower = name.toLowerCase();
  const prefix = mode === "mobile" ? "/m" : "/app";
  if (lower.includes("sign in"))
    return mode === "mobile" ? "/m/auth/sign-in" : "/auth/sign-in";
  if (lower.includes("create account"))
    return mode === "mobile"
      ? "/m/auth/create-account"
      : "/auth/create-account";
  if (lower.includes("forgot password"))
    return mode === "mobile"
      ? "/m/auth/forgot-password"
      : "/auth/forgot-password";
  if (lower.includes("reset password"))
    return mode === "mobile"
      ? "/m/auth/reset-password"
      : "/auth/reset-password";
  const candidates: [string, string][] = [
    ["connected accounts", "accounts"],
    ["mailbox", "accounts"],
    ["account", "accounts"],
    ["contacts", "contacts"],
    ["contact", "contacts"],
    ["draft", "drafts"],
    ["conversation", "inbox"],
    ["reply", "inbox"],
    ["inbox", "inbox"],
    ["overview", "overview"],
    ["analytics", "analytics"],
    ["notification", "notifications"],
    ["sending", "sending"],
    ["campaign", "sending"],
    ["privacy", "settings"],
    ["settings", "settings"],
    ["delete", "settings"],
  ];
  const area = candidates.find(([key]) => lower.includes(key))?.[1];
  const target = area ? frameDestinations[area] : undefined;
  return target ? prefix + target.slice(4) : prefix + "/overview";
}
function frameState(label: string) {
  const value = label.toLowerCase();
  if (value.includes("skeleton") || value.includes("loading")) return "loading";
  if (value.includes("empty") || value.includes("no results")) return "empty";
  if (
    value.includes("success") ||
    value.includes("sent") ||
    value.includes("saved") ||
    value.includes("connected")
  )
    return "success";
  if (
    value.includes("warning") ||
    value.includes("poor health") ||
    value.includes("restriction") ||
    value.includes("rate limit") ||
    value.includes("cooldown") ||
    value.includes("uncertain")
  )
    return "warning";
  if (
    value.includes("error") ||
    value.includes("failed") ||
    value.includes("offline") ||
    value.includes("denied") ||
    value.includes("expired") ||
    value.includes("invalid") ||
    value.includes("timeout") ||
    value.includes("disconnected")
  )
    return "error";
  return "default";
}
function frameDescription(state: string, area: string, label: string) {
  const value = label.toLowerCase();
  if (state === "loading")
    return `Fetching the latest ${area.toLowerCase()} information.`;
  if (state === "empty")
    return value.includes("no results")
      ? "Try a different search or clear your filters."
      : `There is nothing in ${area.toLowerCase()} yet. Add an item to get started.`;
  if (value.includes("permission denied"))
    return `You don't have permission to access ${area.toLowerCase()}. Contact your workspace administrator.`;
  if (value.includes("authentication expired"))
    return "Your session has expired. Sign in again to continue.";
  if (value.includes("offline"))
    return "You appear to be offline. Check your connection and try again.";
  if (value.includes("invalid credentials"))
    return "The saved credentials could not be verified. Update the account details to continue.";
  if (state === "success")
    return `Your ${area.toLowerCase()} update completed successfully.`;
  if (state === "warning")
    return `Review this ${area.toLowerCase()} warning before continuing.`;
  if (state === "error")
    return `We could not complete this ${area.toLowerCase()} request. Review the details and try again.`;
  return `Preview of the ${label.toLowerCase()} step in this Sendar flow.`;
}
function frameSurface(area: string): ReactNode {
  switch (area.toLowerCase()) {
    case "overview":
      return <OverviewPage />;
    case "inbox":
      return (
        <Suspense fallback={<p role="status">Loading page…</p>}>
          <InboxPage />
        </Suspense>
      );
    case "contacts":
      return <ContactsPage />;
    case "drafts":
      return (
        <Suspense fallback={<p role="status">Loading page…</p>}>
          <DraftsPage />
        </Suspense>
      );
    case "connected accounts":
      return <AccountsPage />;
    case "sending":
      return <SendingPage />;
    case "manual sending":
      return <ManualSendingPage />;
    case "analytics":
      return <AnalyticsPage />;
    case "notifications":
      return <NotificationsPage />;
    case "settings":
      return <SettingsPage />;
    case "compose":
      return (
        <Suspense fallback={<p role="status">Loading page…</p>}>
          <ComposePage />
        </Suspense>
      );
    default:
      return null;
  }
}
function prototypeArea(label: string) {
  const value = label.toLowerCase();
  if (value.includes("overview")) return "Overview";
  if (
    value.includes("inbox") ||
    value.includes("reply") ||
    value.includes("conversation")
  )
    return "Inbox";
  if (value.includes("contact")) return "Contacts";
  if (value.includes("draft")) return "Drafts";
  if (
    value.includes("account") ||
    value.includes("mailbox") ||
    value.includes("disconnect") ||
    value.includes("oauth")
  )
    return "Connected accounts";
  if (value.includes("sending") || value.includes("campaign")) return "Sending";
  if (value.includes("analytics")) return "Analytics";
  if (value.includes("notification")) return "Notifications";
  if (
    value.includes("settings") ||
    value.includes("privacy") ||
    value.includes("delete")
  )
    return "Settings";
  if (value.includes("compose") || value.includes("choose mailbox"))
    return "Compose";
  return "";
}
function frameHeading(state: string, area: string, label: string) {
  const value = label.toLowerCase();
  if (state === "loading") return `Loading ${area.toLowerCase()}...`;
  if (state === "empty")
    return value.includes("no results")
      ? "No results found"
      : `No ${area.toLowerCase()} yet`;
  if (state === "success")
    return value === "connected" ? "Mailbox connected" : "Success";
  if (state === "warning") return label;
  if (state === "error") return label;
  return label;
}
export function StateScreen() {
  const loc = useLocation();
  const frame = screens.find((item) => item.route === loc.pathname);
  const parts = frame?.name.split(" / ") || [];
  const area = parts[1] || "Workspace";
  const label = parts.slice(2).join(" / ") || "Screen";
  const prototype = frame?.page.startsWith("08") || false;
  const mode = frame?.mode || "desktop";
  const surfaceArea = prototype ? prototypeArea(label) : area;
  const surface = frameSurface(surfaceArea);
  const darkFrame = label.toLowerCase().includes("dark mode");
  const populated = !prototype && (frame?.status === "Populated" || darkFrame);
  const directPrototype =
    prototype &&
    [
      "overview",
      "inbox",
      "contacts",
      "drafts",
      "connected accounts",
      "sending",
      "analytics",
      "notifications",
      "settings",
    ].includes(label.toLowerCase());

  if (surface && (populated || prototype)) {
    return (
      <div
        className="state-source-screen"
        data-figma-id={frame?.figmaId}
        data-figma-mode={mode}
      >
        {prototype && !directPrototype && (
          <div className="prototype-context">
            <span>Prototype flow preview</span>
            <b>{label}</b>
          </div>
        )}
        {surface}
      </div>
    );
  }

  const state = frameState(frame?.status || label);
  const destination = frameDestination(frame?.name || "overview", mode);
  const icon =
    state === "success" ? (
      <CheckCircle2 size={22} />
    ) : state === "warning" || state === "error" ? (
      <AlertCircle size={22} />
    ) : state === "loading" ? (
      <Mail size={22} />
    ) : prototype ? (
      <Activity size={22} />
    ) : (
      <Inbox size={22} />
    );
  const heading = prototype ? label : area;
  const stateTitle = prototype
    ? "Prototype step"
    : frameHeading(state, area, label);

  return (
    <div
      className="catalog-state-screen"
      data-figma-id={frame?.figmaId}
      data-figma-mode={mode}
    >
      <div className="page-heading state-page-heading">
        <div>
          <h1>{heading}</h1>
        </div>
      </div>
      <section
        className={`card panel state-frame state-${state}${prototype ? " state-prototype" : ""}`}
        aria-live="polite"
      >
        {state === "loading" ? (
          <>
            <div className="state-message">
              <span className="state-icon">{icon}</span>
              <div>
                <h2>{frameHeading(state, area, label)}</h2>
                <p>{frameDescription(state, area, label)}</p>
              </div>
            </div>
            <div
              className="state-skeleton"
              role="status"
              aria-label={frame?.name || "Loading"}
            >
              {[0, 1, 2, 3, 4].map((row) => (
                <div className="state-skeleton-row" key={row}>
                  <i />
                  <i />
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="state-demo">
            <span className="state-icon">{icon}</span>
            <span className="state-label">{frame?.name || "Sendar frame"}</span>
            <h2>{stateTitle}</h2>
            <p>{frameDescription(state, area, label)}</p>
            <div className="state-actions">
              <Link className="btn primary" to={destination}>
                {mode === "mobile"
                  ? "Open screen"
                  : `Open ${area === "Prototype" ? "flow destination" : area}`}
              </Link>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: any;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Toast({ onClose }: { onClose: () => void }) {
  return (
    <div className="toast">
      <CheckCircle2 size={17} /> Contact added successfully{" "}
      <button onClick={onClose}>
        <X size={15} />
      </button>
    </div>
  );
}
export const InboxPage = lazy(() =>
  import("./InboxPage").then((m) => ({ default: m.InboxPage })),
);
export const ComposePage = lazy(() =>
  import("./ComposeDrafts").then((m) => ({ default: m.ComposePage })),
);
export const DraftsPage = lazy(() =>
  import("./ComposeDrafts").then((m) => ({ default: m.DraftsPage })),
);

function UploadedSettings() {
  const initial = {
    workspaceName: "",
    profileName: "",
    healthNotificationEmail: "",
    includeSpamFolders: false,
  };
  const [value, setValue] = useState(initial),
    [savedValue, setSavedValue] = useState<typeof initial | null>(null);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState(false),
    [confirmation, setConfirmation] = useState("");
  const root = workspacePrefix(useLocation().pathname);
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([appApi("settings"), appApi("auth/session")])
      .then(([settings, session]) => {
        if (!live) return;
        const current = {
          workspaceName:
            settings.workspaceName || session.workspace?.name || "",
          profileName: session.user?.name || "",
          healthNotificationEmail: settings.healthNotificationEmail || "",
          includeSpamFolders: !!settings.includeSpamFolders,
        };
        setValue(current);
        setSavedValue(current);
      })
      .catch((reason) => {
        if (live) setError(reason.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  const dirty =
    !!savedValue && JSON.stringify(value) !== JSON.stringify(savedValue);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await appApi("settings", value);
      setSavedValue(value);
      setNotice("Settings saved.");
      window.dispatchEvent(
        new CustomEvent("sendar:profile-updated", {
          detail: { name: value.profileName },
        }),
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Settings could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (confirmation !== "DELETE" || busy) return;
    setBusy(true);
    setError("");
    try {
      await appApi("account/delete", { confirmation });
      window.location.assign("/sendar/signin?deleted=1");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Account could not be deleted.",
      );
      setBusy(false);
    }
  }
  return (
    <div className="uploaded-overview">
      <Header title="Settings" desc="Make Sendar work your way." />
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <section className="card panel" role="status">
          <span className="uploaded-skeleton" />
          Loading your settings…
        </section>
      ) : (
        <>
          <form
            onSubmit={(event) => void save(event)}
            className="uploaded-settings-form"
          >
            <section className="card panel uploaded-settings-fields">
              <h2>Workspace and profile</h2>
              <label className="form-label">
                Workspace name
                <input
                  required
                  maxLength={100}
                  disabled={busy}
                  value={value.workspaceName}
                  onChange={(event) =>
                    setValue({ ...value, workspaceName: event.target.value })
                  }
                />
              </label>
              <label className="form-label">
                Your name
                <input
                  required
                  maxLength={100}
                  disabled={busy}
                  value={value.profileName}
                  onChange={(event) =>
                    setValue({ ...value, profileName: event.target.value })
                  }
                />
              </label>
              <label className="form-label">
                Health alert email
                <input
                  type="email"
                  maxLength={254}
                  placeholder="Optional"
                  disabled={busy}
                  value={value.healthNotificationEmail}
                  onChange={(event) =>
                    setValue({
                      ...value,
                      healthNotificationEmail: event.target.value,
                    })
                  }
                />
              </label>
            </section>
            <section className="card panel uploaded-settings-fields">
              <h2>Mailbox preferences</h2>
              <label className="uploaded-switch-label">
                <input
                  className="uploaded-switch"
                  type="checkbox"
                  disabled={busy}
                  checked={value.includeSpamFolders}
                  onChange={(event) =>
                    setValue({
                      ...value,
                      includeSpamFolders: event.target.checked,
                    })
                  }
                />
                Include replies in Spam folders
              </label>
              <label className="uploaded-switch-label">
                <input
                  className="uploaded-switch"
                  type="checkbox"
                  checked
                  disabled
                />
                Include replies sent from Gmail or mobile
              </label>
              <p className="uploaded-preference-note">
                Sent replies are included when you sync your mailboxes.
              </p>
              <h2>Free access</h2>
              <p>Paid plans are planned for later.</p>
            </section>
            <div className="card uploaded-save-bar">
              <p role="status">
                {notice || (dirty ? "Unsaved changes" : "All changes saved")}
              </p>
              <div className="inline-actions">
                <button
                  className="btn secondary"
                  type="button"
                  disabled={!dirty || busy}
                  onClick={() => {
                    if (savedValue) setValue(savedValue);
                    setError("");
                    setNotice("");
                  }}
                >
                  Discard
                </button>
                <button
                  className="btn primary"
                  type="submit"
                  disabled={!dirty || busy}
                >
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </div>
            </div>
          </form>
          <section className="card panel uploaded-settings-fields">
            <h2>Account security</h2>
            <div className="inline-actions">
              <LogoutAction profile />
              <button
                className="btn danger"
                type="button"
                onClick={() => {
                  setConfirmation("");
                  setDeleting(true);
                }}
              >
                Delete account
              </button>
            </div>
          </section>
          <details
            className="card panel uploaded-advanced-settings"
            onToggle={(event) => setAdvanced(event.currentTarget.open)}
          >
            <summary>Profile photo and advanced settings</summary>
            {advanced && <ProfileSettings />}
            <div className="inline-actions">
              <Link className="btn secondary" to={root + "/settings/workspace"}>
                Sending cap
              </Link>
              <Link className="btn secondary" to={root + "/settings/sync"}>
                Sync preferences
              </Link>
            </div>
          </details>
        </>
      )}
      {deleting && (
        <Modal
          title="Delete your account?"
          onClose={() => {
            if (!busy) setDeleting(false);
          }}
        >
          <p>
            This removes your workspace and cannot be undone. Emails already in
            Gmail are not removed.
          </p>
          <label className="form-label">
            Type DELETE to confirm
            <input
              autoComplete="off"
              disabled={busy}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="profile-form-error">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => setDeleting(false)}
            >
              Keep account
            </button>
            <button
              className="btn danger"
              disabled={busy || confirmation !== "DELETE"}
              onClick={() => void remove()}
            >
              {busy ? "Deleting…" : "Delete account"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
