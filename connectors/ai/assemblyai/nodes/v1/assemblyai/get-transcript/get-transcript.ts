// assemblyai/get-transcript@1: Reads a transcription: how it goes, and once it ends its text and who said what.
import { call, type Ctx, stateOf } from "../lib/client.ts";

type Input = { transcriptId: string };
type Output = {
  state: "queued" | "running" | "succeeded" | "failed";
  text: string | null;
  language: string | null;
  seconds: number | null;
  confidence: number | null;
  utterances: { speaker: string; text: string; start: number; end: number }[];
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v2/transcript/${encodeURIComponent(input.transcriptId)}`);
  return {
    state: stateOf(data.status), text: data.text ?? null, language: data.language_code ?? null, seconds: data.audio_duration ?? null, confidence: data.confidence ?? null,
    utterances: (data.utterances ?? []).map((u: any) => ({ speaker: u.speaker ?? "", text: u.text, start: u.start, end: u.end })), error: data.error ?? null,
  };
}
