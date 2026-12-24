// assemblyai/start-transcription@1: Starts the transcription of a file; get-transcript answers its text.
// AssemblyAI takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = {
  audioUrl: string;
  language?: string;
  speakers?: boolean;
  speakersExpected?: number;
  models?: string[];
  keyterms?: string[];
  webhookUrl?: string;
  more?: Record<string, unknown>;
};
type Output = { status: "started" | "maybe_started"; transcriptId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const secret = input.webhookUrl ? connection(ctx).webhookSecret : undefined;
  const { data } = await call(ctx, "POST", "/v2/transcript", {
    json: {
      ...input.more,
      audio_url: input.audioUrl, language_code: input.language, speaker_labels: input.speakers || input.speakersExpected ? true : input.speakers, speakers_expected: input.speakersExpected,
      speech_models: input.models, keyterms_prompt: input.keyterms, webhook_url: input.webhookUrl,
      ...(secret ? { webhook_auth_header_name: "X-Webhook-Secret", webhook_auth_header_value: secret } : {}),
    },
    write: true,
  });
  return { status: "started", transcriptId: data.id };
}
