type Lead = { id: string; email: string; status?: string };
type Plan = {
  id: string;
  name: string;
  subject: string;
  body: string;
  archivedAt?: string | null;
};
type ContactPage = {
  leads: Lead[];
  leadCounts?: { active?: number };
  leadPage?: { hasMore?: boolean; nextCursor?: string | null };
};

async function loadContacts(
  read: (path: string) => Promise<ContactPage>,
  active: () => boolean,
  progress: (rows: Lead[]) => void,
) {
  const contacts = new Map<string, Lead>();
  const cursors = new Set<string>();
  let cursor = "";
  let nextUpdate = 1;
  const eligible = () => [...contacts.values()].filter(
    (lead) => lead.email && (!lead.status || lead.status === "Ready"),
  );
  while (active()) {
    const query = cursor ? "&leadCursor=" + encodeURIComponent(cursor) : "";
    const page = await read("state?view=contacts&leadScope=active" + query);
    if (!active()) return [];
    if (!Array.isArray(page.leads)) throw new Error("Invalid contact page.");
    const previous = contacts.size;
    for (const lead of page.leads) contacts.set(lead.id || lead.email, lead);
    const total = Number(page.leadCounts?.active);
    const more = page.leadPage?.hasMore || !!page.leadPage?.nextCursor ||
      contacts.size < total;
    if (!more) break;
    const next = page.leadPage?.nextCursor || page.leads.at(-1)?.id;
    if (!next || cursors.has(next) || previous === contacts.size) {
      throw new Error("Could not load the full contact queue. Please retry.");
    }
    cursors.add(next);
    cursor = next;
    if (contacts.size >= nextUpdate) {
      progress(eligible());
      nextUpdate = contacts.size + 400;
    }
  }
  return eligible();
}

async function loadPlans(read: (path: string) => Promise<any>): Promise<Plan[]> {
  const result = await read("templates");
  if (!Array.isArray(result?.templates)) {
    throw new Error("Could not load scouting plans.");
  }
  // The templates endpoint caps its response at 100, including archived plans.
  const source = result.templates.length >= 100 ? await read("state") : result;
  if (!Array.isArray(source?.templates)) throw new Error("Incomplete scouting plans.");
  const plans: Plan[] = source.templates.filter((plan: Plan) => !plan.archivedAt);
  return plans;
}

function allocate(contacts: Lead[], plans: Plan[]) {
  if (!plans.length) return contacts;
  return contacts.map((contact, index) => {
    const plan = plans[index % plans.length];
    return {
      ...contact,
      planId: plan.id,
      planName: plan.name,
      planSubject: plan.subject || "",
      planBody: plan.body || "",
    };
  });
}

export async function loadManualQueue(
  read: (path: string) => Promise<any>,
  active: () => boolean,
  progress?: (rows: Lead[]) => void,
) {
  let stopped = false;
  const running = () => !stopped && active();
  const plans = loadPlans(read);
  try {
    const [contacts, templates] = await Promise.all([
      loadContacts(read, running, rows => {
        if (!progress || !rows.length) return;
        void plans.then(items => {
          if (running()) progress(allocate(rows, items));
        }, () => {});
      }),
      plans,
    ]);
    return running() ? allocate(contacts, templates) : [];
  } finally {
    stopped = true;
  }
}
