// transcribe/get-transcription@1: Reads how a job is and, when it ended, where its text is.
import { type Ctx, ask } from "../lib/client.ts";

type Input = { name: string };
type Output = {
  state: string;
  language: string | null;
  transcriptUrl: string | null;
  subtitleUrls: string[];
  failure: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { TranscriptionJob: job } = await ask(ctx, "GetTranscriptionJob", { TranscriptionJobName: input.name });
  return {
    state: job.TranscriptionJobStatus.toLowerCase(), language: job.LanguageCode ?? null, transcriptUrl: job.Transcript?.TranscriptFileUri ?? null,
    subtitleUrls: job.Subtitles?.SubtitleFileUris ?? [], failure: job.FailureReason ?? null,
  };
}
