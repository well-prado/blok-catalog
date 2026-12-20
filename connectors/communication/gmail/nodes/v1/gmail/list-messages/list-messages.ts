// gmail/list-messages@1: lists the ids of the messages a Gmail search matches (users.messages.list), newest first.
import { gmail, type GmailCtx } from "../lib/gmail.ts";

type Input = { query?: string; maxResults?: number; pageToken?: string };
type Output = { messages: { id: string; threadId: string }[]; nextPageToken?: string; resultSizeEstimate: number };

export default async function execute(input: Input, ctx: GmailCtx): Promise<Output> {
  const params = new URLSearchParams();
  if (input.query) params.set("q", input.query);
  if (input.maxResults) params.set("maxResults", String(input.maxResults));
  if (input.pageToken) params.set("pageToken", input.pageToken);
  const got = await gmail(ctx, "GET", `/gmail/v1/users/me/messages${params.size ? `?${params}` : ""}`);
  const messages = (got?.messages ?? []).map((m: any) => ({ id: m.id, threadId: m.threadId }));
  const out: Output = { messages, resultSizeEstimate: got?.resultSizeEstimate ?? messages.length };
  return got?.nextPageToken ? { ...out, nextPageToken: got.nextPageToken } : out;
}
