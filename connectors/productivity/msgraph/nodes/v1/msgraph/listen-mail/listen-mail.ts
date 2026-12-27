// msgraph/listen-mail@1: the source of a stream that runs a workflow for each message that arrives in an Outlook folder.
import { graph, mailbox, nextPage, type GraphCtx } from "../lib/client.ts";
import { nowWindow, poll, unseen, type PollCtx, type Window } from "../lib/poll.ts";

type Input = { user?: string; folder?: string; everySeconds?: number };

const LATE_MS = 10 * 60_000; // how late a message may show up in the folder after its receivedDateTime
const FIELDS = "id,conversationId,subject,from,toRecipients,receivedDateTime,bodyPreview,hasAttachments";
const received = (m: any) => ({ id: String(m.id), at: Date.parse(m.receivedDateTime) });

export default async function execute(input: Input, ctx: GraphCtx & PollCtx): Promise<{ nextAt: number }> {
  const folder = input.folder ?? "inbox";
  const look = async (w: Window) => {
    const now = Date.now();
    const q = new URLSearchParams({
      $filter: `receivedDateTime ge ${new Date(w.at - LATE_MS).toISOString()}`, $orderby: "receivedDateTime asc", $top: "100", $select: FIELDS,
    });
    const items: any[] = [];
    for (let path: string | null = `${mailbox(ctx, input.user)}/mailFolders/${encodeURIComponent(folder)}/messages?${q}`; path; ) {
      // An immutable id stays the same when the message moves to another folder.
      const { body } = await graph(ctx, "GET", path, { headers: { prefer: 'IdType="ImmutableId"' } });
      items.push(...body.value);
      path = nextPage(body);
    }
    const { fresh, window } = unseen(w, items, received, now, LATE_MS);
    const messages = fresh.map((m) => ({
      id: String(m.id),
      value: {
        id: m.id, conversationId: m.conversationId ?? "", subject: m.subject ?? "", from: m.from?.emailAddress?.address ?? "",
        to: (m.toRecipients ?? []).map((x: any) => x.emailAddress?.address ?? ""), receivedAt: m.receivedDateTime, preview: m.bodyPreview ?? "",
        hasAttachments: m.hasAttachments ?? false,
      },
    }));
    return { messages, state: window };
  };
  // The first look only notes what is already there.
  const start = async () => (await look(nowWindow())).state;
  return poll<Window>(ctx, { of: ["msgraph-mail", input.user ?? "", folder], everySeconds: input.everySeconds ?? 60, start, look });
}
