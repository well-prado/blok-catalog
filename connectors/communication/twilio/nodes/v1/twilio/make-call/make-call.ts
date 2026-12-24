// twilio/make-call@1: Calls a phone and reads a text aloud, or follows the TwiML at a URL.
// Twilio takes no idempotency key, so a step that has started before does nothing and answers maybe_called.
import { call, fail, type Ctx, account } from "../lib/client.ts";

type Input = {
  to: string;
  from: string;
  say?: string;
  language?: string;
  voice?: string;
  twimlUrl?: string;
  statusCallback?: string;
  record?: boolean;
};
type Output = { status: "called" | "maybe_called"; callSid?: string; callStatus?: string };

const xml = (text: string) => text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_called" };
  if ((input.say === undefined) === (input.twimlUrl === undefined)) throw fail("invalid_input", "give say or twimlUrl, one of them");
  const voice = input.voice ? ` voice="${xml(input.voice)}"` : "";
  const twiml = input.say === undefined ? undefined : `<Response><Say language="${xml(input.language ?? "pt-BR")}"${voice}>${xml(input.say)}</Say></Response>`;
  const { data } = await call(ctx, "POST", `${account(ctx)}/Calls.json`, {
    form: { To: input.to, From: input.from, Twiml: twiml, Url: input.twimlUrl, StatusCallback: input.statusCallback, Record: input.record },
    write: true,
  });
  return { status: "called", callSid: data.sid, callStatus: data.status };
}
