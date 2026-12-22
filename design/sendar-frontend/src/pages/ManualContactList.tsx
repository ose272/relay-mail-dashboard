import { useEffect, useState } from "react";
import { RotateCcw, Send } from "lucide-react";
import "./manualContacts.css";

type Contact = {
  id: string;
  email: string;
  name?: string;
  store?: string;
  planSubject?: string;
  planBody?: string;
};
const filters = ["All", "Sent", "Pending"] as const;
type Filter = typeof filters[number];
const modeKey = "sendar.manual.mode";
const filterKey = "sendar.manual.filter";
const progressKey = "sendar.manual.opened.v1";

export function readMode() {
  try {
    return sessionStorage.getItem(modeKey) === "manual" ? "manual" : "automatic";
  } catch { return "automatic"; }
}

export function rememberMode(mode: string) {
  try { sessionStorage.setItem(modeKey, mode); } catch { /* Session only. */ }
}

function readProgress() {
  try {
    const ids = JSON.parse(localStorage.getItem(progressKey) ?? "[]");
    if (!Array.isArray(ids)) throw new Error();
    return { ids: new Set<string>(ids), warning: false };
  } catch {
    return { ids: new Set<string>(), warning: true };
  }
}

function composer(contact: Contact) {
  const body = (contact.planBody || "").replace(
    /\{\{\s*(name|store|email)\s*\}\}/gi,
    (_, field: string) => contact[field.toLowerCase() as keyof Contact] || "",
  );
  return "mailto:" + encodeURIComponent(contact.email) +
    "?subject=" + encodeURIComponent(contact.planSubject || "") +
    "&body=" + encodeURIComponent(body);
}

export function ManualContactList({ contacts, loading }: { contacts: Contact[]; loading: boolean }) {
  const [filter, setFilter] = useState<Filter>(() => {
    try {
      return filters.find(value => value === sessionStorage.getItem(filterKey)) ?? "Pending";
    } catch { return "Pending"; }
  });
  const [{ ids, warning }, setProgress] = useState(readProgress);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === progressKey) setProgress(readProgress());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function update(action: "open" | "restore" | "all", id?: string) {
    // Lead IDs are unique across workspaces. Never save addresses or draft text.
    const next = warning ? new Set(ids) : readProgress().ids;
    if (action === "all") contacts.forEach(contact => next.delete(contact.id));
    else if (id && action === "open") next.add(id);
    else if (id) next.delete(id);
    try {
      localStorage.setItem(progressKey, JSON.stringify([...next]));
      setProgress({ ids: next, warning: false });
    } catch { setProgress({ ids: next, warning: true }); }
  }

  const sent = contacts.reduce((n, c) => n + Number(ids.has(c.id)), 0);
  const counts = { All: contacts.length, Sent: sent, Pending: contacts.length - sent };
  return (
    <div className="scout-queue">
      <div className="scout-tools">
        <small>Sent means the email link was opened. Delivery isn’t tracked.</small>
        <button type="button" className="btn secondary" disabled={loading || !sent}
          onClick={() => update("all")}>
          <RotateCcw size={14} aria-hidden="true" /> Restore all clicked
        </button>
      </div>
      {warning && <p role="alert">Browser storage is unavailable. Progress may be lost on refresh.</p>}
      <div className="scout-filters" role="group" aria-label="Filter contacts">
        {filters.map(value => (
          <button type="button" key={value} aria-pressed={filter === value}
            onClick={() => {
              setFilter(value);
              try { sessionStorage.setItem(filterKey, value); } catch { /* Keep in memory. */ }
            }}>
            <span>{value !== "All" && <i data-state={value} />}{value}</span>
            <strong>{counts[value].toLocaleString()}{loading && "…"}</strong>
          </button>
        ))}
      </div>
      {!counts[filter] && <p role="status" className="manual-contact-section-empty">
        {loading ? "Loading contacts…" : filter === "Sent" ? "No contacts opened yet." : "No pending contacts."}
      </p>}
      <ol className="scout-rows" aria-label={filter + " contacts"}>
        {contacts.map((contact, index) => {
          const opened = ids.has(contact.id);
          if (filter !== "All" && opened !== (filter === "Sent")) return null;
          return (
            <li key={contact.id} value={index + 1}>
              <span className="scout-number">{index + 1}.</span>
              {opened ? (
                <>
                  <span className="scout-opened">{contact.email}</span>
                  <button type="button" className="btn secondary"
                    aria-label={"Restore " + contact.email}
                    onClick={() => update("restore", contact.id)}>Restore</button>
                </>
              ) : (
                <a href={composer(contact)} onClick={() => update("open", contact.id)}>
                  {contact.email}<Send size={15} aria-hidden="true" />
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
