import { campaignsEnabled } from "./sendar-features.js";
import { suppressCustomerRecipient } from "./customer-consent.js";
import {
  campaignList,
  customerCap,
  startCustomerCampaign,
  startCustomerFollowUp,
  prepareCustomerCampaign,
  controlCustomerCampaign,
  sendCustomerReply,
  sendCustomerContactMessage,
} from "./customer-sending.js";
import {
  customerInboxCursor,
  customerThreads,
  syncCustomerMailbox,
  updateCustomerThread,
  trashCustomerThreads,
  MailError,
} from "./customer-gmail-inbox.js";
import {
  customerSession,
  readCustomerCookie,
  needsCustomerEmailVerification,
  customerEmailVerificationMessage,
} from "./customer-auth.js";
import { deleteCustomerWorkspace } from "./delete-customer-workspace.js";
import { customerGoogleOAuth } from "./customer-google-oauth.js";
import { encryptCredential, decryptCredential } from "./credentials.js";
import { verifyGmailCredentials, checkGmailHealth } from "./gmail.js";
import { parseLeads } from "../../src/domain.mjs";
import { meteredD1, readUsageDay, usageBudgets } from "./usage-budget.js";
import { digest } from "./google-identity.js";
import { SEND_WINDOW_MS } from "../../src/send-window.mjs";
import { openCustomerDbWithBatch } from "./customer-postgres.js";
const json = (status, body) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", Vary: "Cookie" },
  });
class WorkspaceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const required = (value, max = 100) => {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new WorkspaceError(400, "Check the required fields.");
  return value.trim();
};
const optional = (value, max) => {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > max)
    throw new WorkspaceError(400, "A field is too long.");
  return value;
};
const mailboxEmail = (value) =>
  typeof value === "string" &&
  value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
async function connectAppPassword({
  db,
  user,
  body,
  env,
  verify = verifyGmailCredentials,
}) {
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password =
    typeof body.appPassword === "string"
      ? body.appPassword.replace(/\s/g, "")
      : "";
  if (!mailboxEmail(email))
    throw new WorkspaceError(
      400,
      "Enter a valid Gmail or Google Workspace email address.",
    );
  if (!/^[a-z0-9]{16}$/i.test(password))
    throw new WorkspaceError(
      400,
      "Enter the 16-character Google app password.",
    );
  if (!env.CREDENTIALS_ENCRYPTION_KEY)
    throw new WorkspaceError(503, "Secure mailbox storage is not configured.");
  const prior = await db
    .prepare(
      "SELECT id,google_sub,auth_type FROM customer_google_mailboxes WHERE workspace_id=? AND lower(email)=lower(?) AND (status<>'disconnected' OR auth_type='app_password') ORDER BY CASE WHEN status='disconnected' THEN 1 ELSE 0 END,updated_at DESC LIMIT 1",
    )
    .bind(user.workspace_id, email)
    .first();
  if (prior && prior.auth_type !== "app_password")
    throw new WorkspaceError(
      409,
      "This mailbox is already connected with a different method. Disconnect it before reconnecting with an app password.",
    );
  let verification;
  try {
    verification = await verify(email, password);
  } catch {
    throw new WorkspaceError(
      422,
      "Gmail could not verify IMAP access. Check the address, app password and Gmail IMAP settings.",
    );
  }
  if (!verification?.imap || !verification?.smtp)
    throw new WorkspaceError(
      422,
      "Gmail IMAP or SMTP verification failed. No mailbox was saved; check the app password and Gmail access.",
    );
  const id = prior?.id || crypto.randomUUID(),
    googleSub = prior?.google_sub || "app_" + crypto.randomUUID(),
    now = new Date().toISOString(),
    ciphertext = await encryptCredential(
      email,
      password,
      env.CREDENTIALS_ENCRYPTION_KEY,
    );
  if (prior) {
    await db
      .prepare(
        "UPDATE customer_google_mailboxes SET google_sub=?,email=?,refresh_ciphertext='',access_ciphertext='',access_expires_at='1970-01-01T00:00:00.000Z',granted_scopes='app_password',status='connected',auth_type='app_password',app_password_ciphertext=?,checked_at=?,last_check_status='ok',updated_at=? WHERE id=? AND workspace_id=?",
      )
      .bind(googleSub, email, ciphertext, now, now, id, user.workspace_id)
      .run();
  } else
    await db
      .prepare(
        "INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,status,connected_at,updated_at,auth_type,app_password_ciphertext,checked_at,last_check_status) VALUES(?,?,?,?,'','','1970-01-01T00:00:00.000Z','app_password','connected',?,?, 'app_password',?,?,'ok')",
      )
      .bind(id, user.workspace_id, googleSub, email, now, now, ciphertext, now)
      .run();
  return {
    ok: true,
    id,
    email,
    authType: "app_password",
    connection: "Connected",
    message:
      "Mailbox verified and connected. The app password is encrypted and will not be shown again.",
  };
}
async function checkAppPassword({
  db,
  user,
  row,
  env,
  healthChecker = checkGmailHealth,
}) {
  if (!row.app_password_ciphertext)
    throw new WorkspaceError(
      409,
      "This mailbox needs a new app password. Reconnect it to continue.",
    );
  let result;
  try {
    const password = await decryptCredential(
      row.email,
      row.app_password_ciphertext,
      env.CREDENTIALS_ENCRYPTION_KEY,
    );
    result = await healthChecker(row.email, password);
  } catch {
    result = { imap: false, smtp: false };
  }
  const ok = !!(result.imap && result.smtp),
    now = new Date().toISOString();
  await db
    .prepare(
      "UPDATE customer_google_mailboxes SET status=?,checked_at=?,last_check_status=?,updated_at=? WHERE id=? AND workspace_id=?",
    )
    .bind(
      result.imap ? "connected" : "reconnect_required",
      now,
      ok ? "ok" : result.imap ? "smtp_failed" : "imap_failed",
      now,
      row.id,
      user.workspace_id,
    )
    .run();
  if (!result.imap)
    throw new WorkspaceError(
      422,
      "Gmail IMAP access failed. Reconnect this mailbox with a valid app password.",
    );
  if (!result.smtp)
    throw new WorkspaceError(
      422,
      "Gmail IMAP works, but SMTP verification failed. Sending is unavailable until SMTP access is restored.",
    );
  return { ok: true, message: "Gmail IMAP and SMTP are healthy." };
}
async function listCustomerMailboxes(db, ws) {
  const mailboxes = (
    await db
      .prepare(
        "SELECT id,email,google_sub,auth_type,status,checked_at,last_check_status,connected_at,last_sync_at,send_retry_after,cap,quota_cap,paused FROM customer_google_mailboxes WHERE workspace_id=? AND status<>'disconnected' ORDER BY connected_at DESC LIMIT 1000",
      )
      .bind(ws)
      .all()
  ).results;
  const cutoff = new Date(Date.now() - SEND_WINDOW_MS).toISOString();
  if (!mailboxes.length) return [];
  const workspaceCap = await db.prepare("SELECT value FROM customer_workspace_settings WHERE workspace_id=? AND key='cap'").bind(ws).first();
  const hashes = await Promise.all(
    mailboxes.map((row) => digest(row.email.toLowerCase())),
  );
  const batchSize = db.__pgClient ? 1000 : 80;
  const firstBatch = hashes.slice(0, batchSize);
  const { results: usage } = await db
    .prepare(
      `SELECT 'campaign' AS source,sender_hash AS sender,COUNT(*) AS used FROM customer_outbox
  WHERE workspace_id=? AND status IN('sending','sent','uncertain') AND started_at>? GROUP BY sender_hash
  UNION ALL
  SELECT 'test' AS source,m.google_sub AS sender,COUNT(*) AS used FROM customer_test_deliveries d
  JOIN customer_google_mailboxes m ON m.id=d.mailbox_id
  WHERE d.workspace_id=? AND d.status IN('sending','sent','uncertain') AND d.started_at>? GROUP BY m.google_sub
  UNION ALL
  SELECT 'retained' AS source,sender_hash AS sender,COUNT(*) AS used FROM customer_retained_send_usage
  WHERE sender_hash IN (${firstBatch.map(() => "?").join(",")}) AND used_at>? GROUP BY sender_hash`,
    )
    .bind(ws, cutoff, ws, cutoff, ...firstBatch, cutoff)
    .all();
  const sentByHash = new Map(),
    testsByAccount = new Map(),
    retainedUsage = new Map();
  const countsBySource = {
    campaign: sentByHash,
    test: testsByAccount,
    retained: retainedUsage,
  };
  for (const row of usage)
    countsBySource[row.source].set(row.sender, Number(row.used));
  for (let i = batchSize; i < hashes.length; i += batchSize) {
    const chunk = hashes.slice(i, i + batchSize),
      rows = (
        await db
          .prepare(
            "SELECT sender_hash,COUNT(*) AS total FROM customer_retained_send_usage WHERE sender_hash IN(" +
              chunk.map(() => "?").join(",") +
              ") AND used_at>? GROUP BY sender_hash",
          )
          .bind(...chunk, cutoff)
          .all()
      ).results;
    for (const r of rows) retainedUsage.set(r.sender_hash, Number(r.total));
  }
  return mailboxes.map((row, i) => ({
    id: row.id,
    email: row.email,
    authType: row.auth_type || "google_oauth",
    cap: customerCap(row.cap, workspaceCap?.value ?? row.cap, row.quota_cap),
    used:
      (testsByAccount.get(row.google_sub) || 0) +
      (retainedUsage.get(hashes[i]) || 0) +
      (sentByHash.get(hashes[i]) || 0),
    paused: !!row.paused,
    connection: row.status === "connected" ? "Connected" : "Reconnect required",
    hasCredentials: row.status === "connected",
    healthStatus:
      row.last_check_status === "ok"
        ? "Healthy"
        : row.status === "reconnect_required"
          ? "Needs attention"
          : "Unknown",
    healthCheckedAt: row.checked_at,
    healthMessage:
      row.status === "reconnect_required"
        ? "Reconnect this mailbox to restore access."
        : "",
    lastSyncAt: row.last_sync_at,
    retryAfter: row.send_retry_after,
  }));
}
async function recordMailboxNotice(db, ws, mailboxId, failed) {
  if (typeof mailboxId !== "string" || !mailboxId || mailboxId.length > 100)
    return;
  const now = new Date().toISOString();
  if (!failed) {
    await db
      .prepare(
        "UPDATE customer_mailbox_notifications SET resolved_at=? WHERE workspace_id=? AND mailbox_id=? AND resolved_at IS NULL",
      )
      .bind(now, ws, mailboxId)
      .run();
    return;
  }
  await db
    .prepare(
      "INSERT INTO customer_mailbox_notifications(id,workspace_id,mailbox_id,status,message,created_at) SELECT ?,ws.workspace_id,ws.id,'Needs attention','Gmail access failed. Check or reconnect the mailbox in Connected accounts.',? FROM customer_google_mailboxes ws WHERE ws.id=? AND ws.workspace_id=? AND ws.status<>'disconnected' ON CONFLICT(workspace_id,mailbox_id) DO UPDATE SET created_at=excluded.created_at,resolved_at=NULL,read_at=NULL,deleted_at=NULL WHERE customer_mailbox_notifications.resolved_at IS NOT NULL OR customer_mailbox_notifications.deleted_at IS NOT NULL",
    )
    .bind(crypto.randomUUID(), now, mailboxId, ws)
    .run();
}

async function workspacePreferences(db, user) {
  const ws = user.workspace_id;
  const settings = Object.fromEntries(
    (
      await db
        .prepare(
          "SELECT key,value FROM customer_workspace_settings WHERE workspace_id=?",
        )
        .bind(ws)
        .all()
    ).results.map((row) => [row.key, row.value]),
  );
  return {
    workspaceName: user.workspace_name,
    cap: Number(settings.cap || 40),
    openTracking: false,
    planOpenTracking: false,
    linkTracking: false,
    includeSpamFolders: settings.includeSpamFolders === "true",
    healthNotificationEmail: settings.healthNotificationEmail || "",
    profileAvatarUrl: settings.profileAvatarUrl || "",
  };
}
async function listInbox(db, ws, url) {
  const after = url.searchParams.get("cursor");
  const cursor = after
    ? await customerInboxCursor(db, ws, required(after))
    : null;
  if (after && !cursor)
    throw new WorkspaceError(
      400,
      "Refresh the inbox to load the latest conversations.",
    );
  const threads = await customerThreads(db, ws, undefined, {
    limit: 51,
    cursor,
    replyOnly: url.searchParams.get("view") === "replies",
  });
  const hasMore = threads.length > 50;
  if (hasMore) threads.pop();
  return { threads, hasMore, nextCursor: hasMore ? threads.at(-1).id : null };
}
async function inboxActivity(db, ws, url) {
  const range = Number(url.searchParams.get("days") || 14);
  if (![7, 14, 30, 90].includes(range))
    throw new WorkspaceError(400, "Choose a supported activity range.");
  const lagosOffset = 3600000,
    dayMs = 86400000,
    latest = Math.floor((Date.now() + lagosOffset) / dayMs) * dayMs;
  const dates = Array.from({ length: range }, (_, i) =>
    new Date(latest - (range - 1 - i) * dayMs).toISOString().slice(0, 10),
  );
  const since = new Date(
    latest - (range - 1) * dayMs - lagosOffset,
  ).toISOString();
  const rows = (
    await db
      .prepare(
        "SELECT substr(datetime(m.sent_at,'+1 hour'),1,10) AS day,SUM(CASE WHEN m.direction='in' THEN 1 ELSE 0 END) AS received,SUM(CASE WHEN m.direction='out' AND EXISTS(SELECT 1 FROM customer_mail_messages earlier WHERE earlier.workspace_id=m.workspace_id AND earlier.thread_id=m.thread_id AND earlier.direction='in' AND earlier.sent_at<=m.sent_at) THEN 1 ELSE 0 END) AS replies FROM customer_mail_messages m WHERE m.workspace_id=? AND m.sent_at>=? GROUP BY 1",
      )
      .bind(ws, since)
      .all()
  ).results;
  const sends = (await db.prepare("SELECT substr(datetime(COALESCE(sent_at,created_at),'+1 hour'),1,10) AS day,SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END) AS sent,SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,SUM(CASE WHEN status='queued' THEN 1 ELSE 0 END) AS queued FROM customer_outbox WHERE workspace_id=? AND campaign_id IS NOT NULL AND COALESCE(sent_at,created_at)>=? GROUP BY 1").bind(ws, since).all()).results;
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const sendsByDay = new Map(sends.map((row) => [row.day, row]));
  return {
    days: dates.map((day) => ({
      day,
      received: Number(byDay.get(day)?.received || 0),
      replies: Number(byDay.get(day)?.replies || 0),
      sent: Number(sendsByDay.get(day)?.sent || 0),
      failed: Number(sendsByDay.get(day)?.failed || 0),
      queued: Number(sendsByDay.get(day)?.queued || 0),
    })),
  };
}
async function removeWorkspaceContacts(db, ws, body, single) {
  const ids = single ? [required(body.id)] : body.ids;
  const all = !single && body.allActive === true;
  if (
    !all &&
    (!Array.isArray(ids) ||
      !ids.length ||
      ids.length > 100 ||
      ids.some((id) => typeof id !== "string" || !id || id.length > 100))
  )
    throw new WorkspaceError(400, "Select up to 100 contacts to remove.");
  const active = await db
    .prepare(
      "SELECT 1 AS active FROM customer_campaigns WHERE workspace_id=? AND status IN('Preparing','Sending','Scheduled','User paused') LIMIT 1",
    )
    .bind(ws)
    .first();
  if (active)
    throw new WorkspaceError(
      409,
      "Finish or cancel the active campaign before removing contacts.",
    );
  const selected = all
    ? ""
    : " AND id IN (" + ids.map(() => "?").join(",") + ")";
  const history =
    "EXISTS(SELECT 1 FROM customer_outbox o WHERE o.workspace_id=customer_leads.workspace_id AND o.lead_id=customer_leads.id)";
  const [archive, remove] = await db.batch([
    db
      .prepare(
        "UPDATE customer_leads SET status='Archived' WHERE workspace_id=? AND status<>'Archived'" +
          selected +
          " AND " +
          history,
      )
      .bind(ws, ...(all ? [] : ids)),
    db
      .prepare(
        "DELETE FROM customer_leads WHERE workspace_id=? AND status<>'Archived'" +
          selected +
          " AND NOT " +
          history,
      )
      .bind(ws, ...(all ? [] : ids)),
  ]);
  const archived = archive.meta?.changes || 0,
    deleted = remove.meta?.changes || 0;
  if (single && !archived && !deleted)
    throw new WorkspaceError(404, "Contact not found.");
  return { ok: true, archived, deleted, total: archived + deleted };
}
async function saveWorkspaceDraft(db, ws, body) {
  const id = required(body.id),
    accountId = required(body.accountId),
    to = required(body.to, 254),
    subject = optional(body.subject, 200),
    message = required(body.body, 50000);
  if (!mailboxEmail(to) || /[\r\n]/.test(subject))
    throw new WorkspaceError(400, "Enter a valid recipient and subject.");
  const account = await db
    .prepare(
      "SELECT email FROM customer_google_mailboxes WHERE workspace_id=? AND id=? AND status='connected'",
    )
    .bind(ws, accountId)
    .first();
  if (!account)
    throw new WorkspaceError(
      404,
      "Choose a connected mailbox in this workspace.",
    );
  await db
    .prepare(
      "INSERT INTO customer_drafts(workspace_id,id,mailbox_id,sender_email,recipient,subject,body,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(workspace_id,id) DO UPDATE SET mailbox_id=excluded.mailbox_id,sender_email=excluded.sender_email,recipient=excluded.recipient,subject=excluded.subject,body=excluded.body,updated_at=excluded.updated_at",
    )
    .bind(
      ws,
      id,
      accountId,
      account.email,
      to,
      subject,
      message,
      new Date().toISOString(),
    )
    .run();
  return { ok: true, id };
}
async function leadBatchList(db, ws) {
  const { results } = await db
    .prepare(
      "SELECT id,file_name AS fileName,created_at AS createdAt,imported_count AS importedCount,duplicate_count AS duplicateCount,invalid_count AS invalidCount,status,(SELECT COUNT(*) FROM customer_leads l WHERE l.workspace_id=b.workspace_id AND l.batch_id=b.id) AS leadCount FROM customer_lead_batches b WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100",
    )
    .bind(ws)
    .all();
  return results;
}
async function contactPage(db, ws, url) {
  const cursor = url.searchParams.get("leadCursor");
  const [leadResult, count, planResult] = await Promise.all([
    db
      .prepare(
        "SELECT l.id,l.email,l.name,l.store,b.plan_id AS planId,b.plan_name AS planName,b.plan_subject AS planSubject,b.plan_body AS planBody,CASE WHEN EXISTS(SELECT 1 FROM customer_suppressions s WHERE s.workspace_id=l.workspace_id AND s.email=l.email COLLATE NOCASE) THEN 'Unsubscribed' ELSE l.status END AS status FROM customer_leads l JOIN customer_lead_batches b ON b.id=l.batch_id AND b.workspace_id=l.workspace_id WHERE l.workspace_id=? AND l.status<>'Archived' " +
          (cursor ? "AND l.id>? " : "") +
          "ORDER BY l.id LIMIT 101",
      )
      .bind(ws, ...(cursor ? [cursor] : []))
      .all(),
    db
      .prepare(
        "SELECT COUNT(*) AS active FROM customer_leads WHERE workspace_id=? AND status<>'Archived'",
      )
      .bind(ws)
      .first(),
    db.prepare("SELECT id,name,subject,body FROM customer_plans WHERE workspace_id=? AND archived_at IS NULL ORDER BY created_at ASC,id").bind(ws).all(),
  ]);
  const plans = planResult.results || [];
  const leads = (leadResult.results || []).map((lead) => {
    if (!plans.length) return lead;
    // Stable allocation: the same contact keeps the same plan across pages,
    // refreshes, and manual queue reloads without storing message content on
    // the lead row.
    let hash = 0;
    for (let i = 0; i < String(lead.id).length; i++) hash = (hash * 31 + String(lead.id).charCodeAt(i)) >>> 0;
    const plan = plans[hash % plans.length];
    return { ...lead, planId: plan.id, planName: plan.name, planSubject: plan.subject || "", planBody: plan.body || "" };
  });
  return {
    leads: leads.slice(0, 100),
    leadCounts: { active: count.active, archived: 0 },
    leadPage: {
      hasMore: leads.length > 100,
      nextCursor: leads.length > 100 ? leads[99].id : null,
    },
  };
}
async function state(db, user, url, env) {
  const ws = user.workspace_id;
  const view = url.searchParams.get("view");
  const capabilities = {
    campaignSending: campaignsEnabled(env),
    inbox: true,
    moveToTrash: true,
    replies: true,
  };
  if (view === "sending") {
    const [campaigns, leadImportBatches] = await Promise.all([
      campaignList(db, ws),
      leadBatchList(db, ws),
    ]);
    return {
      customerWorkspace: true,
      capabilities,
      campaigns,
      leadImportBatches,
    };
  }
  if (view === "contacts") {
    const [contacts, leadImportBatches] = await Promise.all([
      contactPage(db, ws, url),
      leadBatchList(db, ws),
    ]);
    return {
      customerWorkspace: true,
      capabilities,
      ...contacts,
      leadImportBatches,
    };
  }
  if (view === "overview" || view === "analytics") {
    const [accounts, campaigns] = await Promise.all([
      listCustomerMailboxes(db, ws),
      campaignList(db, ws),
    ]);
    const leadCountSql =
      "SELECT COUNT(*) AS active FROM customer_leads WHERE workspace_id=? AND status<>'Archived'";
    const summary = {
      customerWorkspace: true,
      capabilities,
      accounts,
      campaigns,
    };
    if (view === "analytics") {
      const [leadCounts] = await Promise.all([
        db.prepare(leadCountSql).bind(ws).first(),
      ]);
      return { ...summary, leadCounts };
    }
    const [{ active, total, unread }, threads] = await Promise.all([
      db
        .prepare(
          "SELECT (" +
            leadCountSql +
            ") AS active,COUNT(*) AS total,COUNT(CASE WHEN unread<>0 AND archived=0 THEN 1 END) AS unread FROM customer_mail_threads WHERE workspace_id=? AND trashed=0",
        )
        .bind(ws, ws)
        .first(),
      customerThreads(db, ws, undefined, { limit: 3, excludeArchived: true }),
    ]);
    return {
      ...summary,
      leadCounts: { active },
      threadCounts: { total, unread },
      threads,
    };
  }
  const { profileAvatarUrl, ...preferences } = await workspacePreferences(
    db,
    user,
  );
  const accounts = await listCustomerMailboxes(db, ws);
  const templates = campaignsEnabled(env)
    ? (
        await db
          .prepare(
            "SELECT id,name,subject,body,description,archived_at AS archivedAt FROM customer_plans WHERE workspace_id=? ORDER BY created_at DESC,id LIMIT 1000",
          )
          .bind(ws)
          .all()
      ).results
    : [];
  const contacts = await contactPage(db, ws, url);

  const batches = await leadBatchList(db, ws);
  return {
    customerWorkspace: true,
    capabilities,
    ...preferences,
    profileName: user.display_name,
    viewerAvatarUrl: profileAvatarUrl || user.profile_photo_url || null,
    accounts,
    templates,
    campaigns: await campaignList(db, ws),
    threads: await customerThreads(db, ws),
    healthEvents: [],
    leadImportBatches: batches,
    ...contacts,
  };
}
async function importLeads(db, user, body, finish) {
  const text = optional(body.text, 2000000),
    name = required(body.fileName, 200),
    parsed = parseLeads(text);
  if (parsed.leads.length > 20000)
    throw new WorkspaceError(400, "Import at most 20,000 leads per file.");
  const id = crypto.randomUUID(),
    ws = user.workspace_id,
    stamp = new Date().toISOString();
  const plan = await db.prepare("SELECT id,name,subject,body FROM customer_plans WHERE workspace_id=? AND archived_at IS NULL ORDER BY created_at DESC,id LIMIT 1").bind(ws).first();
  await db
    .prepare(
      "INSERT INTO customer_lead_batches(id,workspace_id,file_name,created_at,duplicate_count,invalid_count,plan_id,plan_name,plan_subject,plan_body) VALUES(?,?,?,?,?,?,?,?,?,?)",
    )
    .bind(id, ws, name, stamp, parsed.duplicates, parsed.invalid, plan?.id || null, plan?.name || null, plan?.subject || null, plan?.body || null)
    .run();
  async function runImport(emit = () => {}) {
    let imported = 0;
    try {
      emit({ phase: "importing", completed: 0, total: parsed.leads.length });
      const chunkSize = 250;
      const input = db.__pgClient
        ? "SELECT id,email,name,store FROM jsonb_to_recordset(CAST(? AS jsonb)) AS records(id text,email text,name text,store text)"
        : "SELECT json_extract(value,'$.id') AS id,json_extract(value,'$.email') AS email,json_extract(value,'$.name') AS name,json_extract(value,'$.store') AS store FROM json_each(?)";
      const insert = db.prepare(`WITH incoming AS (${input})
    INSERT INTO customer_leads(id,workspace_id,batch_id,email,name,store,created_at)
    SELECT incoming.id,?,?,incoming.email,incoming.name,incoming.store,?
    FROM incoming
    WHERE NOT EXISTS(SELECT 1 FROM customer_suppressions WHERE workspace_id=? AND email=incoming.email COLLATE NOCASE)
    ON CONFLICT(workspace_id,email) DO NOTHING`);
      for (let i = 0; i < parsed.leads.length; i += chunkSize) {
        const chunk = parsed.leads
          .slice(i, i + chunkSize)
          .map(({ id, email, name, store }) => ({
            id,
            email,
            name: name.slice(0, 200),
            store: store.slice(0, 500),
          }));
        const result = await insert
          .bind(JSON.stringify(chunk), ws, id, stamp, ws)
          .run();
        imported += Number(result.meta?.changes || 0);
        emit({
          phase: "importing",
          completed: i + chunk.length,
          total: parsed.leads.length,
        });
      }
      const duplicates = parsed.duplicates + parsed.leads.length - imported;
      await db
        .prepare(
          "UPDATE customer_lead_batches SET status='complete',imported_count=?,duplicate_count=? WHERE id=? AND workspace_id=?",
        )
        .bind(imported, duplicates, id, ws)
        .run();
      return { batchId: id, imported, duplicates, invalid: parsed.invalid };
    } catch {
      await db
        .prepare(
          "UPDATE customer_lead_batches SET status='failed',imported_count=? WHERE id=? AND workspace_id=?",
        )
        .bind(imported, id, ws)
        .run()
        .catch(() => {});
      throw new WorkspaceError(
        503,
        "Import interrupted. Check the saved list before retrying.",
      );
    }
  }
  if (!finish) return json(200, await runImport());

  const encoder = new TextEncoder(),
    total = parsed.leads.length;
  let cancelled = false,
    completed = 0;
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event) => {
        completed = event.completed;
        if (!cancelled)
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        const result = await runImport(emit);
        emit({ phase: "complete", completed: total, total, result });
      } catch (error) {
        emit({ phase: "error", completed, total, error: error.message });
      } finally {
        await finish();
        if (!cancelled) controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store",
    },
  });
}
export async function customerWorkspace({
  request,
  env,
  fetcher = fetch,
  verifyMailbox = verifyGmailCredentials,
  healthChecker = checkGmailHealth,
}) {
  let meter,
    customerDb,
    streaming = false;
  const day = new Date().toISOString().slice(0, 10);
  const finish = async () => {
    if (meter) await meter.flush(day).catch(() => {});
    if (customerDb) await customerDb.close().catch(() => {});
  };
  try {
    if (!env.DB && !env.NEON_DB)
      return json(503, { error: "Workspace unavailable." });
    const url = new URL(request.url),
      path = url.pathname.slice("/api/".length),
      write = request.method === "POST";
    if (!["GET", "POST"].includes(request.method))
      throw new WorkspaceError(405, "Method not allowed.");
    if (
      write &&
      (request.headers.get("Origin") !== url.origin ||
        !request.headers.get("Content-Type")?.startsWith("application/json"))
    )
      throw new WorkspaceError(403, "Same-origin JSON required.");
    customerDb = await openCustomerDbWithBatch(env);
    const usageDb = env.DB;
    const authDb = customerDb || usageDb;
    const user = await customerSession(authDb, request);
    if (!user) return json(401, { error: "Please sign in." });
    if (needsCustomerEmailVerification(env, user))
      return json(403, { error: customerEmailVerificationMessage });
    const initial = await readUsageDay(env.DB, day),
      budgets = usageBudgets(env);
    // Usage counters are diagnostic only. Do not turn an internal application
    // budget into an access or mutation lock; Cloudflare remains responsible
    // for enforcing actual platform limits.
    meter = env.DB ? meteredD1(env.DB, initial, budgets) : null;
    const db = customerDb || meter.db,
      ws = user.workspace_id;
    let body = {};
    if (write) {
      const raw = await request.text();
      if (raw.length > 2100000)
        throw new WorkspaceError(413, "Request too large.");
      try {
        body = JSON.parse(raw);
      } catch {
        throw new WorkspaceError(400, "Invalid request.");
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new WorkspaceError(400, "Invalid request.");
    }
    if (
      !campaignsEnabled(env) &&
      (path === "sending/start" ||
        (path.startsWith("campaign/") &&
          path !== "campaign/cancel" &&
          path !== "campaign/uncertain"))
    )
      throw new WorkspaceError(
        409,
        "Campaigns and bulk sending are currently disabled.",
      );
    if (path === "state" && !write)
      return json(200, await state(db, user, url, env));
    if (path === "accounts" && !write) {
      if (url.searchParams.get("view") === "count") {
        const row = await db
          .prepare(
            "SELECT COUNT(*) AS total FROM customer_google_mailboxes WHERE workspace_id=? AND status='connected' AND paused=0",
          )
          .bind(ws)
          .first();
        return json(200, { connected: Number(row.total) });
      }
      return json(200, { accounts: await listCustomerMailboxes(db, ws) });
    }
    if (path === "inbox" && !write)
      return json(200, await listInbox(db, ws, url));
    if (path === "analytics/activity" && !write)
      return json(200, await inboxActivity(db, ws, url));
    if (path === "settings" && !write)
      return json(200, await workspacePreferences(db, user));
    if (path === "contact" && !write) {
      const contact = await db
        .prepare(
          "SELECT name,email,store FROM customer_leads WHERE workspace_id=? AND id=? AND status<>'Archived'",
        )
        .bind(ws, required(url.searchParams.get("id")))
        .first();
      if (!contact) throw new WorkspaceError(404, "Contact not found.");
      return json(200, { contact });
    }
    if (path === "templates" && !write) {
      const templates = (
        await db
          .prepare(
            'SELECT id,name,subject,body,archived_at AS "archivedAt" FROM customer_plans WHERE workspace_id=? ORDER BY created_at,id LIMIT 100',
          )
          .bind(ws)
          .all()
      ).results;
      return json(200, { templates, campaignSending: campaignsEnabled(env) });
    }
    if (path === "drafts" && !write)
      return json(200, {
        drafts: (
          await db
            .prepare(
              'SELECT id,mailbox_id AS "accountId",sender_email AS "from",recipient AS "to",subject,body,updated_at AS "updatedAt" FROM customer_drafts WHERE workspace_id=? ORDER BY updated_at DESC,id LIMIT 200',
            )
            .bind(ws)
            .all()
        ).results,
      });
    if (path === "draft" && write)
      return json(200, await saveWorkspaceDraft(db, ws, body));
    if (path === "draft/delete" && write) {
      const result = await db
        .prepare("DELETE FROM customer_drafts WHERE workspace_id=? AND id=?")
        .bind(ws, required(body.id))
        .run();
      if (!result.meta?.changes)
        throw new WorkspaceError(404, "Draft not found.");
      return json(200, { ok: true });
    }
    if ((path === "lead/delete" || path === "lead/delete-many") && write)
      return json(
        200,
        await removeWorkspaceContacts(db, ws, body, path === "lead/delete"),
      );
    if (path === "account/connect" && write)
      return json(
        200,
        await connectAppPassword({
          db,
          user,
          body,
          env,
          verify: verifyMailbox,
        }),
      );
    if (path === "campaign/follow-up" && write)
      return json(202, await startCustomerFollowUp({ env, db, user, body }));
    if (path === "sending/start" && write) {
      if (body.kind === "follow-up")
        throw new WorkspaceError(
          400,
          "Select an original campaign to prepare a threaded follow-up.",
        );
      if (
        body.batchIds !== undefined &&
        (!Array.isArray(body.batchIds) || !body.batchIds.length)
      )
        throw new WorkspaceError(400, "Select at least one imported list.");
      return json(
        200,
        await startCustomerCampaign({ env, db, user, batchIds: body.batchIds }),
      );
    }
    if (path === "campaign/prepare" && write)
      return json(
        200,
        await prepareCustomerCampaign(db, ws, body.campaignId, env),
      );
    if (
      ["campaign/pause", "campaign/cancel", "campaign/resume-pending"].includes(
        path,
      ) &&
      write
    )
      return json(
        200,
        await controlCustomerCampaign(
          db,
          ws,
          body,
          path === "campaign/pause"
            ? "pause"
            : path === "campaign/cancel"
              ? "cancel"
              : "resume",
        ),
      );
    if (path === "contacts/message" && write)
      return json(
        200,
        await sendCustomerContactMessage({ env, db, user, body, fetcher }),
      );
    if (path === "message/send" && write)
      return json(
        200,
        await sendCustomerContactMessage({
          env,
          db,
          user,
          body,
          fetcher,
          compose: true,
        }),
      );
    if (path === "reply" && write)
      return json(
        200,
        await sendCustomerReply({ env, db, user, body, fetcher }),
      );
    if (path === "campaign/uncertain" && write) {
      const run = await db
        .prepare(
          "SELECT id FROM customer_campaigns WHERE id=? AND workspace_id=?",
        )
        .bind(body.campaignId || "", ws)
        .first();
      if (!run) throw new WorkspaceError(404, "Campaign not found.");
      const rows = (
        await db
          .prepare(
            "SELECT d.id,d.recipient,m.email AS sender,d.started_at,d.last_error FROM customer_outbox d JOIN customer_google_mailboxes m ON m.id=d.mailbox_id AND m.workspace_id=d.workspace_id WHERE d.workspace_id=? AND d.campaign_id=? AND d.status='uncertain' ORDER BY d.created_at LIMIT 100",
          )
          .bind(ws, run.id)
          .all()
      ).results;
      return json(200, { deliveries: rows });
    }
    if (path === "thread" && !write) {
      const id = required(url.searchParams.get("id")),
        rows = await customerThreads(db, ws, id);
      if (!rows.length)
        throw new WorkspaceError(404, "Conversation not found.");
      return json(200, { thread: rows[0] });
    }
    if (path === "thread/update" && write)
      return json(
        200,
        await updateCustomerThread({ env, db, user, body, fetcher }),
      );
    if (path === "threads/trash" && write) {
      const result = await trashCustomerThreads({
        env,
        db,
        user,
        body,
        fetcher,
      });
      if (result.failed) {
        const failure = result.results.find((item) => !item.ok);
        return json(result.results.some((item) => item.uncertain) ? 502 : 409, {
          ...result,
          error:
            result.deleted +
            " conversation(s) moved; " +
            result.failed +
            " not confirmed. " +
            failure.error,
        });
      }
      return json(200, result);
    }
    if (path === "mail/sync" && write) {
      let result;
      try {
        result = await syncCustomerMailbox({ env, db, user, body, fetcher });
      } catch (error) {
        if (
          !(error instanceof MailError) ||
          error.status >= 500 ||
          error.status === 422
        ) {
          await recordMailboxNotice(db, ws, body.accountId, true).catch(
            () => {},
          );
          throw new WorkspaceError(
            502,
            "Gmail sync could not finish. Check the mailbox in Connected accounts, then try again.",
          );
        }
        throw error;
      }
      if (result.ok)
        await recordMailboxNotice(db, ws, body.accountId, false).catch(
          () => {},
        );
      return json(200, result);
    }
    if (path === "account/delete" && write) {
      const active = await db
        .prepare(
          "SELECT 1 AS active FROM customer_campaigns WHERE workspace_id=? AND status IN('Preparing','Sending','Scheduled','User paused') LIMIT 1",
        )
        .bind(ws)
        .first();
      if (active && campaignsEnabled(env))
        throw new WorkspaceError(
          409,
          "Cancel the active campaign before deleting your account.",
        );
      if (body.confirmation !== "DELETE")
        throw new WorkspaceError(
          400,
          "Type DELETE to confirm account deletion.",
        );
      const session = await db
        .prepare(
          "SELECT created_at FROM auth_sessions WHERE token_hash=? AND user_id=?",
        )
        .bind(await digest(readCustomerCookie(request)), user.id)
        .first();
      if (!session || Date.parse(session.created_at) < Date.now() - 900000)
        throw new WorkspaceError(
          409,
          "Sign out and sign in again before deleting your account.",
        );
      if (
        await db
          .prepare(
            "SELECT 1 AS busy FROM customer_test_deliveries WHERE workspace_id=? AND status='sending' UNION ALL SELECT 1 FROM customer_outbox WHERE workspace_id=? AND status='sending' LIMIT 1",
          )
          .bind(ws, ws)
          .first()
      )
        throw new WorkspaceError(
          409,
          "An email is still in flight. Wait for its result before deleting your account.",
        );
      // Explicit account deletion also authorizes cancellation of held campaign work.
      if (!campaignsEnabled(env)) {
        const held = (
          await db
            .prepare(
              "SELECT id FROM customer_campaigns WHERE workspace_id=? AND status IN('Preparing','Sending','Scheduled','User paused')",
            )
            .bind(ws)
            .all()
        ).results;
        for (const run of held)
          await controlCustomerCampaign(
            db,
            ws,
            { campaignId: run.id },
            "cancel",
          );
      }
      const rows = (
        await db
          .prepare(
            "SELECT id,auth_type FROM customer_google_mailboxes WHERE workspace_id=? AND status<>'disconnected' LIMIT 1001",
          )
          .bind(ws)
          .all()
      ).results;
      if (rows.length > 1000)
        throw new WorkspaceError(
          409,
          "Contact support to delete this large workspace.",
        );
      // Revoke in bounded groups; token values never leave the OAuth handler.
      for (let i = 0; i < rows.length; i += 10)
        await Promise.all(
          rows.slice(i, i + 10).map(async (row) => {
            if (row.auth_type === "app_password") {
              await db
                .prepare(
                  "UPDATE customer_google_mailboxes SET status='disconnected',app_password_ciphertext=NULL,refresh_ciphertext='',access_ciphertext='' WHERE id=? AND workspace_id=? AND auth_type='app_password'",
                )
                .bind(row.id, ws)
                .run();
              return;
            }
            const r = await customerGoogleOAuth({
              env,
              fetcher,
              request: new Request(
                url.origin + "/api/oauth/google/disconnect",
                {
                  method: "POST",
                  headers: request.headers,
                  body: JSON.stringify({ mailboxId: row.id }),
                },
              ),
            });
            if (!r.ok)
              throw new WorkspaceError(
                503,
                "A Google connection could not be removed. Retry deletion shortly.",
              );
          }),
        );
      await deleteCustomerWorkspace(db, user);
      return new Response(JSON.stringify({ ok: true }), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Set-Cookie":
            "relay_customer=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
        },
      });
    }
    if (path === "workspace/activity" && !write) {
      const days = Array.from({ length: 14 }, (_, i) => ({
        day: new Date(Date.now() + (i - 13) * 86400000 + 3600000)
          .toISOString()
          .slice(0, 10),
        sent: 0,
        replies: 0,
      }));
      const sent = (
        await db
          .prepare(
            "SELECT substr(datetime(sent_at,'+1 hour'),1,10) AS day,COUNT(*) AS total FROM customer_test_deliveries WHERE workspace_id=? AND status='sent' AND sent_at>? GROUP BY 1",
          )
          .bind(ws, new Date(Date.now() - 14 * 86400000).toISOString())
          .all()
      ).results;
      const actual = (
        await db
          .prepare(
            "SELECT substr(datetime(sent_at,'+1 hour'),1,10) AS day,COUNT(*) AS total FROM customer_outbox WHERE workspace_id=? AND status='sent' AND sent_at>? GROUP BY 1",
          )
          .bind(ws, new Date(Date.now() - 14 * 86400000).toISOString())
          .all()
      ).results;
      const inbound = (
        await db
          .prepare(
            "SELECT substr(datetime(inbound_at,'+1 hour'),1,10) AS day,COUNT(*) AS total FROM customer_mail_threads WHERE workspace_id=? AND inbound_at>? GROUP BY 1",
          )
          .bind(ws, new Date(Date.now() - 14 * 86400000).toISOString())
          .all()
      ).results;
      for (const d of days) {
        d.sent =
          Number(sent.find((s) => s.day === d.day)?.total || 0) +
          Number(actual.find((s) => s.day === d.day)?.total || 0);
        d.replies = Number(inbound.find((s) => s.day === d.day)?.total || 0);
      }
      return json(200, {
        generatedAt: new Date().toISOString(),
        timezone: "Africa/Lagos",
        days,
        today: days.at(-1),
      });
    }
    if (path === "sending/status" && !write) {
      const runs = await campaignList(db, ws),
        latest = runs[0];
      let deliveries = [];
      if (url.searchParams.get("summary") !== "1" && latest)
        deliveries = (
          await db
            .prepare(
              "SELECT d.id,d.recipient,m.email AS sender,d.plan_name,d.status,d.created_at,d.started_at,d.sent_at,d.last_error FROM customer_outbox d JOIN customer_google_mailboxes m ON m.id=d.mailbox_id AND m.workspace_id=d.workspace_id WHERE d.workspace_id=? AND d.campaign_id=? ORDER BY d.created_at DESC,d.id DESC LIMIT 100",
            )
            .bind(ws, latest.id)
            .all()
        ).results;
      return json(200, { runs, deliveries });
    }
    if (path === "notifications" && !write) {
      const events = (
        await db
          .prepare(
            'SELECT n.id,n.status,n.message,n.created_at AS "createdAt",n.resolved_at AS "resolvedAt",n.read_at AS "readAt",m.email AS "accountEmail" FROM customer_mailbox_notifications n JOIN customer_google_mailboxes m ON m.id=n.mailbox_id AND m.workspace_id=n.workspace_id WHERE n.workspace_id=? AND n.deleted_at IS NULL ORDER BY n.created_at DESC,n.id LIMIT 100',
          )
          .bind(ws)
          .all()
      ).results;
      return json(200, { events, nextCursor: null });
    }
    if (
      write &&
      (path === "account/health/read" || path === "notifications/delete")
    ) {
      const field = path === "notifications/delete" ? "deleted_at" : "read_at";
      const result = await db
        .prepare(
          "UPDATE customer_mailbox_notifications SET " +
            field +
            "=COALESCE(" +
            field +
            ",?) WHERE id=? AND workspace_id=? AND deleted_at IS NULL",
        )
        .bind(new Date().toISOString(), required(body.eventId), ws)
        .run();
      if (!result.meta?.changes)
        throw new WorkspaceError(404, "Notification not found.");
      return json(200, { ok: true });
    }
    if (path === "analytics" && !write) {
      const plans = (
        await db
          .prepare(
            "SELECT d.plan_id AS id,MAX(d.plan_name) AS name,COUNT(*) AS delivered,SUM(CASE WHEN EXISTS(SELECT 1 FROM customer_mail_threads t WHERE t.workspace_id=d.workspace_id AND t.mailbox_id=d.mailbox_id AND lower(t.email)=lower(d.recipient) AND t.inbound_at>d.sent_at) THEN 1 ELSE 0 END) AS replies FROM customer_outbox d WHERE d.workspace_id=? AND d.campaign_id IS NOT NULL AND d.status='sent' GROUP BY d.plan_id",
          )
          .bind(ws)
          .all()
      ).results.map((p) => ({
        ...p,
        delivered: Number(p.delivered),
        replies: Number(p.replies),
        opens: 0,
        clicks: 0,
        openTracked: 0,
        clickTracked: 0,
      }));
      return json(200, {
        plans,
        delivered: plans.reduce((n, p) => n + p.delivered, 0),
        replies: plans.reduce((n, p) => n + p.replies, 0),
        opens: 0,
        clicks: 0,
        openTracked: 0,
        clickTracked: 0,
        trackingAvailable: false,
      });
    }
    if (path === "usage" && !write)
      return json(403, {
        error: "Infrastructure usage is private to the service owner.",
      });
    if (path === "leads/suppress" && write) {
      const lead = await db
        .prepare(
          "SELECT email FROM customer_leads WHERE id=? AND workspace_id=?",
        )
        .bind(required(body.id), ws)
        .first();
      if (!lead) throw new WorkspaceError(404, "Contact not found.");
      await suppressCustomerRecipient(db, ws, lead.email, "workspace-owner");
      return json(200, { ok: true });
    }
    if (path === "import" && write) return await importLeads(db, user, body);
    if (path === "import/progress" && write) {
      const response = await importLeads(db, user, body, finish);
      streaming = true;
      return response;
    }
    if (
      [
        "template",
        "template/update",
        "template/status",
        "template/delete",
        "template/restore",
      ].includes(path) &&
      write
    ) {
      const id = path === "template" ? crypto.randomUUID() : required(body.id),
        prior =
          path === "template"
            ? null
            : await db
                .prepare(
                  "SELECT id FROM customer_plans WHERE id=? AND workspace_id=?",
                )
                .bind(id, ws)
                .first();
      if (path !== "template" && !prior)
        throw new WorkspaceError(404, "Plan not found.");
      if (path === "template/status" || path === "template/restore")
        await db
          .prepare(
            "UPDATE customer_plans SET archived_at=? WHERE id=? AND workspace_id=?",
          )
          .bind(
            path === "template/status" && body.paused
              ? new Date().toISOString()
              : null,
            id,
            ws,
          )
          .run();
      else if (path === "template/delete")
        await db
          .prepare("DELETE FROM customer_plans WHERE id=? AND workspace_id=?")
          .bind(id, ws)
          .run();
      else {
        const fields = [
          required(body.name, 200),
          optional(body.subject, 200),
          required(body.body, 20000),
          optional(body.description, 500),
        ];
        if (prior)
          await db
            .prepare(
              "UPDATE customer_plans SET name=?,subject=?,body=?,description=? WHERE id=? AND workspace_id=?",
            )
            .bind(...fields, id, ws)
            .run();
        else
          await db
            .prepare(
              "INSERT INTO customer_plans(id,workspace_id,name,subject,body,description,created_at) VALUES(?,?,?,?,?,?,?)",
            )
            .bind(id, ws, ...fields, new Date().toISOString())
            .run();
      }
      return json(200, { ok: true, id });
    }
    if (path === "import/batch/delete" && write) {
      const id = required(body.batchId);
      const active = await db
        .prepare(
          "SELECT 1 AS active FROM customer_campaigns WHERE workspace_id=? AND status IN('Preparing','Sending','Scheduled','User paused') LIMIT 1",
        )
        .bind(ws)
        .first();
      if (active)
        throw new WorkspaceError(
          409,
          "Cancel or finish the active campaign before deleting its lead batch.",
        );
      const prior = await db
        .prepare(
          "SELECT id FROM customer_lead_batches WHERE id=? AND workspace_id=?",
        )
        .bind(id, ws)
        .first();
      if (!prior) throw new WorkspaceError(404, "Batch not found.");
      const [removed] = await db.batch([
        db
          .prepare(
            "DELETE FROM customer_leads WHERE batch_id=? AND workspace_id=?",
          )
          .bind(id, ws),
        db
          .prepare(
            "DELETE FROM customer_lead_batches WHERE id=? AND workspace_id=?",
          )
          .bind(id, ws),
      ]);
      return json(200, {
        ok: true,
        deleted: removed.meta?.changes || 0,
        archived: 0,
        retained: 0,
      });
    }
    if (["settings", "settings/features"].includes(path) && write) {
      if (body.openTracking || body.planOpenTracking || body.linkTracking)
        throw new WorkspaceError(
          409,
          "Tracking will be available when customer campaign sending is enabled.",
        );
      const changes = [];
      if (body.workspaceName !== undefined)
        changes.push(
          db
            .prepare(
              "UPDATE auth_workspaces SET name=? WHERE id=? AND owner_user_id=?",
            )
            .bind(required(body.workspaceName), ws, user.id),
        );
      if (body.profileAvatarUrl !== undefined) {
        const photo = optional(body.profileAvatarUrl, 140000);
        if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))
          throw new WorkspaceError(400, "Choose a valid profile photo.");
        changes.push(
          db
            .prepare(
              "INSERT INTO customer_workspace_settings(workspace_id,key,value) VALUES(?,'profileAvatarUrl',?) ON CONFLICT(workspace_id,key) DO UPDATE SET value=excluded.value",
            )
            .bind(ws, photo),
        );
      }
      if (body.profileName !== undefined)
        changes.push(
          db
            .prepare("UPDATE auth_users SET display_name=? WHERE id=?")
            .bind(required(body.profileName), user.id),
        );
      for (const key of [
        "cap",
        "includeSpamFolders",
        "healthNotificationEmail",
      ])
        if (body[key] !== undefined) {
          if (
            key === "cap" &&
            (!Number.isInteger(body[key]) || body[key] < 1 || body[key] > 10000)
          )
            throw new WorkspaceError(400, "Cap must be between 1 and 10,000.");
          if (key === "includeSpamFolders" && typeof body[key] !== "boolean")
            throw new WorkspaceError(400, "Invalid preference.");
          if (key === "healthNotificationEmail") optional(body[key], 254);
          changes.push(
            db
              .prepare(
                "INSERT INTO customer_workspace_settings(workspace_id,key,value) VALUES(?,?,?) ON CONFLICT(workspace_id,key) DO UPDATE SET value=excluded.value",
              )
              .bind(ws, key, String(body[key])),
          );
        }
      if (changes.length) await db.batch(changes);
      return json(200, { ok: true });
    }
    if (
      (path === "account/health/check" && write) ||
      (path === "account/disconnect" && write)
    ) {
      const action = path.endsWith("disconnect") ? "disconnect" : "check",
        id = body.accountId || body.id,
        row = await db
          .prepare(
            "SELECT * FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status<>'disconnected'",
          )
          .bind(id || "", ws)
          .first();
      if (!row) throw new WorkspaceError(404, "Mailbox not found.");
      if (row.auth_type === "app_password") {
        if (action === "check") {
          let result;
          try {
            result = await checkAppPassword({
              db,
              user,
              row,
              env,
              healthChecker,
            });
          } catch (error) {
            if (error instanceof WorkspaceError && error.status === 422)
              await recordMailboxNotice(db, ws, id, true).catch(() => {});
            throw error;
          }
          await recordMailboxNotice(db, ws, id, false).catch(() => {});
          return json(200, result);
        }
        await db
          .prepare(
            "UPDATE customer_google_mailboxes SET status='disconnected',app_password_ciphertext=NULL,refresh_ciphertext='',access_ciphertext='',sync_lease=NULL,sync_lease_until=NULL,updated_at=? WHERE id=? AND workspace_id=? AND auth_type='app_password'",
          )
          .bind(new Date().toISOString(), id, ws)
          .run();
        return json(200, {
          ok: true,
          message: "Mailbox disconnected. Its saved app password was removed.",
        });
      }
      return customerGoogleOAuth({
        env,
        fetcher,
        request: new Request(url.origin + "/api/oauth/google/" + action, {
          method: "POST",
          headers: request.headers,
          body: JSON.stringify({ mailboxId: id }),
        }),
      });
    }
    if (["account/cap", "account/pause", "account"].includes(path) && write) {
      const id = required(body.id);
      if (
        path === "account/cap" &&
        (!Number.isInteger(body.cap) || body.cap < 1 || body.cap > 10000)
      )
        throw new WorkspaceError(400, "Cap must be between 1 and 10,000.");
      if (path !== "account/cap" && typeof body.paused !== "boolean")
        throw new WorkspaceError(400, "Invalid pause preference.");
      if (path === "account/cap") {
        // Keep the legacy column valid while storing the individual limit.
        const result = await db.prepare(
          "UPDATE customer_google_mailboxes SET quota_cap=?,cap=CASE WHEN ?<=40 THEN ? ELSE cap END,updated_at=? WHERE id=? AND workspace_id=? AND status='connected'",
        ).bind(body.cap, body.cap, body.cap, new Date().toISOString(), id, ws).run();
        if (!result.meta?.changes) throw new WorkspaceError(404, "Connected mailbox not found.");
        return json(200, { ok: true });
      }
      const update = db
        .prepare(
          "UPDATE customer_google_mailboxes SET " +
            (path === "account/cap" ? "cap" : "paused") +
            "=?,updated_at=? WHERE id=? AND workspace_id=? AND status='connected'",
        )
        .bind(
          path === "account/cap" ? body.cap : Number(body.paused),
          new Date().toISOString(),
          id,
          ws,
        );
      const [result] =
        path !== "account/cap" && body.paused === false
          ? await db.batch([
              update,
              db
                .prepare(
                  "UPDATE customer_outbox SET retry_after='0000',last_error=NULL WHERE workspace_id=? AND mailbox_id=? AND status='queued' AND last_error='Mailbox unavailable or paused' AND EXISTS(SELECT 1 FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status='connected' AND paused=0)",
                )
                .bind(ws, id, id, ws),
            ])
          : [await update.run()];
      if (!result.meta?.changes)
        throw new WorkspaceError(404, "Connected mailbox not found.");
      return json(200, { ok: true });
    }
    return json(404, { error: "Not found in your workspace." });
  } catch (e) {
    return json(
      e instanceof WorkspaceError || e instanceof MailError ? e.status : 503,
      {
        error:
          e instanceof WorkspaceError || e instanceof MailError
            ? e.message
            : "Workspace request could not complete. Retry shortly.",
      },
    );
  } finally {
    if (!streaming) await finish();
  }
}
