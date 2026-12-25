// llamaparse/upload-file@1: Uploads a file for start-parse or start-extract.
// LlamaParse takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, upload } from "../lib/client.ts";

type Input = { filename: string; contentBase64: string; purpose?: "parse" | "extract" };
type Output = { status: "created" | "maybe_created"; fileId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const body = upload(input);
  body.append("purpose", input.purpose ?? "parse");
  const { data } = await call(ctx, "POST", "/api/v1/beta/files", { body, write: true });
  return { status: "created", fileId: data.id };
}
