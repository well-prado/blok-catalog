// telegram/answer-callback@1: Answers a tap on a button, so the app stops its spinner; with text, as a notice or
// an alert.
import { call, type Ctx } from "../lib/client.ts";

type Input = { callbackQueryId: string; text?: string; alert?: boolean; url?: string };
type Output = { answered: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/answerCallbackQuery", {
    json: { callback_query_id: input.callbackQueryId, text: input.text, show_alert: input.alert, url: input.url },
  });
  return { answered: data.result === true };
}
