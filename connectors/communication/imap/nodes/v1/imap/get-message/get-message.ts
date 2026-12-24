// imap/get-message@1: one message, parsed: its text, html and attachments. Reading it does not mark it as seen.
import { simpleParser, type AddressObject } from "mailparser";
import { addresses, fail, flagsOf, inMailbox, iso, type Address, type Ctx } from "../lib/imap.ts";

type Input = { uid: number; mailbox?: string; uidValidity?: string; attachments?: boolean };
type Attachment = { filename: string | null; contentType: string; size: number; contentId: string | null; contentBase64?: string };
type Output = {
  uid: number; uidValidity: string; messageId: string | null; inReplyTo: string | null; references: string[]; subject: string;
  from: Address[]; to: Address[]; cc: Address[]; replyTo: Address[]; date: string | null; flags: string[];
  text: string; html: string | null; attachments: Attachment[];
};

const MAX_MESSAGE = 30 * 1024 * 1024;
const MAX_ATTACHMENTS = 5 * 1024 * 1024;

const people = (field?: AddressObject | AddressObject[]) =>
  addresses([field ?? []].flat().flatMap((o) => o.value).flatMap((a) => (a.group ? a.group : [a])));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return inMailbox(ctx, { ...input, readOnly: true }, async (imap, uidValidity) => {
    const uid = String(input.uid);
    const head = await imap.fetchOne(uid, { uid: true, size: true, flags: true }, { uid: true });
    if (!head) throw fail("not_found", `no message with uid ${uid}`);
    if ((head.size ?? 0) > MAX_MESSAGE) throw fail("imap_too_large", `the message has ${head.size} bytes; the most is ${MAX_MESSAGE}`);
    const full = await imap.fetchOne(uid, { source: true }, { uid: true });
    if (!full || !full.source) throw fail("not_found", `no message with uid ${uid}`);
    const mail = await simpleParser(full.source, { skipImageLinks: true, skipTextToHtml: true });
    const total = mail.attachments.reduce((sum, a) => sum + a.size, 0);
    if (input.attachments && total > MAX_ATTACHMENTS)
      throw fail("imap_too_large", `the attachments have ${total} bytes; the most is ${MAX_ATTACHMENTS}`);
    return {
      uid: input.uid, uidValidity, messageId: mail.messageId ?? null, inReplyTo: mail.inReplyTo ?? null,
      references: [mail.references ?? []].flat(), subject: mail.subject ?? "", from: people(mail.from), to: people(mail.to),
      cc: people(mail.cc), replyTo: people(mail.replyTo), date: iso(mail.date), flags: flagsOf(head.flags),
      text: mail.text ?? "", html: mail.html || null,
      attachments: mail.attachments.map((a) => ({
        filename: a.filename ?? null, contentType: a.contentType, size: a.size, contentId: a.cid ?? null,
        ...(input.attachments ? { contentBase64: a.content.toString("base64") } : {}),
      })),
    };
  });
}
