// assemblyai/upload-file@1: Gives AssemblyAI a file that has no public address; its answer goes to
// start-transcription.
import { call, type Ctx } from "../lib/client.ts";

type Input = { contentBase64: string };
type Output = { audioUrl: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/upload", { body: Buffer.from(input.contentBase64, "base64"), headers: { "content-type": "application/octet-stream" } });
  return { audioUrl: data.upload_url };
}
