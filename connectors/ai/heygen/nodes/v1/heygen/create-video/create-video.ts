// heygen/create-video@1: Makes a video of an avatar, or of a person in a photo, saying a script or an audio;
// get-video answers it when ready.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  avatarId?: string;
  imageUrl?: string;
  script?: string;
  audioUrl?: string;
  voiceId?: string;
  title?: string;
  aspectRatio?: "16:9" | "9:16" | "4:5" | "5:4" | "1:1" | "auto";
  resolution?: "720p" | "1080p" | "4k";
  backgroundColor?: string;
  engine?: string;
  captions?: boolean;
  webhookUrl?: string;
  reference?: string;
};
type Output = { videoId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.avatarId === !input.imageUrl) throw fail("invalid_input", "give avatarId or imageUrl, one of them");
  if (!input.script === !input.audioUrl) throw fail("invalid_input", "give script or audioUrl, one of them");
  const { data } = await call(ctx, "POST", "/videos", {
    json: {
      ...(input.avatarId ? { type: "avatar", avatar_id: input.avatarId } : { type: "image", image: { type: "url", url: input.imageUrl } }),
      script: input.script, audio_url: input.audioUrl, voice_id: input.voiceId, title: input.title, aspect_ratio: input.aspectRatio, resolution: input.resolution,
      background: input.backgroundColor ? { type: "color", value: input.backgroundColor } : undefined, engine: input.engine ? { type: input.engine } : undefined,
      caption: input.captions ? { file_format: "srt" } : undefined, callback_url: input.webhookUrl, callback_id: input.reference,
    },
    headers: ctx.stepKey ? { "idempotency-key": ctx.stepKey } : {},
  });
  return { videoId: data.data.video_id };
}
