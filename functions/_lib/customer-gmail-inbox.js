import {
  linkCampaignReplies,
  campaignReplySql,
} from "./customer-campaign-replies.js";
import { decryptCredential } from "./credentials.js";
import { refreshAccess } from "./customer-google-oauth.js";
import { providerJson } from "./google-identity.js";
import {
  fetchCustomerMailbox,
  moveCustomerMailboxThreadToTrash,
  createCustomerMailboxTrashSession,
} from "./gmail.js";
export class MailError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    Object.assign(this, details);
  }
}
const modify = "https://www.googleapis.com/auth/gmail.modify";
const providerId = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value);
export async function mailboxAccess(
  env,
  db,
  workspaceId,
  mailboxId,
  fetcher = fetch,
  needsModify = false,
) {
  const row = await db
    .prepare(
      "SELECT * FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status='connected'",
    )
    .bind(mailboxId, workspaceId)
    .first();
  if (!row) throw new MailError(404, "Connected mailbox not found.");
  const scopes = row.granted_scopes.split(/\s+/);
  if (needsModify && !scopes.includes(modify))
    throw new MailError(
      409,
      "Reconnect this mailbox and grant Gmail modification permission first.",
    );
  if (
    !scopes.includes(modify) &&
    !scopes.includes("https://www.googleapis.com/auth/gmail.readonly")
  )
    throw new MailError(
      409,
      "Reconnect this mailbox to grant Gmail read access.",
    );
  let access =
    Date.parse(row.access_expires_at) > Date.now() + 60000
      ? await decryptCredential(
          "google-mailbox:" + row.workspace_id + ":" + row.google_sub,
          row.access_ciphertext,
          env.GOOGLE_OAUTH_ENCRYPTION_KEY,
        )
      : await refreshAccess(env, db, row, fetcher);
  const call = async (path, init = {}) => {
    if (
      !path.startsWith("threads") &&
      !path.startsWith("profile") &&
      path !== "messages/send"
    )
      throw new MailError(400, "Unsupported Gmail operation.");
    const perform = () =>
      providerJson(
        fetcher,
        "https://gmail.googleapis.com/gmail/v1/users/me/" + path,
        {
          ...init,
          headers: {
            ...(init.headers || {}),
            Authorization: "Bearer " + access,
          },
        },
      );
    // A read may refresh once. Mutations never automatically repeat after dispatch.
    try {
      return await perform();
    } catch (e) {
      if ((init.method || "GET") === "GET" && e.status === 401) {
        access = await refreshAccess(env, db, row, fetcher);
        return perform();
      }
      throw e;
    }
  };
  return { row, call };
}
function header(message, key) {
  return (
    message.payload?.headers?.find((h) => h.name?.toLowerCase() === key)
      ?.value || ""
  );
}
function address(value) {
  const match = value.match(/<([^<>]+)>/);
  const email = (match ? match[1] : value).trim().toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? email : "";
}
function decoded(data) {
  if (typeof data !== "string" || data.length > 1500000) return "";
  try {
    return new TextDecoder().decode(
      Uint8Array.from(
        atob(data.replaceAll("-", "+").replaceAll("_", "/")),
        (c) => c.charCodeAt(0),
      ),
    );
  } catch {
    return "";
  }
}
function bodyText(payload) {
  if (!payload) return "";
  if (payload.mimeType === "text/plain") return decoded(payload.body?.data);
  const plain = (payload.parts || []).map(bodyText).filter(Boolean).join("\n");
  if (plain) return plain;
  if (payload.mimeType === "text/html")
    return decoded(payload.body?.data)
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<br\s*\/?>|<\/(?:p|div)>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replaceAll("&nbsp;", " ")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&");
  return "";
}
export function normalizeGmailThread(thread, mailboxEmail) {
  if (!providerId(thread.id) || !Array.isArray(thread.messages))
    throw new MailError(502, "Gmail returned an invalid conversation.");
  const messages = thread.messages
    .filter((m) => providerId(m.id) && !m.labelIds?.includes("DRAFT"))
    .map((m) => {
      const from = address(header(m, "from")),
        time = Number(m.internalDate);
      return {
        providerId: m.id,
        senderEmail: from,
        direction: from === mailboxEmail ? "out" : "in",
        body: bodyText(m.payload).slice(0, 100000),
        time: Number.isFinite(time) ? new Date(time).toISOString() : null,
        messageId: header(m, "message-id")
          .replace(/[\r\n]/g, "")
          .slice(0, 500),
        subject: header(m, "subject").slice(0, 500),
        unread: !!m.labelIds?.includes("UNREAD"),
        inbox: !!m.labelIds?.includes("INBOX"),
        trashed: !!m.labelIds?.includes("TRASH"),
        starred: !!m.labelIds?.includes("STARRED"),
      };
    })
    .filter((m) => m.senderEmail && m.time)
    .sort((a, b) => a.time.localeCompare(b.time));
  const incoming = messages.filter((m) => m.direction === "in"),
    latest = incoming.at(-1);
  if (!latest) return null;
  const last = messages.at(-1);
  return {
    providerId: thread.id,
    email: latest.senderEmail,
    name: latest.senderEmail,
    subject: messages.find((m) => m.subject)?.subject || "",
    inboundAt: latest.time,
    unread:
      latest.unread && !(last.direction === "out" && last.time >= latest.time),
    archived: !messages.some((m) => m.inbox),
    trashed: messages.every((m) => m.trashed),
    starred: messages.some((m) => m.starred),
    messages,
  };
}
export async function storeGmailThread(
  db,
  workspaceId,
  mailboxId,
  thread,
  mailboxEmail,
  syncStartedAt = new Date().toISOString(),
) {
  // Reconcile exact Message-IDs even in Sent-only threads, which have no incoming
  // reply and therefore are intentionally absent from the reply inbox.
  for (const message of thread.messages || []) {
    const match = header(message, "message-id").match(
        /^<([a-f0-9-]{36})@sendar\.com\.de>$/,
      ),
      time = Number(message.internalDate);
    if (
      match &&
      message.labelIds?.includes("SENT") &&
      address(header(message, "from")) === mailboxEmail &&
      Number.isFinite(time)
    ) {
      await db
        .prepare(
          "UPDATE customer_outbox SET status='sent',sent_at=?,provider_message_id=?,provider_thread_id=?,last_error=NULL WHERE id=? AND workspace_id=? AND mailbox_id=? AND recipient=? AND status='uncertain' AND started_at<=?",
        )
        .bind(
          new Date(time).toISOString(),
          message.id,
          thread.id,
          match[1],
          workspaceId,
          mailboxId,
          address(header(message, "to")),
          new Date(time + 120000).toISOString(),
        )
        .run();
    }
  }
  await db
    .prepare(
      "UPDATE customer_campaigns SET status='Complete',next_send_at=NULL WHERE workspace_id=? AND status='Needs review' AND prepared_count>=planned_sends AND NOT EXISTS(SELECT 1 FROM customer_outbox d WHERE d.workspace_id=customer_campaigns.workspace_id AND d.campaign_id=customer_campaigns.id AND d.status IN('queued','sending','uncertain'))",
    )
    .bind(workspaceId)
    .run();
  const data = normalizeGmailThread(thread, mailboxEmail);
  if (!data) return null;
  let prior = await db
    .prepare(
      "SELECT id FROM customer_mail_threads WHERE mailbox_id=? AND provider_id=? AND workspace_id=?",
    )
    .bind(mailboxId, data.providerId, workspaceId)
    .first();
  const id = prior?.id || crypto.randomUUID(),
    now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        "INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,unread,archived,trashed,starred,inbound_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(mailbox_id,provider_id) DO UPDATE SET email=excluded.email,name=excluded.name,subject=excluded.subject,unread=excluded.unread,archived=excluded.archived,trashed=CASE WHEN customer_mail_threads.trashed=1 AND customer_mail_threads.updated_at>? THEN 1 ELSE excluded.trashed END,starred=excluded.starred,inbound_at=excluded.inbound_at,updated_at=excluded.updated_at",
      )
      .bind(
        id,
        workspaceId,
        mailboxId,
        data.providerId,
        data.email,
        data.name,
        data.subject,
        Number(data.unread),
        Number(data.archived),
        Number(data.trashed),
        Number(data.starred),
        data.inboundAt,
        now,
        syncStartedAt,
      ),
  ]);
  // The mailbox sync lease serializes imports for this mailbox.
  if (!prior)
    prior = await db
      .prepare(
        "SELECT id FROM customer_mail_threads WHERE mailbox_id=? AND provider_id=? AND workspace_id=?",
      )
      .bind(mailboxId, data.providerId, workspaceId)
      .first();
  const savedId = prior?.id || id;
  for (let i = 0; i < data.messages.length; i += 50)
    await db.batch(
      data.messages
        .slice(i, i + 50)
        .map((m) =>
          db
            .prepare(
              "INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at,message_id) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(thread_id,provider_id) DO UPDATE SET body=excluded.body,sent_at=excluded.sent_at,message_id=CASE WHEN customer_mail_messages.message_id='' THEN excluded.message_id ELSE customer_mail_messages.message_id END",
            )
            .bind(
              crypto.randomUUID(),
              workspaceId,
              savedId,
              m.providerId,
              m.senderEmail,
              m.direction,
              m.body,
              m.time,
              m.messageId,
            ),
        ),
    );
  await linkCampaignReplies(
    db,
    workspaceId,
    mailboxId,
    savedId,
    (thread.messages || [])
      .filter((m) => Number.isFinite(Number(m.internalDate)))
      .map((m) => ({
        direction: address(header(m, "from")) === mailboxEmail ? "out" : "in",
        senderEmail: address(header(m, "from")),
        time: new Date(Number(m.internalDate)).toISOString(),
        references: [
          ...header(m, "in-reply-to").matchAll(/<[^<>\s]+>/g),
          ...header(m, "references").matchAll(/<[^<>\s]+>/g),
        ].map((match) => match[0]),
      })),
  );
  return savedId;
}
export async function customerInboxCursor(db, workspaceId, id) {
  return db
    .prepare(
      "SELECT t.id,COALESCE((SELECT MAX(m.sent_at) FROM customer_mail_messages m WHERE m.workspace_id=t.workspace_id AND m.thread_id=t.id),t.inbound_at,t.updated_at) AS sort_time FROM customer_mail_threads t WHERE t.workspace_id=? AND t.id=?",
    )
    .bind(workspaceId, id)
    .first();
}
export async function customerThreads(db, workspaceId, id, page) {
  // Replies are durable workspace records. Do not hide older conversations based on a rolling time window.
  const rows = (
    await db
      .prepare(
        "SELECT t.id,t.mailbox_id AS accountId,a.auth_type AS authType,t.email,t.name,t.subject,t.unread,t.archived,t.starred,t.tag,t.inbound_at AS inboundAt," +
          (page?.replyOnly ? "1" : page || id ? campaignReplySql : "NULL") +
          " AS isCampaignReply,m.id AS preview_id,m.sender_email AS preview_sender,m.direction AS preview_direction,m.body AS preview_body,m.sent_at AS preview_time FROM customer_mail_threads t JOIN customer_google_mailboxes a ON a.id=t.mailbox_id AND a.workspace_id=t.workspace_id LEFT JOIN customer_mail_messages m ON m.id=(SELECT last.id FROM customer_mail_messages last WHERE last.workspace_id=t.workspace_id AND last.thread_id=t.id ORDER BY last.sent_at DESC,last.id DESC LIMIT 1) WHERE t.workspace_id=? AND t.trashed=0 " +
          (page?.replyOnly ? "AND " + campaignReplySql + " " : "") +
          (page?.excludeArchived ? "AND t.archived=0 " : "") +
          (id ? "AND t.id=? " : "") +
          (page?.cursor
            ? "AND (COALESCE(m.sent_at,t.inbound_at,t.updated_at)<? OR (COALESCE(m.sent_at,t.inbound_at,t.updated_at)=? AND t.id>?)) "
            : "") +
          "ORDER BY COALESCE(m.sent_at,t.inbound_at,t.updated_at) DESC,t.id" +
          (page ? " LIMIT ?" : ""),
      )
      .bind(
        workspaceId,
        ...(id ? [id] : []),
        ...(page?.cursor
          ? [page.cursor.sort_time, page.cursor.sort_time, page.cursor.id]
          : []),
        ...(page ? [page.limit] : []),
      )
      .all()
  ).results;
  for (const row of rows) {
    row.messages = row.preview_id
      ? [
          {
            id: row.preview_id,
            senderEmail: row.preview_sender,
            direction: row.preview_direction,
            body: row.preview_body,
            time: row.preview_time,
          },
        ]
      : [];
    for (const k of Object.keys(row))
      if (k.startsWith("preview_")) delete row[k];
  }
  if (id && rows[0])
    rows[0].messages = (
      await db
        .prepare(
          "SELECT id,sender_email AS senderEmail,direction,body,sent_at AS time FROM customer_mail_messages WHERE workspace_id=? AND thread_id=? ORDER BY sent_at,id",
        )
        .bind(workspaceId, id)
        .all()
    ).results;
  if (id && rows[0]) {
    const pending = (
      await db
        .prepare(
          "SELECT id,body,status AS sendState,created_at AS time FROM customer_outbox WHERE workspace_id=? AND thread_id=? AND status IN('queued','sending','uncertain','failed') ORDER BY created_at DESC LIMIT 5",
        )
        .bind(workspaceId, id)
        .all()
    ).results;
    for (const p of pending) rows[0].messages.push({ ...p, direction: "out" });
    rows[0].messages.sort(
      (left, right) =>
        left.time.localeCompare(right.time) || left.id.localeCompare(right.id),
    );
  }
  return rows;
}
async function storeImapMailbox(
  db,
  workspaceId,
  mailboxId,
  mailboxEmail,
  messages,
  syncStartedAt = new Date().toISOString(),
) {
  // IMAP does not expose Gmail's internal thread ID. Join messages by RFC
  // Message-ID, In-Reply-To and References so replies stay in one conversation.
  const cleanId = (value) =>
    typeof value === "string" && value.length <= 500 && !/[\r\n]/.test(value)
      ? value.trim()
      : "";
  const parent = new Map();
  const find = (value) => {
    if (!parent.has(value)) parent.set(value, value);
    let root = value;
    while (parent.get(root) !== root) root = parent.get(root);
    let item = value;
    while (parent.get(item) !== item) {
      const next = parent.get(item);
      parent.set(item, root);
      item = next;
    }
    return root;
  };
  const join = (a, b) => {
    if (!a || !b) return;
    const ar = find(a),
      br = find(b);
    if (ar !== br) parent.set(br, ar);
  };
  const links = new Map();
  for (const message of messages) {
    const own = cleanId(message.messageId),
      refs = [...(message.references || []), message.inReplyTo]
        .map(cleanId)
        .filter(Boolean);
    if (own) {
      find(own);
      for (const ref of refs) join(own, ref);
      links.set(message, refs);
    }
  }
  const referenced = [
      ...new Set(
        [...links.values()]
          .flat()
          .concat(
            [...links.keys()].map((message) => cleanId(message.messageId)),
          ),
      ),
    ],
    existingThreadByMessage = new Map();
  for (let i = 0; i < referenced.length; i += 80) {
    const chunk = referenced.slice(i, i + 80),
      found = (
        await db
          .prepare(
            "SELECT m.message_id,t.provider_id FROM customer_mail_messages m JOIN customer_mail_threads t ON t.id=m.thread_id AND t.workspace_id=m.workspace_id WHERE m.workspace_id=? AND t.mailbox_id=? AND m.message_id IN (" +
              chunk.map(() => "?").join(",") +
              ")",
          )
          .bind(workspaceId, mailboxId, ...chunk)
          .all()
      ).results;
    for (const row of found)
      existingThreadByMessage.set(row.message_id, row.provider_id);
  }
  const groups = new Map();
  for (const message of messages) {
    if (!message.fromAddress || !message.date) continue;
    const own = cleanId(message.messageId),
      root = own ? find(own) : "",
      existing = [own, ...(links.get(message) || [])]
        .map((ref) => existingThreadByMessage.get(ref))
        .find(Boolean),
      providerId =
        existing ||
        message.providerThreadId ||
        "imap_" +
          (root || own || message.externalId)
            .replace(/[^A-Za-z0-9_-]/g, "_")
            .slice(0, 180);
    const group = groups.get(providerId) || {
      providerId,
      messages: [],
      email: "",
      name: "",
      subject: message.subject || "",
      inboundAt: "",
      inInbox: false,
      unread: false,
      trashed: false,
      trashCount: 0,
    };
    const direction =
      message.fromAddress.toLowerCase() === mailboxEmail.toLowerCase()
        ? "out"
        : "in";
    const item = {
      providerId: message.messageId || message.externalId,
      senderEmail: message.fromAddress,
      direction,
      body: message.text || "",
      time: message.date,
      messageId: message.messageId || "",
      inTrash: !!message.inTrash,
      replyKind: message.replyKind,
      references: [...(message.references || []), message.inReplyTo].filter(
        Boolean,
      ),
    };
    const index = group.messages.findIndex(
      (saved) => saved.providerId === item.providerId,
    );
    if (index < 0) group.messages.push(item);
    else
      group.messages[index] = {
        ...group.messages[index],
        ...item,
        inTrash: group.messages[index].inTrash || item.inTrash,
      };
    if (direction === "in" && message.date >= group.inboundAt) {
      group.email = message.fromAddress;
      group.name = message.fromName || message.fromAddress;
      group.inboundAt = message.date;
      group.unread = !!message.unread;
    }
    if (direction === "out" && !group.email && message.toAddresses?.length) {
      group.email = message.toAddresses[0];
      group.name = group.email;
    }
    if (message.inInbox || message.externalId.startsWith("INBOX:"))
      group.inInbox = true;
    if (message.inTrash) group.trashCount++;
    groups.set(providerId, group);
  }
  let count = 0;
  for (const group of groups.values()) {
    const prior = await db
      .prepare(
        "SELECT id,email,name,subject,inbound_at,unread,archived FROM customer_mail_threads WHERE mailbox_id=? AND provider_id=? AND workspace_id=?",
      )
      .bind(mailboxId, group.providerId, workspaceId)
      .first();
    if ((!group.email || !group.inboundAt) && !prior) continue;
    if (
      prior?.inbound_at &&
      (!group.inboundAt || prior.inbound_at > group.inboundAt)
    ) {
      Object.assign(group, {
        email: prior.email,
        name: prior.name,
        subject: prior.subject,
        inboundAt: prior.inbound_at,
        unread: prior.unread,
        inInbox: group.inInbox || !prior.archived,
      });
    }
    const id = prior?.id || crypto.randomUUID(),
      now = new Date().toISOString(),
      trashed =
        group.messages.length > 0 && group.trashCount === group.messages.length;
    const saved = await db
      .prepare(
        "INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,unread,archived,trashed,starred,inbound_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(mailbox_id,provider_id) DO UPDATE SET email=excluded.email,name=excluded.name,subject=excluded.subject,unread=excluded.unread,archived=excluded.archived,trashed=CASE WHEN customer_mail_threads.trashed=1 AND customer_mail_threads.updated_at>? THEN 1 ELSE excluded.trashed END,inbound_at=excluded.inbound_at,updated_at=excluded.updated_at RETURNING id",
      )
      .bind(
        id,
        workspaceId,
        mailboxId,
        group.providerId,
        group.email,
        group.name,
        group.subject,
        Number(group.unread),
        Number(!group.inInbox),
        Number(trashed),
        0,
        group.inboundAt || null,
        now,
        syncStartedAt,
      )
      .first();
    for (let i = 0; i < group.messages.length; i += 50) {
      const statements = group.messages
        .slice(i, i + 50)
        .map((message) =>
          db
            .prepare(
              "INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at,message_id) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(thread_id,provider_id) DO UPDATE SET body=excluded.body,message_id=CASE WHEN customer_mail_messages.message_id='' THEN excluded.message_id ELSE customer_mail_messages.message_id END",
            )
            .bind(
              crypto.randomUUID(),
              workspaceId,
              saved.id,
              message.providerId,
              message.senderEmail,
              message.direction,
              message.body,
              message.time,
              message.messageId,
            ),
        );
      if (statements.length === 1) await statements[0].run();
      else await db.batch(statements);
    }
    await linkCampaignReplies(
      db,
      workspaceId,
      mailboxId,
      saved.id,
      group.messages,
    );
    count++;
  }
  return count;
}
export async function syncCustomerMailbox({
  env,
  db,
  user,
  body,
  fetcher = fetch,
  mailboxFetcher = fetchCustomerMailbox,
}) {
  const automatic = body.manual !== true && body.mode === "inbox";
  if (body.manual !== true && !automatic)
    throw new MailError(400, "Mailbox sync must be explicitly triggered.");
  const mailboxId = body.accountId;
  if (typeof mailboxId !== "string" || mailboxId.length > 100)
    throw new MailError(400, "Choose a connected mailbox.");
  const spamPreference = await db
    .prepare(
      "SELECT value FROM customer_workspace_settings WHERE workspace_id=? AND key='includeSpamFolders'",
    )
    .bind(user.workspace_id)
    .first();
  const includeSpam = spamPreference?.value === "true";
  const owned = await db
    .prepare(
      "SELECT id,auth_type FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status='connected'",
    )
    .bind(mailboxId, user.workspace_id)
    .first();
  if (!owned) throw new MailError(404, "Connected mailbox not found.");
  if (automatic && owned.auth_type !== "app_password") return { skipped: true };
  const lease = crypto.randomUUID(),
    now = new Date().toISOString();
  const claim = await db
    .prepare(
      "UPDATE customer_google_mailboxes SET sync_lease=?,sync_lease_until=? WHERE id=? AND workspace_id=? AND status='connected' AND (sync_lease_until IS NULL OR sync_lease_until<?)" +
        (automatic
          ? " AND auth_type='app_password' AND (last_sync_at IS NULL OR last_sync_at<=?)"
          : ""),
    )
    .bind(
      lease,
      new Date(Date.now() + 300000).toISOString(),
      mailboxId,
      user.workspace_id,
      now,
      ...(automatic ? [new Date(Date.now() - 55_000).toISOString()] : []),
    )
    .run();
  if (!claim.meta?.changes)
    return automatic ? { skipped: true } : { busy: true };
  try {
    const row = await db
      .prepare(
        "SELECT * FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status='connected'",
      )
      .bind(mailboxId, user.workspace_id)
      .first();
    if (!row) throw new MailError(409, "Mailbox was disconnected during sync.");
    const ensureConnected = async () => {
      const active = await db
        .prepare(
          "SELECT id FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status='connected' AND sync_lease=?",
        )
        .bind(mailboxId, user.workspace_id, lease)
        .first();
      if (!active)
        throw new MailError(409, "Mailbox was disconnected during sync.");
    };
    if (row.auth_type === "app_password") {
      if (!row.app_password_ciphertext)
        throw new MailError(
          409,
          "Reconnect this mailbox with a new app password.",
        );
      const password = await decryptCredential(
        row.email,
        row.app_password_ciphertext,
        env.CREDENTIALS_ENCRYPTION_KEY,
      );
      let prior = {};
      if (row.sync_query === "app-password:all-mail" && row.sync_cursor) {
        try {
          prior = JSON.parse(row.sync_cursor) || {};
        } catch {
          prior = {};
        }
      }
      const result = await mailboxFetcher(row.email, password, prior, {
        includeSpam,
        repairRecent: body.repairRecent === true,
      });
      await ensureConnected();
      const count = await storeImapMailbox(
        db,
        user.workspace_id,
        row.id,
        row.email,
        result.messages,
        now,
      );
      await db
        .prepare(
          "UPDATE customer_mail_actions SET status='confirmed',confirmed_at=? WHERE workspace_id=? AND kind='trash' AND status='uncertain' AND thread_id IN(SELECT id FROM customer_mail_threads WHERE workspace_id=? AND mailbox_id=? AND trashed=1)",
        )
        .bind(now, user.workspace_id, user.workspace_id, row.id)
        .run();
      await db
        .prepare(
          "UPDATE customer_google_mailboxes SET last_sync_at=?,sync_cursor=?,sync_query=? WHERE id=? AND workspace_id=? AND sync_lease=?",
        )
        .bind(
          now,
          JSON.stringify(result.folders),
          "app-password:all-mail",
          row.id,
          user.workspace_id,
          lease,
        )
        .run();
      return {
        ok: true,
        synced: count,
        lastSyncAt: now,
        checked: result.checked ?? result.messages.length,
        bounces: 0,
        hasMore: !!result.hasMore,
        message: result.hasMore
          ? "Additional mail is available. Sync again to continue."
          : "All Mail and Spam synced.",
      };
    }
    const { call } = await mailboxAccess(
      env,
      db,
      user.workspace_id,
      mailboxId,
      fetcher,
    );
    // Search the entire Gmail mailbox, including Promotions, archived mail and Spam.
    // Trash stays excluded from the inbox view, but the cursor is durable and never time-bounded.
    const query =
      "in:anywhere -in:trash" +
      (includeSpam ? "" : " -in:spam") +
      (body.includeSent === false ? " -in:sent" : "");
    const url = new URLSearchParams({
      maxResults: "100",
      q: query,
      includeSpamTrash: String(includeSpam),
    });
    if (row.sync_query === query && row.sync_cursor)
      url.set("pageToken", row.sync_cursor);
    let listed;
    try {
      listed = await call("threads?" + url);
    } catch (error) {
      if (!url.has("pageToken") || ![400, 404].includes(error.status))
        throw error;
      await db
        .prepare(
          "UPDATE customer_google_mailboxes SET sync_cursor=NULL,sync_query=? WHERE id=? AND workspace_id=? AND sync_lease=?",
        )
        .bind(query, row.id, user.workspace_id, lease)
        .run();
      url.delete("pageToken");
      listed = await call("threads?" + url);
    }
    if (
      !Array.isArray(listed.threads) ||
      listed.threads.some((thread) => !providerId(thread?.id)) ||
      (listed.nextPageToken !== undefined &&
        typeof listed.nextPageToken !== "string")
    )
      throw new MailError(502, "Gmail returned an incomplete mailbox page.");
    let count = 0,
      checked = 0;
    const inspectPage = async (threads) => {
      for (const thread of threads) {
        const full = await call(
          "threads/" + encodeURIComponent(thread.id) + "?format=full",
        );
        await ensureConnected();
        if (full?.id !== thread.id || !Array.isArray(full.messages))
          throw new MailError(
            502,
            "Gmail returned an incomplete conversation.",
          );
        if (
          await storeGmailThread(
            db,
            user.workspace_id,
            row.id,
            full,
            row.email,
            now,
          )
        )
          count++;
        checked++;
      }
    };
    await inspectPage(listed.threads);
    // Page tokens are not a change feed. Recheck the newest page on each manual
    // continuation so mail arriving after an earlier page cannot sit behind a
    // stale token until an arbitrarily large historical scan finishes.
    if (body.manual === true && url.has("pageToken")) {
      const recent = await call(
        "threads?" +
          new URLSearchParams({
            maxResults: "100",
            q: query,
            includeSpamTrash: String(includeSpam),
          }),
      );
      if (
        !Array.isArray(recent.threads) ||
        recent.threads.some((thread) => !providerId(thread?.id))
      )
        throw new MailError(
          502,
          "Gmail returned an incomplete recent mailbox page.",
        );
      await inspectPage(recent.threads);
    }
    if (body.manual === true) {
      const uncertainActions = (
        await db
          .prepare(
            "SELECT a.id AS action_id,t.id AS thread_id,t.provider_id FROM customer_mail_actions a JOIN customer_mail_threads t ON t.id=a.thread_id AND t.workspace_id=a.workspace_id WHERE a.workspace_id=? AND t.mailbox_id=? AND a.kind='trash' AND a.status='uncertain' ORDER BY a.created_at LIMIT 50",
          )
          .bind(user.workspace_id, row.id)
          .all()
      ).results;
      for (const action of uncertainActions) {
        const full = await call(
          "threads/" + encodeURIComponent(action.provider_id) + "?format=full",
        );
        await ensureConnected();
        if (full?.id !== action.provider_id || !Array.isArray(full.messages))
          throw new MailError(
            502,
            "Gmail could not confirm the pending Trash status. Sync again to retry the check.",
          );
        const messages = full.messages.filter(
          (message) => !message.labelIds?.includes("DRAFT"),
        );
        if (
          messages.length &&
          messages.every((message) => message.labelIds?.includes("TRASH"))
        ) {
          await db.batch([
            db
              .prepare(
                "UPDATE customer_mail_threads SET trashed=1,updated_at=? WHERE id=? AND workspace_id=?",
              )
              .bind(now, action.thread_id, user.workspace_id),
            db
              .prepare(
                "UPDATE customer_mail_actions SET status='confirmed',confirmed_at=? WHERE id=? AND workspace_id=? AND status='uncertain'",
              )
              .bind(now, action.action_id, user.workspace_id),
          ]);
        } else if (
          messages.length &&
          messages.every((message) => !message.labelIds?.includes("TRASH"))
        ) {
          await db
            .prepare(
              "UPDATE customer_mail_actions SET status='failed' WHERE id=? AND workspace_id=? AND status='uncertain'",
            )
            .bind(action.action_id, user.workspace_id)
            .run();
        }
      }
    }
    // Gmail deletions are represented by the Trash label. Reconcile that label
    // during every manual sync so a message deleted on mobile or in Gmail
    // disappears from Sendar after Gmail confirms it.
    if (body.manual === true && !listed.nextPageToken) {
      const trashListed = await call(
        "threads?" +
          new URLSearchParams({
            maxResults: "100",
            q: "in:trash",
            includeSpamTrash: "true",
          }),
      );
      for (const trashThread of trashListed.threads || []) {
        if (!providerId(trashThread.id)) continue;
        const fullTrash = await call(
          "threads/" + encodeURIComponent(trashThread.id) + "?format=full",
        );
        const messages = Array.isArray(fullTrash.messages)
          ? fullTrash.messages.filter(
              (message) => !message.labelIds?.includes("DRAFT"),
            )
          : [];
        if (
          messages.length &&
          messages.every((message) => message.labelIds?.includes("TRASH"))
        )
          await db
            .prepare(
              "UPDATE customer_mail_threads SET trashed=1,updated_at=? WHERE workspace_id=? AND mailbox_id=? AND provider_id=?",
            )
            .bind(now, user.workspace_id, row.id, trashThread.id)
            .run();
      }
    }
    await db
      .prepare(
        "UPDATE customer_google_mailboxes SET last_sync_at=?,sync_cursor=?,sync_query=? WHERE id=? AND workspace_id=? AND sync_lease=?",
      )
      .bind(
        now,
        listed.nextPageToken || null,
        query,
        row.id,
        user.workspace_id,
        lease,
      )
      .run();
    return {
      ok: true,
      synced: count,
      lastSyncAt: now,
      checked,
      bounces: 0,
      hasMore: !!listed.nextPageToken,
      message: listed.nextPageToken
        ? "More conversations are available. Sync again to continue."
        : "Recent conversations synced.",
    };
  } finally {
    await db
      .prepare(
        "UPDATE customer_google_mailboxes SET sync_lease=NULL,sync_lease_until=NULL WHERE id=? AND workspace_id=? AND sync_lease=?",
      )
      .bind(mailboxId, user.workspace_id, lease)
      .run();
  }
}
export async function updateCustomerThread({
  env,
  db,
  user,
  body,
  fetcher = fetch,
  imapMover = moveCustomerMailboxThreadToTrash,
  timeoutMs = 20000,
}) {
  const deadline = Date.now() + timeoutMs;
  const providerFetch = (url, init = {}) =>
    fetcher(url, {
      ...init,
      signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
    });
  const thread = await db
    .prepare(
      "SELECT id,mailbox_id,provider_id,trashed FROM customer_mail_threads WHERE id=? AND workspace_id=?",
    )
    .bind(body.id || "", user.workspace_id)
    .first();
  if (!thread) throw new MailError(404, "Conversation not found.");
  if (body.tag !== undefined) {
    if (!["Question", "Interested", "Follow up", "Not now"].includes(body.tag))
      throw new MailError(400, "Invalid tag.");
    await db
      .prepare(
        "UPDATE customer_mail_threads SET tag=? WHERE id=? AND workspace_id=?",
      )
      .bind(body.tag, thread.id, user.workspace_id)
      .run();
    return { ok: true };
  }
  if (body.starred !== undefined) {
    if (typeof body.starred !== "boolean")
      throw new MailError(400, "Invalid star setting.");
    await db
      .prepare(
        "UPDATE customer_mail_threads SET starred=? WHERE id=? AND workspace_id=?",
      )
      .bind(Number(body.starred), thread.id, user.workspace_id)
      .run();
    return { ok: true, starred: body.starred };
  }
  if (
    body.trashed !== undefined &&
    (body.trashed !== true || body.confirmation !== "TRASH")
  )
    throw new MailError(
      400,
      "Confirm moving this entire conversation to Gmail Trash.",
    );
  if (
    (body.unread !== undefined && typeof body.unread !== "boolean") ||
    (body.archived !== undefined && typeof body.archived !== "boolean")
  )
    throw new MailError(400, "Invalid conversation change.");
  const trash = body.trashed === true;
  if (!trash && body.unread === undefined && body.archived === undefined)
    throw new MailError(400, "Choose a conversation action.");
  if (trash && thread.trashed) return { ok: true, alreadyTrashed: true };
  const mailbox = await db
    .prepare(
      "SELECT auth_type,email,app_password_ciphertext,status FROM customer_google_mailboxes WHERE id=? AND workspace_id=?",
    )
    .bind(thread.mailbox_id, user.workspace_id)
    .first();
  if (
    mailbox?.auth_type === "app_password" &&
    !trash &&
    body.unread !== undefined &&
    body.archived === undefined
  ) {
    await db
      .prepare(
        "UPDATE customer_mail_threads SET unread=? WHERE id=? AND workspace_id=?",
      )
      .bind(Number(body.unread), thread.id, user.workspace_id)
      .run();
    return { ok: true, unread: body.unread };
  }
  let call;
  if (!(trash && mailbox?.auth_type === "app_password"))
    ({ call } = await mailboxAccess(
      env,
      db,
      user.workspace_id,
      thread.mailbox_id,
      providerFetch,
      true,
    ));
  const actionId = crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO customer_mail_actions(id,workspace_id,thread_id,kind,status,created_at) VALUES(?,?,?,?,'pending',?)",
    )
    .bind(
      actionId,
      user.workspace_id,
      thread.id,
      trash ? "trash" : "labels",
      new Date().toISOString(),
    )
    .run();
  let result;
  try {
    if (trash && mailbox?.auth_type === "app_password") {
      if (mailbox.status !== "connected" || !mailbox.app_password_ciphertext)
        throw new MailError(
          409,
          "Reconnect this mailbox before moving the conversation to Trash.",
        );
      const password = await decryptCredential(
        mailbox.email,
        mailbox.app_password_ciphertext,
        env.CREDENTIALS_ENCRYPTION_KEY,
      );
      const stored = (
        await db
          .prepare(
            "SELECT message_id FROM customer_mail_messages WHERE workspace_id=? AND thread_id=? ORDER BY sent_at,id",
          )
          .bind(user.workspace_id, thread.id)
          .all()
      ).results;
      if (
        !/^\d{1,30}$/.test(thread.provider_id) &&
        (!stored.length || stored.some((message) => !message.message_id))
      )
        throw new MailError(
          409,
          "This conversation is missing a message identifier. Sync it before moving it to Trash.",
        );
      result = await imapMover(
        mailbox.email,
        password,
        stored.map((message) => message.message_id),
        {
          timeoutMs: Math.max(1, deadline - Date.now()),
          providerThreadId: thread.provider_id,
        },
      );
      if (result?.confirmed !== true)
        throw Object.assign(new Error("IMAP did not confirm the Trash move."), {
          uncertain: true,
        });
    } else {
      const add = [],
        remove = [];
      if (body.unread !== undefined)
        (body.unread ? add : remove).push("UNREAD");
      if (body.archived !== undefined)
        (body.archived ? remove : add).push("INBOX");
      result = await call(
        "threads/" +
          encodeURIComponent(thread.provider_id) +
          (trash ? "/trash" : "/modify"),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            trash ? {} : { addLabelIds: add, removeLabelIds: remove },
          ),
        },
      );
      if (result.id !== thread.provider_id)
        throw Error("Unconfirmed Gmail action.");
    }
  } catch (e) {
    const uncertain =
      e.uncertain === true ||
      (e.uncertain !== false && (e.status === undefined || e.status >= 500));
    await db
      .prepare(
        "UPDATE customer_mail_actions SET status=? WHERE id=? AND workspace_id=?",
      )
      .bind(uncertain ? "uncertain" : "failed", actionId, user.workspace_id)
      .run();
    const message = uncertain
      ? "Gmail did not confirm this change. Sync the mailbox before trying again; the action may have completed."
      : e instanceof MailError || e.uncertain === false
        ? e.message
        : "Gmail rejected this change. The conversation is still visible.";
    throw new MailError(uncertain ? 502 : e.status || 502, message, {
      uncertain,
      needsReview: uncertain,
    });
  }
  const changes = ["updated_at=?"],
    values = [new Date().toISOString()];
  for (const [field, value] of [
    ["trashed", trash ? true : undefined],
    ["unread", body.unread],
    ["archived", body.archived],
  ])
    if (value !== undefined) {
      changes.push(field + "=?");
      values.push(Number(value));
    }
  await db.batch([
    db
      .prepare(
        "UPDATE customer_mail_threads SET " +
          changes.join(",") +
          " WHERE id=? AND workspace_id=?",
      )
      .bind(...values, thread.id, user.workspace_id),
    db
      .prepare(
        "UPDATE customer_mail_actions SET status='confirmed',confirmed_at=? WHERE id=? AND workspace_id=?",
      )
      .bind(new Date().toISOString(), actionId, user.workspace_id),
  ]);
  return { ok: true, trashed: trash };
}

export async function trashCustomerThreads({
  env,
  db,
  user,
  body,
  fetcher = fetch,
  imapMover = moveCustomerMailboxThreadToTrash,
  timeoutMs = 25000,
}) {
  const deadline = Date.now() + timeoutMs;
  const ids = Array.isArray(body.ids)
    ? [
        ...new Set(
          body.ids.filter((id) => typeof id === "string" && id.length <= 100),
        ),
      ]
    : [];
  if (!ids.length || ids.length > 50)
    throw new MailError(400, "Select between 1 and 50 conversations.");
  if (body.confirmation !== "TRASH")
    throw new MailError(
      400,
      "Confirm moving the selected conversations to Gmail Trash.",
    );
  const results = [];
  const owned = (
    await db
      .prepare(
        "SELECT id,mailbox_id FROM customer_mail_threads WHERE workspace_id=? AND id IN (" +
          ids.map(() => "?").join(",") +
          ")",
      )
      .bind(user.workspace_id, ...ids)
      .all()
  ).results;
  const mailboxes = new Map(owned.map((row) => [row.id, row.mailbox_id]));
  const ordered = [...ids].sort((a, b) =>
    String(mailboxes.get(a) || "").localeCompare(
      String(mailboxes.get(b) || ""),
    ),
  );
  const sessions = new Map();
  const mover =
    imapMover === moveCustomerMailboxThreadToTrash
      ? async (email, password, messageIds, options) => {
          let session = sessions.get(email);
          if (!session) {
            session = createCustomerMailboxTrashSession(email, password);
            sessions.set(email, session);
          }
          try {
            return await session.move(messageIds, options);
          } catch (error) {
            session.close();
            sessions.delete(email);
            throw error;
          }
        }
      : imapMover;
  try {
    const groups = new Map();
    for (const id of ordered) {
      const key = mailboxes.get(id) || "unknown";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(id);
    }
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(8, groups.size) }, async () => {
      while (cursor < groups.size) {
        const group = [...groups.values()][cursor++];
        for (const id of group) {
          if (Date.now() >= deadline) {
            results.push({ id, ok: false, uncertain: false, error: "Not moved: the batch time limit was reached. Try the remaining conversations again." });
            continue;
          }
          try {
            const result = await updateCustomerThread({ env, db, user, body: { id, trashed: true, confirmation: "TRASH" }, fetcher, imapMover: mover, timeoutMs: Math.min(20000, Math.max(1, deadline - Date.now())) });
            results.push({ id, ok: true, ...result });
          } catch (error) {
            results.push({ id, ok: false, uncertain: error.uncertain === true, needsReview: error.needsReview === true, error: error instanceof Error ? error.message : "Gmail Trash was not confirmed." });
          }
        }
      }
    }));
  } finally {
    for (const session of sessions.values()) session.close();
  }
  results.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const failed = results.filter((result) => !result.ok);
  return {
    ok: failed.length === 0,
    results,
    deleted: results.length - failed.length,
    failed: failed.length,
  };
}
