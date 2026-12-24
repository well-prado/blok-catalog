// telegram/send-poll@1: Sends a poll, or a quiz with one right answer. The votes come by webhook.
// Telegram takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  chatId: string;
  question: string;
  options: string[];
  anonymous?: boolean;
  multiple?: boolean;
  correctOption?: number;
  openSeconds?: number;
};
type Output = { status: "sent" | "maybe_sent"; messageId?: number; pollId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const quiz = input.correctOption !== undefined;
  if (quiz && input.correctOption! >= input.options.length) throw fail("invalid_input", "correctOption is not one of the options");
  const { data } = await call(ctx, "POST", "/sendPoll", {
    json: {
      chat_id: input.chatId, question: input.question, options: input.options.map((text) => ({ text })), is_anonymous: input.anonymous,
      allows_multiple_answers: input.multiple, type: quiz ? "quiz" : undefined, correct_option_ids: quiz ? [input.correctOption] : undefined,
      open_period: input.openSeconds,
    },
    write: true,
  });
  return { status: "sent", messageId: data.result.message_id, pollId: data.result.poll?.id };
}
