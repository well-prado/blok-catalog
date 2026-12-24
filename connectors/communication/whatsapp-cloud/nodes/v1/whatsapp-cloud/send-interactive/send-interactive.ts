// whatsapp-cloud/send-interactive@1: Sends a text with up to 3 buttons, or with a list of up to 10 choices.
// WhatsApp takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { fail, type Ctx, message } from "../lib/client.ts";

type Input = {
  to: string;
  body: string;
  buttons?: { id: string; title: string }[];
  list?: { button: string; sections: { title?: string; rows: { id: string; title: string; description?: string }[] }[] };
  header?: string;
  footer?: string;
  replyTo?: string;
};
type Output = { status: "sent" | "maybe_sent"; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if ((input.buttons === undefined) === (input.list === undefined)) throw fail("invalid_input", "give buttons or list, one of them");
  if ((input.list?.sections.flatMap((x) => x.rows).length ?? 0) > 10) throw fail("invalid_input", "a list holds 10 rows at most, all sections together");
  const action = input.buttons ? { buttons: input.buttons.map((x) => ({ type: "reply", reply: x })) } : input.list;
  return message(ctx, input.to, "interactive", {
    type: input.buttons ? "button" : "list", header: input.header ? { type: "text", text: input.header } : undefined, body: { text: input.body },
    footer: input.footer ? { text: input.footer } : undefined, action,
  }, input.replyTo);
}
