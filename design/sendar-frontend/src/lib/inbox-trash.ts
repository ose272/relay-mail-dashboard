export type TrashResult = {
  id: string;
  ok: boolean;
  uncertain?: boolean;
  error?: string;
};
type Reply = { results?: TrashResult[] };
type Failure = Error & { data?: Reply };

/** Respect the server's 50-item limit and Gmail's connection limits. Never auto-retry a mutation. */
export async function trashConversations(
  ids: string[],
  request: (chunk: string[]) => Promise<Reply>,
  progress: (completed: number, total: number) => void = () => {},
) {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  const results: TrashResult[] = [];
  let cursor = 0,
    completed = 0;
  await Promise.all(
    Array.from({ length: Math.min(2, chunks.length) }, async () => {
      while (cursor < chunks.length) {
        const chunk = chunks[cursor++];
        try {
          const response = await request(chunk);
          const outcomes = new Map(
            (response.results || []).map((result) => [result.id, result]),
          );
          results.push(
            ...chunk.map(
              (id) =>
                outcomes.get(id) || {
                  id,
                  ok: false,
                  uncertain: true,
                  error:
                    "Gmail returned an incomplete confirmation. Sync to check this conversation.",
                },
            ),
          );
        } catch (reason) {
          const error = reason as Failure;
          const outcomes = new Map(
            (error.data?.results || []).map((result) => [
              result.id,
              {
                ...result,
                error: result.error || (!result.ok ? error.message : undefined),
              },
            ]),
          );
          results.push(
            ...chunk.map(
              (id) =>
                outcomes.get(id) || {
                  id,
                  ok: false,
                  uncertain: true,
                  error:
                    error.message || "Gmail did not confirm this conversation.",
                },
            ),
          );
        }
        completed += chunk.length;
        progress(completed, ids.length);
      }
    }),
  );
  const failed = results.filter((result) => !result.ok);
  if (failed.length) {
    const error = new Error(
      `${results.length - failed.length} conversation(s) moved; ${failed.length} not confirmed. ${failed[0].error || "Retry the remaining conversations, or sync to check their status."}`,
    ) as Failure;
    error.data = { results };
    throw error;
  }
  return { results };
}
