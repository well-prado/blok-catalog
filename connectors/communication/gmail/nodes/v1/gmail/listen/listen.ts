// gmail/listen@1: the source of a stream that runs a workflow for each new message of a mailbox. It asks Gmail's history
// what was added since the last look; when Gmail no longer keeps that far back, it searches from the last look on.
import { gmail, type GmailCtx } from "../lib/gmail.ts";
import { poll, type Message, type PollCtx } from "../lib/poll.ts";

type Input = { labelId?: string; everySeconds?: number };
type State = { historyId: string; at: number; since?: number; page?: string }; // since: catching up by search

const PAGE = 100; // one message costs 20 of the 6,000 units a user has a minute
const AT_ONCE = 10;

export default async function execute(input: Input, ctx: GmailCtx & PollCtx): Promise<{ nextAt: number }> {
  const label = input.labelId ?? "INBOX";
  const get = (path: string, q: Record<string, string | undefined>) =>
    gmail(ctx, "GET", `/gmail/v1/users/me${path}?${new URLSearchParams(Object.entries(q).filter((x): x is [string, string] => x[1] !== undefined))}`);
  const start = async (): Promise<State> => ({ at: Date.now(), historyId: String((await get("/profile", {})).historyId) });

  const messagesOf = async (ids: string[]): Promise<Message[]> => {
    const out: Message[] = [];
    for (let i = 0; i < ids.length; i += AT_ONCE)
      out.push(...(await Promise.all(ids.slice(i, i + AT_ONCE).map((id) => headersOf(ctx, id)))).filter((m) => m !== null));
    return out;
  };

  return poll<State>(ctx, {
    of: ["gmail", label],
    everySeconds: input.everySeconds ?? 60,
    start,
    restart: async (last) => ({ ...(await start()), at: last.at, since: last.at }),
    look: async (s) => {
      if (s.since !== undefined) {
        const got = await get("/messages", { labelIds: label, q: `after:${Math.floor(s.since / 1000)}`, maxResults: String(PAGE), pageToken: s.page });
        const messages = await messagesOf((got.messages ?? []).map((m: any) => String(m.id)).reverse()); // Gmail's newest is first
        const { historyId, at } = s;
        return { messages, more: true, state: got.nextPageToken ? { ...s, page: got.nextPageToken } : { historyId, at } };
      }
      const at = Date.now();
      const got = await get("/history", { startHistoryId: s.historyId, historyTypes: "messageAdded", labelId: label, maxResults: String(PAGE) });
      const added: any[] = (got.history ?? []).flatMap((h: any) => h.messagesAdded ?? []).map((x: any) => x.message);
      const ids = new Set(added.filter((m) => !m.labelIds || m.labelIds.includes(label)).map((m) => String(m.id)));
      const messages = await messagesOf([...ids]);
      if (got.nextPageToken) return { messages, more: true, state: { ...s, historyId: String(got.history.at(-1).id) } };
      return { messages, state: { historyId: String(got.historyId ?? s.historyId), at } };
    },
  });
}

async function headersOf(ctx: GmailCtx, id: string): Promise<Message | null> {
  const q = new URLSearchParams([["format", "metadata"], ...["From", "To", "Subject"].map((h) => ["metadataHeaders", h])]);
  const m = await gmail(ctx, "GET", `/gmail/v1/users/me/messages/${encodeURIComponent(id)}?${q}`).catch((e) => {
    if (e?.code === "not_found") return null; // deleted since
    throw e;
  });
  if (!m) return null;
  const header = (name: string) => String((m.payload?.headers ?? []).find((h: any) => h.name.toLowerCase() === name)?.value ?? "");
  return {
    id,
    value: {
      id, threadId: String(m.threadId), from: header("from"), to: header("to"), subject: header("subject"),
      receivedAt: new Date(Number(m.internalDate)).toISOString(), snippet: m.snippet ?? "", labelIds: m.labelIds ?? [],
    },
  };
}
