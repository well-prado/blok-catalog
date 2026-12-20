// s3/get-object@1: reads an object with Bun's built-in S3 client; implements storage/get@1. It answers contentBase64
// always, and text or base64 as `as` asks. A missing key is not_found. Keys come only from the step's `s3`
// connection. Reads change nothing, so a replayed step just reads again.
import { client, type Ctx, s3Failure } from "../lib/client";

type Input = { key: string; as?: "text" | "base64" };
type Output = { key: string; size: number; contentBase64: string; text?: string; base64?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const s3 = client(ctx.connections?.s3);
  let bytes: Uint8Array;
  try {
    bytes = await s3.file(input.key).bytes();
  } catch (e: any) {
    throw s3Failure(e, `get ${input.key}`);
  }
  const contentBase64 = Buffer.from(bytes).toString("base64");
  const body = input.as === "base64" ? { base64: contentBase64 } : { text: new TextDecoder().decode(bytes) };
  return { key: input.key, size: bytes.length, contentBase64, ...body };
}
