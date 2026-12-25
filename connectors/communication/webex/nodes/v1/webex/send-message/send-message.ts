// webex/send-message@1: Sends a message to a space, or to a person by id or e-mail: give exactly one of the three.
// A step that has started before sends nothing and answers maybe_sent: a second call could send it twice.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  roomId?: string;
  toPersonId?: string;
  toPersonEmail?: string;
  text?: string;
  markdown?: string;
  parentId?: string;
  fileUrl?: string;
  card?: Record<string, unknown>;
};
type Output = {
  status: "sent" | "maybe_sent";
  id?: string;
  roomId?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const to = { roomId: input.roomId, toPersonId: input.toPersonId, toPersonEmail: input.toPersonEmail };
  if (Object.values(to).filter(Boolean).length !== 1)
    throw fail("invalid_input", "give one of roomId, toPersonId and toPersonEmail; nothing was sent");
  if (!input.text && !input.markdown && !input.fileUrl && !input.card) throw fail("invalid_input", "give a text, a markdown, a fileUrl or a card; nothing was sent");
  const { data } = await call(ctx, "POST", "/v1/messages", {
    json: {
      ...to, text: input.text, markdown: input.markdown, parentId: input.parentId, files: input.fileUrl ? [input.fileUrl] : undefined,
      attachments: input.card ? [{ contentType: "application/vnd.microsoft.card.adaptive", content: input.card }] : undefined,
    },
    write: true,
  });
  return { status: "sent", id: data?.id, roomId: data?.roomId };
}
