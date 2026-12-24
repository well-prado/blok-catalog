// heygen/translate-video@1: Translates a video, with the speaker's voice and lips; get-translation answers each
// language.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  videoUrl: string;
  languages: string[];
  title?: string;
  mode?: "speed" | "precision";
  audioOnly?: boolean;
  webhookUrl?: string;
  reference?: string;
};
type Output = { translationIds: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/video-translations", {
    json: {
      video: { type: "url", url: input.videoUrl }, output_languages: input.languages, title: input.title, mode: input.mode,
      translate_audio_only: input.audioOnly, callback_url: input.webhookUrl, callback_id: input.reference,
    },
    headers: ctx.stepKey ? { "idempotency-key": ctx.stepKey } : {},
  });
  return { translationIds: data.data.video_translation_ids };
}
