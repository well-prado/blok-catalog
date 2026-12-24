// assemblyai/delete-transcript@1: Deletes a transcription's text and audio from AssemblyAI.
import { call, type Ctx } from "../lib/client.ts";

type Input = { transcriptId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/v2/transcript/${encodeURIComponent(input.transcriptId)}`);
  return { deleted: true };
}
