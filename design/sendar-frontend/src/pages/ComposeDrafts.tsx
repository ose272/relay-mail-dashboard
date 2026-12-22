import { useEffect, useState, type FormEvent } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  Archive,
  CheckCircle2,
  Edit2,
  FileText,
  Mail,
  PauseCircle,
  Plus,
  Save,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { workspacePrefix } from "../data/screens";
import {
  personalizationFields,
  personalizeMail,
} from "../../../../src/mail-personalization.mjs";

type Draft = {
  id: string;
  accountId: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  updatedAt?: string;
};
type Account = { id: string; email: string };
type Contact = { name: string; email: string; store: string };
type ScoutingPlan = {
  id: string;
  name: string;
  subject: string;
  body: string;
  archivedAt: string | null;
};
async function api(path: string, body?: unknown) {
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
      typeof data.error === "string" ? data.error : "Draft request failed.",
    );
  return data;
}
function prefix(pathname: string) {
  return workspacePrefix(pathname);
}

export function DraftsPage() {
  const { pathname } = useLocation(),
    root = prefix(pathname);
  const [drafts, setDrafts] = useState<Draft[]>([]),
    [plans, setPlans] = useState<ScoutingPlan[]>([]),
    [campaignSending, setCampaignSending] = useState(false),
    [query, setQuery] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [planEditor, setPlanEditor] = useState(false),
    [savingPlan, setSavingPlan] = useState(false),
    [planBusy, setPlanBusy] = useState("");
  const blankPlan = (): ScoutingPlan => ({
    id: "",
    name: "",
    subject: "",
    body: "",
    archivedAt: null,
  });
  const [plan, setPlan] = useState<ScoutingPlan>(blankPlan);
  async function refresh() {
    const [draftData, planData] = await Promise.all([
      api("drafts"),
      api("templates"),
    ]);
    setDrafts(Array.isArray(draftData.drafts) ? draftData.drafts : []);
    setPlans(Array.isArray(planData.templates) ? planData.templates : []);
    setCampaignSending(planData.campaignSending === true);
  }
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [draftData, planData] = await Promise.all([
          api("drafts"),
          api("templates"),
        ]);
        if (live) {
          setDrafts(Array.isArray(draftData.drafts) ? draftData.drafts : []);
          setPlans(Array.isArray(planData.templates) ? planData.templates : []);
          setCampaignSending(planData.campaignSending === true);
        }
      } catch (e) {
        if (live)
          setError(
            e instanceof Error
              ? e.message
              : "Drafts and scouting plans could not be loaded.",
          );
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  async function remove(id: string) {
    setError("");
    try {
      await api("draft/delete", { id });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Draft could not be deleted.");
    }
  }
  function openPlanEditor(value?: ScoutingPlan) {
    setPlan(value ? { ...value } : { ...blankPlan() });
    setPlanEditor(true);
    setError("");
  }
  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingPlan) return;
    setSavingPlan(true);
    setError("");
    try {
      const payload = {
        name: plan.name,
        subject: plan.subject,
        body: plan.body,
      };
      if (plan.id) await api("template/update", { ...payload, id: plan.id });
      else await api("template", payload);
      await refresh();
      setPlanEditor(false);
      setPlan(blankPlan());
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Scouting plan could not be saved.",
      );
    } finally {
      setSavingPlan(false);
    }
  }
  async function togglePlan(value: ScoutingPlan) {
    setPlanBusy(value.id);
    setError("");
    try {
      await api("template/status", { id: value.id, paused: !value.archivedAt });
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Scouting plan status could not be changed.",
      );
    } finally {
      setPlanBusy("");
    }
  }
  async function archivePlan(value: ScoutingPlan) {
    setPlanBusy(value.id);
    setError("");
    try {
      const result = await api("template/delete", { id: value.id });
      await refresh();
      if (result.archived)
        setError(
          "This plan is used by campaign history, so it was archived and can be restored.",
        );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Scouting plan could not be removed.",
      );
    } finally {
      setPlanBusy("");
    }
  }
  async function restorePlan(value: ScoutingPlan) {
    setPlanBusy(value.id);
    setError("");
    try {
      await api("template/restore", { id: value.id });
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Scouting plan could not be restored.",
      );
    } finally {
      setPlanBusy("");
    }
  }
  if (pathname.endsWith("/edit")) return <ComposePage />;
  const shown = drafts.filter((draft) =>
    [draft.subject, draft.to, draft.body, draft.from]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE</div>
          <h1>Drafts</h1>
          <p>Scouting plans: saved messages ready to send.</p>
        </div>
      </div>
      {error && (
        <p className="profile-form-error" role="alert">
          {error}
        </p>
      )}
      <section className="card panel">
        <div className="panel-head">
          <div>
            <h2>Scouting plans</h2>
            <p>
              Active plans are used by the campaign’s normal allocation.{" "}
              {campaignSending ? null : "Campaign sending is currently paused."}
            </p>
          </div>
          <button
            className="btn primary"
            type="button"
            onClick={() => openPlanEditor()}
          >
            <Plus size={16} />
            New scouting plan
          </button>
        </div>
        {planEditor && (
          <form
            className="card compose-card"
            onSubmit={(event) => void savePlan(event)}
          >
            <div className="panel-head">
              <div>
                <h3>
                  {plan.id ? "Edit scouting plan" : "Create scouting plan"}
                </h3>
                <p>
                  Use {"{{name}}"}, {"{{store}}"} or {"{{email}}"} to
                  personalize messages.
                </p>
              </div>
              <button
                className="btn secondary"
                type="button"
                onClick={() => setPlanEditor(false)}
                aria-label="Close plan editor"
              >
                <X size={16} />
              </button>
            </div>
            <label className="form-label">
              Plan name
              <input
                required
                maxLength={100}
                value={plan.name}
                onChange={(event) =>
                  setPlan((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                placeholder="Welcome outreach"
              />
            </label>
            <label className="form-label">
              Subject (optional)
              <input
                maxLength={200}
                value={plan.subject}
                onChange={(event) =>
                  setPlan((current) => ({
                    ...current,
                    subject: event.target.value,
                  }))
                }
                placeholder="A note for {{name}}"
              />
            </label>
            <label className="form-label">
              Message
              <textarea
                required
                rows={7}
                maxLength={20000}
                value={plan.body}
                onChange={(event) =>
                  setPlan((current) => ({
                    ...current,
                    body: event.target.value,
                  }))
                }
                placeholder="Hello {{name}},…"
              />
            </label>
            <div className="modal-actions">
              <button
                className="btn secondary"
                type="button"
                onClick={() => setPlanEditor(false)}
                disabled={savingPlan}
              >
                Cancel
              </button>
              <button
                className="btn primary"
                type="submit"
                disabled={savingPlan}
              >
                <Save size={15} />
                {savingPlan ? "Saving…" : "Save scouting plan"}
              </button>
            </div>
          </form>
        )}
        {loading ? (
          <p role="status">Loading scouting plans…</p>
        ) : plans.length ? (
          plans.map((item) => (
            <div className="draft-row" key={item.id}>
              <span className="draft-icon">
                <FileText size={18} />
              </span>
              <span>
                <b>{item.name}</b>
                <small>
                  {item.archivedAt
                    ? "Paused · excluded from new campaigns"
                    : "Active · eligible for campaign allocation"}
                  {item.subject ? ` · ${item.subject}` : ""}
                </small>
              </span>
              <span className="draft-actions">
                <button
                  className="btn secondary"
                  type="button"
                  disabled={!!planBusy}
                  onClick={() => openPlanEditor(item)}
                >
                  <Edit2 size={14} />
                  Edit
                </button>
                {item.archivedAt ? (
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={!!planBusy}
                    onClick={() => void restorePlan(item)}
                  >
                    <CheckCircle2 size={14} />
                    Restore
                  </button>
                ) : (
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={!!planBusy}
                    onClick={() => void togglePlan(item)}
                  >
                    <PauseCircle size={14} />
                    Pause
                  </button>
                )}
                <button
                  className="btn secondary"
                  type="button"
                  disabled={!!planBusy}
                  aria-label="Remove scouting plan"
                  onClick={() => void archivePlan(item)}
                >
                  <Archive size={14} />
                </button>
              </span>
            </div>
          ))
        ) : (
          <p className="overview-empty-note">
            No scouting plans yet. Create at least one to start a campaign.
          </p>
        )}
      </section>
      {drafts.length > 0 && (
        <section className="card panel">
          <div className="panel-head">
            <div>
              <h2>Saved direct messages</h2>
              <p>
                Continue a message you previously saved to send to one
                recipient.
              </p>
            </div>
          </div>
          <div className="toolbar">
            <label className="field-search">
              <input
                aria-label="Search drafts"
                placeholder="Search email drafts"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          {loading ? (
            <p role="status">Loading saved drafts…</p>
          ) : shown.length ? (
            shown.map((draft) => (
              <div className="draft-row" key={draft.id}>
                <span className="draft-icon">
                  <Mail size={18} />
                </span>
                <span>
                  <b>{draft.subject || "No subject"}</b>
                  <small>
                    To: {draft.to} · From: {draft.from}
                    {draft.updatedAt
                      ? " · Updated " +
                        new Date(draft.updatedAt).toLocaleString("en", {
                          timeZone: "Africa/Lagos",
                        })
                      : ""}
                  </small>
                </span>
                <span className="draft-actions">
                  <Link
                    className="btn secondary"
                    to={
                      root +
                      "/drafts/edit?draft=" +
                      encodeURIComponent(draft.id)
                    }
                  >
                    Continue editing
                  </Link>
                  <button
                    className="btn secondary"
                    type="button"
                    aria-label="Delete draft"
                    onClick={() => void remove(draft.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </span>
              </div>
            ))
          ) : (
            <p className="overview-empty-note">
              {drafts.length
                ? "No drafts match this search."
                : "No saved email drafts yet."}
            </p>
          )}
        </section>
      )}
    </>
  );
}

export function ComposePage() {
  const location = useLocation();
  const [params] = useSearchParams();
  return (
    <Composer
      key={location.key}
      root={prefix(location.pathname)}
      draftId={params.get("draft")}
      contactId={params.has("draft") ? null : params.get("contact")}
    />
  );
}

function Composer({
  root,
  draftId,
  contactId,
}: {
  root: string;
  draftId: string | null;
  contactId: string | null;
}) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>({
    id: draftId || crypto.randomUUID(),
    accountId: "",
    from: "",
    to: "",
    subject: "",
    body: "",
  });
  const [accounts, setAccounts] = useState<Account[]>([]),
    [directory, setDirectory] = useState<Contact[]>([]),
    [selectedContact, setSelectedContact] = useState<Contact | null>(null),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [sending, setSending] = useState(false),
    [submitted, setSubmitted] = useState(false),
    [requestId] = useState(() =>
      draftId && /^[a-f0-9-]{36}$/.test(draftId)
        ? draftId
        : crypto.randomUUID(),
    ),
    [feedback, setFeedback] = useState(""),
    [error, setError] = useState(""),
    [preview, setPreview] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [state, draftData, contactData] = await Promise.all([
          api("state"),
          draftId ? api("drafts") : null,
          contactId ? api("contact?id=" + encodeURIComponent(contactId)) : null,
        ]);
        const available: Account[] = (state.accounts || [])
          .filter((account: any) => account.hasCredentials && !account.paused)
          .map((account: any) => ({
            id: String(account.id),
            email: String(account.email),
          }));
        const people: Contact[] = (state.leads || []).map((lead: any) => ({
          name: String(lead.name || ""),
          email: String(lead.email || ""),
          store: String(lead.store || ""),
        }));
        if (!live) return;
        setAccounts(available);
        setDirectory(people);
        setSelectedContact(contactData?.contact || null);
        const saved = (draftData?.drafts || []).find(
          (item: Draft) => item.id === draftId,
        );
        if (saved)
          setDraft({
            ...saved,
            accountId:
              saved.accountId ||
              available.find((a) => a.email === saved.from)?.id ||
              "",
          });
        else if (available.length)
          setDraft((current) => ({
            ...current,
            accountId: available[0].id,
            from: available[0].email,
            to: contactData?.contact?.email || "",
          }));
      } catch (e) {
        if (live)
          setError(
            e instanceof Error ? e.message : "Could not load compose data.",
          );
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [draftId, contactId]);
  const selectedAccount = accounts.find(
    (account) => account.id === draft.accountId,
  );
  const contact = selectedContact ||
    directory.find(
      (item) => item.email.toLowerCase() === draft.to.trim().toLowerCase(),
    ) || { email: draft.to.trim(), name: "", store: "" };
  const missing = personalizationFields(
    draft.subject + "\n" + draft.body,
  ).filter((field) => !contact[field]);
  function update(field: keyof Draft, value: string) {
    setDraft((current) => ({
      ...current,
      [field]: value,
      ...(field === "accountId"
        ? {
            from: accounts.find((account) => account.id === value)?.email || "",
          }
        : {}),
    }));
    setFeedback("");
    setPreview(false);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || sending || submitted) return;
    setSaving(true);
    setError("");
    setFeedback("Saving draft to your workspace…");
    try {
      const result = await api("draft", {
        id: draft.id,
        accountId: draft.accountId,
        to: draft.to,
        subject: draft.subject,
        body: draft.body,
      });
      setDraft((current) => ({ ...current, id: result.id }));
      setFeedback("Draft saved to your private workspace.");
      navigate(root + "/drafts");
    } catch (e) {
      setFeedback("");
      setError(e instanceof Error ? e.message : "Draft could not be saved.");
    } finally {
      setSaving(false);
    }
  }
  async function send(form: HTMLFormElement | null) {
    if (
      sending ||
      saving ||
      submitted ||
      !selectedAccount ||
      !form?.reportValidity()
    )
      return;
    if (missing.length) {
      setError(
        "Add the missing personalization fields or remove them from the message.",
      );
      return;
    }
    setSending(true);
    setError("");
    setFeedback("Sending through Gmail…");
    try {
      const result = await api("message/send", {
        requestId,
        draftId: draft.id,
        mailboxId: draft.accountId,
        to: draft.to,
        subject: personalizeMail(draft.subject, contact),
        text: personalizeMail(draft.body, contact),
      });
      if (!result.sent && !result.queued)
        throw Error(
          "Gmail did not confirm this message. Check Sent before trying again.",
        );
      setSubmitted(true);
      if (result.sent) {
        const selection = result.threadId
          ? "?" + new URLSearchParams({ thread: result.threadId })
          : "";
        navigate(root + "/inbox" + selection, {
          replace: true,
          state: { mailSent: true },
        });
        return;
      }
      setFeedback(
        "Email queued. Sendar will send it when the mailbox is available.",
      );
    } catch (e) {
      setFeedback("");
      setError(e instanceof Error ? e.message : "Email could not be sent.");
    } finally {
      setSending(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE</div>
          <h1>{contactId ? "Direct message" : "Compose"}</h1>
          <p>
            {contactId
              ? "Send an email to the selected contact."
              : "Send an email or save it as a draft."}
          </p>
        </div>
      </div>
      {error && (
        <p role="alert" className="profile-form-error">
          {error}
        </p>
      )}
      {loading ? (
        <section className="card panel" role="status">
          Loading your mailboxes and contacts…
        </section>
      ) : !accounts.length ? (
        <section className="card panel">
          <p>Connect and verify a mailbox before composing a draft.</p>
          <Link className="btn primary" to={root + "/accounts"}>
            Connect mailbox
          </Link>
        </section>
      ) : (
        <form
          className="card compose-card"
          onSubmit={(event) => {
            if (contactId) {
              event.preventDefault();
              void send(event.currentTarget);
            } else void save(event);
          }}
        >
          <fieldset
            disabled={saving || sending || submitted}
            style={{ border: 0, padding: 0, minWidth: 0 }}
          >
            <label className="form-label">
              From
              <select
                required
                value={draft.accountId}
                onChange={(event) => update("accountId", event.target.value)}
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.email}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-label">
              To
              <input
                type="email"
                list="compose-recipient-list"
                required
                readOnly={Boolean(contactId)}
                value={draft.to}
                onChange={(event) => update("to", event.target.value)}
                placeholder="Choose a contact or enter an email"
              />
            </label>
            <datalist id="compose-recipient-list">
              {directory.map((item) => (
                <option key={item.email} value={item.email}>
                  {item.name}
                </option>
              ))}
            </datalist>
            <label className="form-label">
              Subject (optional)
              <input
                maxLength={200}
                value={draft.subject}
                onChange={(event) => update("subject", event.target.value)}
              />
            </label>
            <label className="form-label">
              Message
              <textarea
                aria-label="Message"
                rows={8}
                required
                maxLength={20000}
                value={draft.body}
                onChange={(event) => update("body", event.target.value)}
              />
            </label>
            <div className="compose-footer">
              <span>Use {"{Name}"} to insert the selected contact’s name.</span>
              <button
                type="button"
                className="btn secondary"
                onClick={() => update("body", draft.body + "{Name}")}
              >
                Insert name
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => setPreview(!preview)}
              >
                {preview ? "Hide preview" : "Preview"}
              </button>
              {!contactId && (
                <button
                  type="submit"
                  className="btn secondary"
                  disabled={!selectedAccount}
                >
                  {saving ? "Saving…" : "Save draft"}
                </button>
              )}
              <button
                type="button"
                className="btn primary"
                disabled={!selectedAccount}
                onClick={(event) => void send(event.currentTarget.form)}
              >
                <Send size={15} />
                {sending ? "Sending…" : "Send email"}
              </button>
            </div>
          </fieldset>
          {feedback && <p role="status">{feedback}</p>}
          {submitted && (
            <Link className="btn secondary" to={root + "/inbox"}>
              Back to inbox
            </Link>
          )}
          {preview && (
            <section className="card panel" aria-label="Personalized preview">
              {missing.length ? (
                <p role="status">
                  This contact has no {missing.join(", ")} value. Add it to the
                  contact record before sending a personalized message.
                </p>
              ) : (
                <>
                  {draft.subject.trim() && (
                    <h2>{personalizeMail(draft.subject, contact)}</h2>
                  )}
                  <p className="draft-preview-body">
                    {personalizeMail(draft.body, contact)}
                  </p>
                </>
              )}
            </section>
          )}
        </form>
      )}
    </>
  );
}
