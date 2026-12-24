// gmail/list-threads@1: Lists conversations a Gmail search finds, newest first.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { query?: string; labelIds?: string[]; limit?: number; pageToken?: string };
type Output = { threads: { id: string; snippet: string }[]; nextPageToken: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const q = new URLSearchParams();
  if (input.query) q.set("q", input.query);
  for (const x of input.labelIds ?? []) q.append("labelIds", x);
  if (input.limit) q.set("maxResults", String(input.limit));
  if (input.pageToken) q.set("pageToken", input.pageToken);
  const got = await gmail(ctx, "GET", `/gmail/v1/users/me/threads?${q}`);
  return { threads: (got.threads ?? []).map((t: any) => ({ id: t.id, snippet: t.snippet ?? "" })), nextPageToken: got.nextPageToken ?? null };
}
