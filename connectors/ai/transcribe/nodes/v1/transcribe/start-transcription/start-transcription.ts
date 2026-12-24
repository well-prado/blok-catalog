// transcribe/start-transcription@1: The name is the job's key: a repeat is refused with conflict and starts
// nothing.
import { type Ctx, ask } from "../lib/client.ts";

type Input = {
  name: string;
  mediaUri: string;
  language?: string;
  speakers?: number;
  outputBucket?: string;
  subtitles?: ("srt" | "vtt")[];
};
type Output = { name: string; state: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { TranscriptionJob: job } = await ask(ctx, "StartTranscriptionJob", {
    TranscriptionJobName: input.name, Media: { MediaFileUri: input.mediaUri }, LanguageCode: input.language, IdentifyLanguage: input.language ? undefined : true,
    OutputBucketName: input.outputBucket, Settings: input.speakers ? { ShowSpeakerLabels: true, MaxSpeakerLabels: input.speakers } : undefined,
    Subtitles: input.subtitles?.length ? { Formats: input.subtitles } : undefined,
  });
  return { name: job.TranscriptionJobName, state: job.TranscriptionJobStatus.toLowerCase() };
}
