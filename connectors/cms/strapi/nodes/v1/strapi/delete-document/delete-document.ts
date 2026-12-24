// strapi/delete-document@1: Deletes a document.
import { call, type Ctx, typePath } from "../lib/client.ts";

type Input = { type: string; documentId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `${typePath(input.type)}/${encodeURIComponent(input.documentId)}`);
  return { deleted: true };
}
