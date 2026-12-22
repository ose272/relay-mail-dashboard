const mailboxError = (message, uncertain = false) =>
  Object.assign(new Error(message), { uncertain });

/** One authenticated connection per mailbox/batch; a timeout always closes it. */
export function createGmailTrashSession(
  email,
  password,
  { client, createClient, timeoutMs = 20000 } = {},
) {
  const imap = client || createClient(email, password);
  // ImapFlow also emits transport errors; command promises carry their outcome.
  imap.on?.("error", () => {});
  let ready,
    closed = false;
  const close = () => {
    closed = true;
    imap.close?.();
  };
  const assertOpen = () => {
    if (closed)
      throw mailboxError(
        "The Gmail connection closed. Try the remaining conversations again.",
      );
  };
  const connect = () =>
    (ready ||= (async () => {
      await imap.connect();
      assertOpen();
      const folders = await imap.list();
      assertOpen();
      const all =
        folders.find((f) => f.specialUse === "\\All") ||
        folders.find((f) => /all mail/i.test(f.name || f.path));
      const trash =
        folders.find((f) => f.specialUse === "\\Trash") ||
        folders.find((f) => /(?:^|\/)(trash|deleted)$/i.test(f.name || f.path));
      const spam =
        folders.find((f) => f.specialUse === "\\Junk") ||
        folders.find((f) => /(?:^|\/)(spam|junk)$/i.test(f.name || f.path));
      if (!all || !trash)
        throw mailboxError(
          !all
            ? "Gmail All Mail is unavailable; the conversation was not moved."
            : "Gmail Trash folder is unavailable; the conversation was not moved.",
        );
      return { all, trash, spam };
    })());

  async function move(
    messageIds,
    { providerThreadId, timeoutMs: limit = timeoutMs } = {},
  ) {
    let dispatched = false,
      timer;
    const operation = async () => {
      const { all, trash, spam } = await connect();
      assertOpen();
      const threadId =
        typeof providerThreadId === "string" &&
        /^\d{1,30}$/.test(providerThreadId)
          ? providerThreadId
          : "";
      const ids = [
        ...new Set(
          messageIds.filter(
            (id) =>
              typeof id === "string" &&
              id.length > 0 &&
              id.length <= 500 &&
              !/[\r\n]/.test(id),
          ),
        ),
      ];
      if (!threadId && (!ids.length || ids.length !== new Set(messageIds).size))
        throw mailboxError(
          "Sync this conversation to recover its message identifiers before moving it.",
        );
      const query = threadId
        ? { threadId }
        : ids.length === 1
          ? { header: { "Message-ID": ids[0] } }
          : { or: ids.map((id) => ({ header: { "Message-ID": id } })) };
      const plans = [],
        located = new Set();
      const find = async (folder, inTrash = false) => {
        assertOpen();
        const lock = await imap.getMailboxLock(folder.path, {
          acquireTimeout: 5000,
        });
        try {
          assertOpen();
          const found = await imap.search(query, { uid: true, strict: true });
          assertOpen();
          const uids = Array.isArray(found)
            ? [...new Set(found)].sort((a, b) => a - b)
            : [];
          if (!uids.length) return;
          if (!threadId) {
            if (ids.length === 1) located.add(ids[0]);
            else {
              const messages = await imap.fetchAll(
                uids.join(","),
                { envelope: true },
                { uid: true },
              );
              assertOpen();
              for (const message of messages)
                if (ids.includes(message.envelope?.messageId))
                  located.add(message.envelope.messageId);
            }
          }
          plans.push({
            folder,
            uids,
            inTrash,
            validity: String(imap.mailbox?.uidValidity || ""),
          });
        } finally {
          lock.release();
        }
      };
      await find(all);
      if (spam && spam.path !== all.path) await find(spam);
      if (!plans.length || (!threadId && located.size < ids.length))
        await find(trash, true);
      if (!plans.length || (!threadId && located.size < ids.length))
        throw mailboxError(
          "Gmail could not locate every message. Sync this mailbox and try again; no messages were moved.",
        );
      let moved = 0;
      for (const plan of plans.filter((p) => !p.inTrash)) {
        assertOpen();
        const lock = await imap.getMailboxLock(plan.folder.path, {
          acquireTimeout: 5000,
        });
        try {
          assertOpen();
          if (String(imap.mailbox?.uidValidity || "") !== plan.validity)
            throw mailboxError(
              "Gmail changed its mailbox identifiers. Sync and retry.",
              dispatched,
            );
          dispatched = true;
          const result = await imap.messageMove(
            plan.uids.join(","),
            trash.path,
            { uid: true },
          );
          if (!result)
            throw mailboxError(
              "Gmail did not confirm moving every message. Sync to check the result.",
              true,
            );
          moved += plan.uids.length;
        } finally {
          lock.release();
        }
      }
      return { confirmed: true, moved };
    };
    try {
      return await Promise.race([
        operation(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(
              mailboxError(
                dispatched
                  ? "Gmail did not confirm the move in time. Sync to check its result before retrying."
                  : "Gmail took too long to respond. Nothing was moved; try again.",
                dispatched,
              ),
            );
            close();
          }, limit);
        }),
      ]);
    } catch (error) {
      if (error.uncertain === undefined || dispatched)
        error.uncertain = dispatched;
      close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  return { move, close };
}
