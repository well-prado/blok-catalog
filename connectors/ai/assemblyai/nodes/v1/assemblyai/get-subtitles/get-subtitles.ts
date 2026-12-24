// assemblyai/get-subtitles@1: Answers a finished transcription as subtitles.
import { call, type Ctx } from "../lib/client.ts";

type Input = { transcriptId: string; format: "srt" | "vtt"; charsPerCaption?: number };
type Output = { subtitles: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes } = await call(ctx, "GET", `/v2/transcript/${encodeURIComponent(input.transcriptId)}/${input.format}`, { query: { chars_per_caption: input.charsPerCaption } });
  return { subtitles: new TextDecoder().decode(bytes) };
}
