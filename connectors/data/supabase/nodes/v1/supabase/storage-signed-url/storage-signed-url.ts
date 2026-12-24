// supabase/storage-signed-url@1: Makes a link that opens a private file for a while.
import { call, connection, type Ctx, objectPath } from "../lib/client.ts";

type Input = { bucket: string; path: string; expiresIn: number };
type Output = { url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/storage/v1/object/sign/${objectPath(input)}`, { json: { expiresIn: input.expiresIn } });
  return { url: `${connection(ctx).url!.replace(/\/+$/, "")}/storage/v1${data.signedURL}` };
}
