/** Exact references to confirmed Sendar scouting/follow-up deliveries. */
export async function linkCampaignReplies(
  db,
  workspaceId,
  mailboxId,
  threadId,
  incoming,
) {
  const eligible = incoming.filter(
    (m) =>
      m.direction === "in" &&
      !["automatic", "system"].includes(m.replyKind) &&
      !/^(?:mailer-daemon|postmaster)@/i.test(m.senderEmail),
  );
  const ids = [
    ...new Set(
      eligible
        .flatMap((m) => m.references || [])
        .map(
          (ref) =>
            String(ref).match(/^<([a-f0-9-]{36})@sendar\.com\.de>$/)?.[1],
        )
        .filter(Boolean),
    ),
  ];
  for (let i = 0; i < ids.length; i += 70) {
    const chunk = ids.slice(i, i + 70);
    const rows = (
      await db
        .prepare(
          "SELECT id,recipient,sent_at FROM customer_outbox WHERE workspace_id=? AND mailbox_id=? AND campaign_id IS NOT NULL AND status='sent' AND id IN (" +
            chunk.map(() => "?").join(",") +
            ")",
        )
        .bind(workspaceId, mailboxId, ...chunk)
        .all()
    ).results;
    const matched = rows.filter((row) =>
      eligible.some(
        (m) =>
          m.senderEmail.toLowerCase() === row.recipient.toLowerCase() &&
          m.time >= row.sent_at &&
          (m.references || []).includes("<" + row.id + "@sendar.com.de>"),
      ),
    );
    if (matched.length)
      await db.batch(
        matched.map((row) =>
          db
            .prepare(
              "UPDATE customer_outbox SET thread_id=? WHERE id=? AND workspace_id=? AND mailbox_id=? AND status='sent' AND (thread_id IS NULL OR thread_id=?)",
            )
            .bind(threadId, row.id, workspaceId, mailboxId, threadId),
        ),
      );
  }
}

export const campaignReplySql =
  "EXISTS(SELECT 1 FROM customer_outbox d WHERE d.workspace_id=t.workspace_id AND d.mailbox_id=t.mailbox_id AND d.campaign_id IS NOT NULL AND d.status='sent' AND lower(d.recipient)=lower(t.email) AND d.sent_at<=t.inbound_at AND (d.thread_id=t.id OR d.provider_thread_id=t.provider_id OR EXISTS(SELECT 1 FROM customer_mail_messages original WHERE original.workspace_id=t.workspace_id AND original.thread_id=t.id AND original.direction='out' AND original.message_id='<'||d.id||'@sendar.com.de>')))";
