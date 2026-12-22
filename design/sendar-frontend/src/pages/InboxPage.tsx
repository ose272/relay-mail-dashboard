import { trashConversations } from "../lib/inbox-trash";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  Inbox,
  Mail,
  Plus,
  Search,
  Star,
  UserRound,
  AlertCircle,
  CheckCircle2,
  Send,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { workspacePrefix } from "../data/screens";
import { syncMailboxAccount } from "../lib/sync";
import { messageTextOnly } from "../../../../src/message-text.mjs";
import "./inbox-thread.css";
import "./inbox-selection.css";

type Message = {
  id: string;
  direction: "in" | "out";
  body: string;
  time: string;
  sendState?: string;
  senderEmail?: string;
  senderName?: string;
  canMoveToTrash?: boolean;
};
type Thread = {
  id: string;
  name: string;
  email: string;
  subject: string;
  unread: boolean;
  starred: boolean;
  archived: boolean;
  isCampaignReply?: boolean | number;
  tag?: string | null;
  messages: Message[];
};
type ApiError = Error & {
  status?: number;
  code?: string;
  data?: { results?: { id: string; ok: boolean; uncertain?: boolean }[] };
};
async function inboxApi(path: string, body?: unknown) {
  const method = body === undefined ? "GET" : "POST";
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch("/api/" + path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        signal: AbortSignal.timeout(35000),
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
      const error = new Error(
        typeof data.error === "string" ? data.error : "Inbox request failed.",
      ) as ApiError;
      error.status = response.status;
      error.code = data.code;
      error.data = data;
      throw error;
    } catch (error) {
      lastError = error;
      if (method !== "GET" || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Inbox request failed.");
}
function timeLabel(value?: string) {
  if (!value) return "";
  const received = new Date(value),
    today = new Date();
  if (!Number.isFinite(received.getTime())) return "";
  const older = received.toDateString() !== today.toDateString();
  return received.toLocaleString("en", {
    hour: "numeric",
    minute: "2-digit",
    ...(older
      ? {
          month: "short",
          day: "numeric",
          ...(received.getFullYear() !== today.getFullYear()
            ? { year: "numeric" }
            : {}),
        }
      : {}),
  });
}
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "U";
const draftKey = "sendar-reply-drafts";
function readDrafts(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem(draftKey) || "{}");
  } catch {
    return {};
  }
}
function writeDraft(threadId: string, value: string) {
  try {
    const drafts = readDrafts();
    if (value) drafts[threadId] = value;
    else delete drafts[threadId];
    sessionStorage.setItem(draftKey, JSON.stringify(drafts));
  } catch {
    /* keep current reply in memory */
  }
}

type InboxSnapshot = {
  threads: Thread[];
  hasMore: boolean;
  nextCursor: string;
  loadedOlder: boolean;
  listTop: number;
  pageTop: number;
};
// In-memory only: navigation can restore loaded pages without persisting email bodies to disk.
const inboxSnapshots = new Map<string, InboxSnapshot>();
const pendingTrash = new Set<string>();
const trashKey = (inbox: string, id: string) => inbox + ":" + id;
function updateSnapshots(
  inbox: string,
  removed: Set<string>,
  restore: Thread[] = [],
) {
  for (const [key, snapshot] of inboxSnapshots) {
    if (!key.startsWith(inbox + "?")) continue;
    const existing = new Set(snapshot.threads.map((thread) => thread.id));
    snapshot.threads = [
      ...snapshot.threads.filter((thread) => !removed.has(thread.id)),
      ...restore.filter(
        (thread) =>
          !existing.has(thread.id) &&
          (!key.includes("view=replies") || thread.isCampaignReply),
      ),
    ].sort((a, b) =>
      (b.messages?.[0]?.time || "").localeCompare(a.messages?.[0]?.time || ""),
    );
  }
}

export function InboxPage() {
  const { pathname, state } = useLocation(),
    navigate = useNavigate(),
    prefix = workspacePrefix(pathname),
    inbox = prefix + "/inbox",
    dedicated =
      pathname.endsWith("/conversation") || pathname.endsWith("/reply");
  const [params, setParams] = useSearchParams(),
    threadParam = params.get("thread"),
    query = params.get("q") || "",
    view = params.get("view") || "";
  const replyOnly = view === "replies";
  const dataset = useRef(replyOnly);
  const inboxPath = replyOnly ? "inbox?view=replies" : "inbox";
  const scrollKey = inbox + "?q=" + query + "&view=" + view;
  const cached = inboxSnapshots.get(scrollKey);
  const loadedOlder = useRef(cached?.loadedOlder ?? false);
  const loadingMoreRef = useRef(false);
  const [threads, setThreads] = useState<Thread[]>(cached?.threads ?? []),
    [detail, setDetail] = useState<Thread | null>(null),
    [loading, setLoading] = useState(!cached),
    [loadingMore, setLoadingMore] = useState(false),
    [hasMore, setHasMore] = useState(cached?.hasMore ?? false),
    [nextCursor, setNextCursor] = useState(cached?.nextCursor ?? ""),
    [detailLoading, setDetailLoading] = useState(false),
    [error, setError] = useState(""),
    [syncing, setSyncing] = useState(false),
    [syncNotice, setSyncNotice] = useState(""),
    [deletingId, setDeletingId] = useState(""),
    [selectedIds, setSelectedIds] = useState<string[]>([]),
    [bulkDeleting, setBulkDeleting] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const inboxRevision = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(cached?.listTop ?? 0);
  const pageScrollTop = useRef(cached?.pageTop ?? 0);
  const applyInboxResult = useCallback(
    (result: any, allowEmpty = false) => {
      const next: Thread[] = (
        Array.isArray(result.threads) ? result.threads : []
      ).filter(
        (thread: Thread) => !pendingTrash.has(trashKey(inbox, thread.id)),
      );
      const preserveOlder = loadedOlder.current && Boolean(result.hasMore);
      setThreads((current) => {
        if (!next.length && !allowEmpty && result.hasMore) return current;
        if (!preserveOlder || !next.length) return next;
        const ids = new Set(next.map((thread) => thread.id));
        const boundary = next.at(-1)?.messages?.[0]?.time || "";
        return [
          ...next,
          ...current.filter(
            (thread) =>
              !ids.has(thread.id) &&
              (!boundary || (thread.messages?.[0]?.time || "") <= boundary),
          ),
        ];
      });
      if (!preserveOlder) {
        loadedOlder.current = false;
        setHasMore(Boolean(result.hasMore));
        setNextCursor(
          typeof result.nextCursor === "string" ? result.nextCursor : "",
        );
      }
    },
    [inbox],
  );
  const refresh = useCallback(async () => {
    const revision = ++inboxRevision.current;
    const result = await inboxApi(inboxPath);
    if (revision !== inboxRevision.current) return;
    applyInboxResult(result);
  }, [applyInboxResult, inboxPath]);
  useEffect(() => {
    let active = true;
    const snapshot = inboxSnapshots.get(scrollKey);
    dataset.current = replyOnly;
    listScrollTop.current = snapshot?.listTop ?? 0;
    pageScrollTop.current = snapshot?.pageTop ?? 0;
    loadedOlder.current = snapshot?.loadedOlder ?? false;
    setThreads(snapshot?.threads ?? []);
    setHasMore(snapshot?.hasMore ?? false);
    setNextCursor(snapshot?.nextCursor ?? "");
    setLoading(!snapshot);
    setSelectedIds([]);
    const revision = ++inboxRevision.current;
    void inboxApi(inboxPath)
      .then((result) => {
        if (active && revision === inboxRevision.current)
          applyInboxResult(result, true);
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
  }, [applyInboxResult, inboxPath]);
  async function loadMore() {
    if (loadingMoreRef.current || !hasMore || !nextCursor) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError("");
    const revision = inboxRevision.current;
    try {
      const result = await inboxApi(
        inboxPath +
          (replyOnly ? "&" : "?") +
          "cursor=" +
          encodeURIComponent(nextCursor),
      );
      if (revision !== inboxRevision.current) return;
      loadedOlder.current = true;
      setThreads((current) => {
        const existing = new Set(current.map((thread) => thread.id));
        return [
          ...current,
          ...(Array.isArray(result.threads)
            ? result.threads.filter(
                (thread: Thread) =>
                  !existing.has(thread.id) &&
                  !pendingTrash.has(trashKey(inbox, thread.id)),
              )
            : []),
        ];
      });
      setHasMore(Boolean(result.hasMore));
      setNextCursor(
        typeof result.nextCursor === "string" ? result.nextCursor : "",
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Older conversations could not be loaded.",
      );
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }
  useLayoutEffect(() => {
    if (loading || dedicated || dataset.current !== replyOnly) return;
    const saved = inboxSnapshots.get(scrollKey);
    if (saved) {
      listScrollTop.current = saved.listTop;
      pageScrollTop.current = saved.pageTop;
    }
    if (listRef.current) listRef.current.scrollTop = listScrollTop.current;
    window.scrollTo({ top: pageScrollTop.current, behavior: "instant" });
  }, [loading, dedicated, scrollKey]);
  useLayoutEffect(() => {
    if (loading || dedicated) return;
    inboxSnapshots.set(scrollKey, {
      threads,
      hasMore,
      nextCursor,
      loadedOlder: loadedOlder.current,
      listTop: listScrollTop.current,
      pageTop: pageScrollTop.current,
    });
  }, [loading, dedicated, scrollKey, threads, hasMore, nextCursor]);
  useEffect(() => {
    if (loading || dedicated) return;
    const node = listRef.current;
    const save = () => {
      // Route changes can shrink the page before passive cleanup runs.
      // Never record that transient zero as the inbox position.
      if (window.location.pathname.replace(/\/$/, "") !== inbox) return;
      const currentFilters = new URLSearchParams(window.location.search);
      if (
        (currentFilters.get("view") || "") !== view ||
        (currentFilters.get("q") || "") !== query
      )
        return;
      if (node) listScrollTop.current = node.scrollTop;
      pageScrollTop.current = window.scrollY;
      const snapshot = inboxSnapshots.get(scrollKey);
      if (snapshot) {
        snapshot.listTop = listScrollTop.current;
        snapshot.pageTop = pageScrollTop.current;
      }
    };
    node?.addEventListener("scroll", save, { passive: true });
    window.addEventListener("scroll", save, { passive: true });
    return () => {
      node?.removeEventListener("scroll", save);
      window.removeEventListener("scroll", save);
    };
  }, [loading, dedicated, scrollKey]);
  useEffect(() => {
    const node = listRef.current;
    if (loading || dedicated) return;
    const loadIfNearEnd = () => {
      const nearNode =
        !!node && node.scrollHeight - node.scrollTop - node.clientHeight < 280;
      const nearPage =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 420;
      if (nearNode || nearPage) void loadMore();
    };
    node?.addEventListener("scroll", loadIfNearEnd, { passive: true });
    window.addEventListener("scroll", loadIfNearEnd, { passive: true });
    loadIfNearEnd();
    return () => {
      node?.removeEventListener("scroll", loadIfNearEnd);
      window.removeEventListener("scroll", loadIfNearEnd);
    };
  }, [loading, dedicated, hasMore, nextCursor, loadingMore]);
  const syncInProgress = useRef(false);
  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => {
      history.scrollRestoration = previous;
    };
  }, []);
  const refreshCurrentInbox = useRef(refresh);
  useLayoutEffect(() => {
    refreshCurrentInbox.current = refresh;
  }, [refresh]);
  const syncInbox = useCallback(
    async (automatic = false, signal?: AbortSignal) => {
      if (syncInProgress.current || signal?.aborted) return;
      syncInProgress.current = true;
      setSyncing(true);
      setError("");
      setSyncNotice("Checking connected mailboxes…");
      let imported = 0,
        checked = 0,
        skipped = 0,
        finished = 0,
        remaining = false;
      const failures: string[] = [];
      try {
        const result = await inboxApi("accounts");
        if (signal?.aborted) return;
        const accounts = (Array.isArray(result.accounts) ? result.accounts : [])
          .filter(
            (account: any) =>
              account.hasCredentials &&
              ["Connected", "IMAP only"].includes(account.connection) &&
              (!automatic || account.authType === "app_password"),
          )
          .sort((left: any, right: any) =>
            (left.lastSyncAt || "").localeCompare(right.lastSyncAt || ""),
          );
        let lastRefresh = 0;
        function showBatch(progress: { imported: number }) {
          if (
            !progress.imported ||
            signal?.aborted ||
            Date.now() - lastRefresh < 2000
          )
            return;
          lastRefresh = Date.now();
          void refreshCurrentInbox
            .current()
            .then(() => {
              if (!signal?.aborted)
                window.dispatchEvent(new CustomEvent("sendar:inbox-updated"));
            })
            .catch(() => {});
        }
        if (!accounts.length) {
          setSyncNotice("");
          if (!automatic)
            setError(
              "Connect a Gmail mailbox in Connected accounts before syncing.",
            );
          return;
        }
        let cursor = 0;
        const workers = Array.from(
          { length: Math.min(automatic ? 64 : 4, accounts.length) },
          async () => {
            while (cursor < accounts.length && !signal?.aborted) {
              const account = accounts[cursor++];
              try {
                const synced = await syncMailboxAccount(
                  String(account.id),
                  automatic ? 3 : 5,
                  { automatic, signal, onProgress: showBatch },
                );
                if (synced.skipped) {
                  skipped++;
                  continue;
                }
                imported += synced.imported;
                checked += synced.checked;
                remaining ||= !synced.caughtUp;
              } catch (cause) {
                if (!signal?.aborted)
                  failures.push(
                    account.email +
                      ": " +
                      (cause instanceof Error ? cause.message : "Sync failed."),
                  );
              } finally {
                finished++;
                if (!signal?.aborted)
                  setSyncNotice(
                    "Checking mailboxes · " +
                      finished +
                      " of " +
                      accounts.length +
                      " processed · " +
                      imported +
                      " conversation updates",
                  );
              }
            }
          },
        );
        await Promise.all(workers);
        if (signal?.aborted) return;
        await refreshCurrentInbox.current();
        window.dispatchEvent(new CustomEvent("sendar:inbox-updated"));
        const when = new Date().toLocaleTimeString("en", {
          hour: "numeric",
          minute: "2-digit",
        });
        if (skipped === accounts.length) {
          setSyncNotice(
            "Mailboxes were checked recently or are already syncing.",
          );
          return;
        }
        setSyncNotice(
          failures.length === accounts.length
            ? "Gmail sync could not finish."
            : accounts.length -
                failures.length -
                skipped +
                "/" +
                accounts.length +
                " mailboxes checked at " +
                when +
                " · " +
                imported +
                " conversation updates · " +
                checked.toLocaleString() +
                " messages checked" +
                (remaining ? " · More mail remains" : ""),
        );
        if (failures.length) setError(failures.join(" · "));
      } catch (cause) {
        if (!signal?.aborted) {
          setSyncNotice("");
          setError(
            cause instanceof Error ? cause.message : "Mailbox sync failed.",
          );
        }
      } finally {
        syncInProgress.current = false;
        if (!signal?.aborted) setSyncing(false);
      }
    },
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    const check = () => {
      if (document.visibilityState === "visible")
        void syncInbox(true, controller.signal);
    };
    check();
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [syncInbox]);
  const visible = useMemo(
    () =>
      threads.filter(
        (thread) =>
          (view !== "unread" || thread.unread) &&
          (view !== "starred" || thread.starred) &&
          (!replyOnly || !!thread.isCampaignReply) &&
          [
            thread.name,
            thread.email,
            thread.subject,
            thread.messages?.[0]?.body,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [threads, view, query],
  );
  const allVisibleSelected =
    visible.length > 0 &&
    visible.every((thread) => selectedIds.includes(thread.id));
  const toggleSelected = (id: string) =>
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  async function deleteSelected() {
    if (!selectedIds.length || bulkDeleting) return;
    if (
      !window.confirm(
        `Move ${selectedIds.length} conversation${selectedIds.length === 1 ? "" : "s"} to Gmail Trash?`,
      )
    )
      return;
    const ids = [...selectedIds];
    const removed = new Set(ids);
    const originals = threads.filter((thread) => removed.has(thread.id));
    for (const id of ids) pendingTrash.add(trashKey(inbox, id));
    ++inboxRevision.current;
    updateSnapshots(inbox, removed);
    setThreads((current) =>
      current.filter((thread) => !removed.has(thread.id)),
    );
    setSelectedIds([]);
    if (threadParam && removed.has(threadParam)) {
      setDetail(null);
      const next = new URLSearchParams(params);
      next.delete("thread");
      navigate({ pathname: inbox, search: next.toString() }, { replace: true });
    }
    setBulkDeleting(true);
    setError("");
    setSyncNotice("Moving conversations to Gmail Trash…");
    try {
      await trashConversations(
        ids,
        (chunk) =>
          inboxApi("threads/trash", { ids: chunk, confirmation: "TRASH" }),
        (completed, total) => {
          if (total > 50)
            setSyncNotice(
              `Moving conversations to Gmail Trash… ${completed} of ${total} processed`,
            );
        },
      );
      for (const id of ids) pendingTrash.delete(trashKey(inbox, id));
      setSyncNotice(ids.length + " conversation(s) moved to Gmail Trash.");
      window.dispatchEvent(new CustomEvent("sendar:inbox-updated"));
    } catch (error) {
      for (const id of ids) pendingTrash.delete(trashKey(inbox, id));
      const results = (error as ApiError).data?.results;
      const failedIds = new Set(
        results
          ? results.filter((result) => !result.ok).map((result) => result.id)
          : ids,
      );
      const restored = originals.filter((thread) => failedIds.has(thread.id));
      updateSnapshots(inbox, new Set(), restored);
      setThreads((current) => {
        const existing = new Set(current.map((thread) => thread.id));
        return [
          ...current,
          ...restored.filter((thread) => !existing.has(thread.id)),
        ].sort((a, b) =>
          (b.messages?.[0]?.time || "").localeCompare(
            a.messages?.[0]?.time || "",
          ),
        );
      });
      setSelectedIds([...failedIds]);
      setSyncNotice("");
      setError(
        error instanceof Error
          ? error.message
          : "Gmail did not confirm this move. Sync to check, or retry the remaining conversations.",
      );
    } finally {
      setBulkDeleting(false);
    }
  }
  const active = threadParam
    ? detail?.id === threadParam
      ? detail
      : threads.find((thread) => thread.id === threadParam) || null
    : visible[0] || null;
  useEffect(() => {
    if (!threadParam) {
      setDetail(null);
      return;
    }
    let live = true;
    setDetailLoading(true);
    setError("");
    void inboxApi("thread?id=" + encodeURIComponent(threadParam))
      .then((result) => {
        if (live) setDetail(result.thread || null);
      })
      .catch((e) => {
        if (live) {
          setDetail(null);
          setError(e.message);
        }
      })
      .finally(() => {
        if (live) setDetailLoading(false);
      });
    return () => {
      live = false;
    };
  }, [threadParam]);
  useEffect(() => {
    if (!threadParam) return;
    let live = true;
    const reload = () => {
      void inboxApi("thread?id=" + encodeURIComponent(threadParam))
        .then((result) => {
          if (live) setDetail(result.thread || null);
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    };
    const events = ["sendar:thread-replied", "sendar:inbox-updated"];
    for (const event of events) window.addEventListener(event, reload);
    return () => {
      live = false;
      for (const event of events) window.removeEventListener(event, reload);
    };
  }, [threadParam]);
  const conversation = dedicated ? detail : active;
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const conversationUrl = (thread: Thread, path = "/conversation") =>
    inbox + path + "?" + new URLSearchParams({ thread: thread.id }).toString();
  async function updateThread(thread: Thread, patch: Record<string, unknown>) {
    setError("");
    try {
      await inboxApi("thread/update", { id: thread.id, ...patch });
      await refresh();
      if (threadParam === thread.id) {
        const result = await inboxApi(
          "thread?id=" + encodeURIComponent(thread.id),
        );
        setDetail(result.thread || null);
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Conversation could not be updated.",
      );
    }
  }
  async function deleteMessage(thread: Thread, message: Message) {
    if (deletingId || !message.canMoveToTrash) return;
    setDeletingId(message.id);
    setError("");
    setSyncNotice("");
    try {
      await inboxApi("mail/message/trash", { messageId: message.id });
      const remaining = thread.messages.filter(
        (item) => item.id !== message.id,
      );
      setThreads((current) =>
        current.flatMap((item) =>
          item.id !== thread.id
            ? [item]
            : remaining.length
              ? [{ ...item, messages: remaining }]
              : [],
        ),
      );
      setDetail((current) =>
        current?.id === thread.id
          ? remaining.length
            ? { ...current, messages: remaining }
            : null
          : current,
      );
      setSyncNotice("Message moved to Gmail Trash.");
      window.dispatchEvent(new CustomEvent("sendar:inbox-updated"));
      if (!remaining.length && threadParam === thread.id)
        navigate(inbox, { replace: true });
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Message could not be moved to Gmail Trash.",
      );
    } finally {
      setDeletingId("");
    }
  }
  const preview = (thread: Thread) =>
    messageTextOnly(thread.messages?.[0]?.body || "")
      .replace(/\s+/g, " ")
      .trim() || "No message preview available.";
  const sendConfirmation = state?.mailSent === true && (
    <div className="notice success" role="status">
      <CheckCircle2 size={17} aria-hidden="true" />
      Email sent and confirmed by Gmail.
    </div>
  );
  if (loading)
    return (
      <>
        {sendConfirmation}
        <section className="card panel inbox-loading" role="status">
          Loading your conversations…
        </section>
      </>
    );
  if (dedicated) {
    const thread = conversation;
    const returnToInbox = {
      pathname: inbox,
      search: params.toString() ? `?${params.toString()}` : "",
    };
    if (detailLoading)
      return (
        <section className="card panel inbox-loading" role="status">
          Loading this conversation…
        </section>
      );
    return (
      <>
        <div className="page-heading">
          <div>
            <Link className="inbox-back" to={returnToInbox}>
              <ArrowLeft size={16} /> Back to inbox
            </Link>
            <h1>{thread?.subject || "Conversation"}</h1>
          </div>
        </div>
        {error && (
          <div className="inbox-feedback error" role="alert">
            <AlertCircle size={16} />
            {error}
          </div>
        )}
        {syncNotice && (
          <p className="saved-note" role="status">
            {syncNotice}
          </p>
        )}
        {thread ? (
          <section className="card conversation inbox-detail">
            <Conversation
              thread={thread}
              onUpdate={(patch) => void updateThread(thread, patch)}
              onDeleteMessage={(message) => void deleteMessage(thread, message)}
              deletingId={deletingId}
            />
            <Reply
              key={thread.id}
              thread={thread}
              initial={readDrafts()[thread.id] || ""}
            />
          </section>
        ) : (
          <section className="card panel">
            <Empty
              title="Conversation unavailable"
              text="This conversation is not in your workspace or could not be loaded."
            />{" "}
          </section>
        )}
      </>
    );
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE</div>
          <h1>Inbox</h1>
          <p>All your synced conversations from connected mailboxes.</p>
        </div>
        <div className="inline-actions">
          <button
            className="btn secondary"
            type="button"
            onClick={() => void syncInbox()}
            disabled={syncing}
          >
            <RefreshCw size={15} className={syncing ? "spin" : ""} />
            {syncing ? "Syncing…" : "Sync inboxes"}
          </button>
          <Link className="btn primary" to={prefix + "/compose"}>
            <Plus size={16} />
            Compose
          </Link>
        </div>
      </div>
      {sendConfirmation}
      {syncNotice && (
        <p className="saved-note" role="status">
          {syncNotice}
        </p>
      )}
      {error && (
        <div className="inbox-feedback error" role="alert">
          <AlertCircle size={16} />
          {error}
        </div>
      )}
      <div className="inbox-layout card">
        <div ref={listRef} className="inbox-list">
          <div className={"inbox-tools" + (showTools ? " tools-open" : "")}>
            <label className="field-search">
              <Search size={15} />
              <input
                aria-label="Search inbox"
                value={query}
                onChange={(event) => setFilter("q", event.target.value)}
                placeholder="Search inbox"
              />
            </label>
            <label className="inbox-select-all">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={(event) =>
                  setSelectedIds(
                    event.target.checked
                      ? visible.map((thread) => thread.id)
                      : [],
                  )
                }
              />
              Select all visible
            </label>
            {selectedIds.length > 0 && (
              <button
                className="btn danger"
                type="button"
                disabled={bulkDeleting}
                onClick={() => void deleteSelected()}
              >
                <Trash2 size={14} />
                {bulkDeleting
                  ? "Moving…"
                  : `Move to Gmail Trash (${selectedIds.length})`}
              </button>
            )}
          </div>
          <div className={"inbox-tabs" + (showTools ? " tools-open" : "")}>
            {[
              ["", "All mail"],
              ["unread", "Unread"],
              ["replies", "Replies"],
              ["starred", "Starred"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={view === key ? "chosen" : ""}
                aria-pressed={view === key}
                onClick={() => setFilter("view", key)}
              >
                {label}
                {key === "unread" && (
                  <span>
                    {threads.filter((thread) => thread.unread).length}
                  </span>
                )}
              </button>
            ))}
          </div>
          {visible.map((thread) => (
            <div
              className={
                "message-row " + (thread.id === active?.id ? "selected" : "")
              }
              key={thread.id}
            >
              <input
                className="inbox-row-checkbox"
                type="checkbox"
                aria-label={`Select ${thread.name || thread.email}`}
                checked={selectedIds.includes(thread.id)}
                onChange={() => toggleSelected(thread.id)}
              />
              <Link
                to={conversationUrl(thread)}
                onClick={() => {
                  if (thread.unread)
                    void updateThread(thread, { unread: false });
                }}
              >
                <span className="avatar avatar-blue">
                  {initials(thread.name)}
                </span>
                <span className="message-main">
                  <span className="message-title">
                    <b>{thread.name || thread.email}</b>
                    <small>{timeLabel(thread.messages?.[0]?.time)}</small>
                  </span>
                  <strong>{thread.subject || "No subject"}</strong>
                  <small>{preview(thread)}</small>
                </span>
                {Boolean(thread.unread) && (
                  <i className="unread-dot" aria-label="Unread" />
                )}
              </Link>
            </div>
          ))}
          {!visible.length && (
            <Empty
              title={
                replyOnly
                  ? "No scouting or follow-up replies yet"
                  : "No conversations found"
              }
              text={
                replyOnly
                  ? "Replies to your scouting plans and follow-ups appear here, whether read or unread. Sync your mailboxes to check for new replies."
                  : threads.length
                    ? "Try another search or inbox filter."
                    : "Sync a connected Gmail mailbox to load its conversations."
              }
            />
          )}
        </div>
        {active && (
          <section className="conversation">
            <Conversation
              thread={active}
              onUpdate={(patch) => void updateThread(active, patch)}
              onDeleteMessage={(message) => void deleteMessage(active, message)}
              deletingId={deletingId}
            />
            <div className="inbox-preview-actions">
              <Link className="btn secondary" to={conversationUrl(active)}>
                Open conversation <ArrowUpRight size={15} />
              </Link>
              <Link
                className="btn primary"
                to={conversationUrl(active, "/reply")}
              >
                <Send size={15} />
                Reply
              </Link>
            </div>
          </section>
        )}
      </div>
    </>
  );
}

function MessageBody({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const content = messageTextOnly(text);
  const preview = content
    .split("\n")
    .slice(0, 8)
    .join("\n")
    .slice(0, 640)
    .trimEnd();
  const longer = preview.length < content.length;
  const displayed = expanded || !longer ? content : preview + "…";
  return (
    <div className="thread-message-copy">
      {displayed ? (
        <p className="thread-message-text">{displayed}</p>
      ) : (
        <p className="inbox-empty-thread">No new message text.</p>
      )}
      {longer && (
        <button
          type="button"
          className="thread-message-expand"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function Conversation({
  thread,
  onUpdate,
  onDeleteMessage,
  deletingId,
}: {
  thread: Thread;
  onUpdate: (patch: Record<string, unknown>) => void;
  onDeleteMessage: (message: Message) => void;
  deletingId: string;
}) {
  const messages = thread.messages || [];
  return (
    <>
      <div className="conversation-head">
        <div>
          <h2>{thread.subject || "No subject"}</h2>
          <small>Inbox · {thread.email}</small>
        </div>
        <div className="inline-actions">
          <button
            type="button"
            className="icon-btn"
            aria-pressed={thread.starred}
            aria-label={
              thread.starred ? "Unstar conversation" : "Star conversation"
            }
            onClick={() => onUpdate({ starred: !thread.starred })}
          >
            <Star size={17} fill={thread.starred ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={thread.unread ? "Mark as read" : "Mark as unread"}
            onClick={() => onUpdate({ unread: !thread.unread })}
          >
            <Mail size={17} />
          </button>
        </div>
      </div>
      <div className="thread-messages">
        {messages.map((message) => {
          const outgoing = message.direction === "out",
            sender =
              message.senderName ||
              (outgoing ? "You" : thread.name || thread.email),
            address = message.senderEmail || (outgoing ? "" : thread.email);
          return (
            <article
              className={
                "thread-message " + (outgoing ? "outgoing" : "incoming")
              }
              key={message.id}
            >
              <div className="thread-message-heading">
                <b>
                  {sender} · {outgoing ? "Sent" : "Received"}
                </b>
                <div className="thread-message-actions">
                  <time>{timeLabel(message.time)}</time>
                  {message.canMoveToTrash && (
                    <button
                      type="button"
                      className="icon-btn thread-trash-button"
                      aria-label={`Move message from ${sender} to Gmail Trash`}
                      title="Move message to Gmail Trash"
                      disabled={deletingId !== ""}
                      onClick={() => onDeleteMessage(message)}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
              <p className="thread-address">
                {address}
                {outgoing ? " → " + thread.email : ""}
              </p>
              <MessageBody text={message.body || ""} />
              {outgoing &&
                message.sendState &&
                message.sendState !== "sent" && (
                  <small className="thread-send-state">
                    {message.sendState === "uncertain"
                      ? "Delivery needs review"
                      : message.sendState}
                  </small>
                )}
            </article>
          );
        })}
        {!messages.length && (
          <p className="inbox-empty-thread">
            No messages were returned for this conversation.
          </p>
        )}
      </div>
    </>
  );
}

function Reply({ thread, initial }: { thread: Thread; initial: string }) {
  const [text, setText] = useState(initial),
    [sending, setSending] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [requestId, setRequestId] = useState(""),
    [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    writeDraft(thread.id, text);
  }, [thread.id, text]);
  async function send(event: FormEvent<HTMLFormElement>, retry = false) {
    event.preventDefault();
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setError("");
    setNotice(
      retry
        ? "Retrying after your Sent-folder check…"
        : "Sending reply through Gmail…",
    );
    const id = requestId || crypto.randomUUID();
    setRequestId(id);
    try {
      const response = await inboxApi("reply", {
        id: thread.id,
        text: message,
        requestId: id,
        ...(retry ? { retryUncertain: true } : {}),
      });
      if (response.ok !== true)
        throw new Error("Gmail did not confirm delivery.");
      writeDraft(thread.id, "");
      setText("");
      setRequestId("");
      setUncertain(false);
      setNotice(
        response.sent ? "Reply sent and confirmed by Gmail." : "Reply queued.",
      );
      window.dispatchEvent(
        new CustomEvent("sendar:thread-replied", {
          detail: { threadId: thread.id },
        }),
      );
    } catch (e) {
      const apiError = e as ApiError;
      setNotice("");
      setError(apiError.message || "Reply could not be sent.");
      if (
        apiError.code === "REPLY_UNCERTAIN" ||
        apiError.code === "REPLY_STILL_SENDING" ||
        apiError.status === 502
      )
        setUncertain(true);
    } finally {
      setSending(false);
    }
  }
  return (
    <form
      className="reply-box"
      onSubmit={(event) => void send(event, uncertain)}
    >
      <textarea
        aria-label="Reply"
        placeholder="Reply to this conversation…"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setNotice("");
          setError("");
        }}
      />
      <div>
        <span
          role={error ? "alert" : "status"}
          className={error ? "reply-error" : ""}
        >
          {error ||
            notice ||
            "Your reply will be sent in this Gmail conversation."}
        </span>
        <button
          type="submit"
          className="btn primary"
          disabled={!text.trim() || sending}
        >
          {sending ? "Sending…" : uncertain ? "I checked Sent — retry" : "Send"}
        </button>
      </div>
      {uncertain && (
        <p className="reply-warning">
          Gmail did not confirm the earlier attempt. Check the sender’s Sent
          folder before retrying to avoid a duplicate.
        </p>
      )}
    </form>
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
