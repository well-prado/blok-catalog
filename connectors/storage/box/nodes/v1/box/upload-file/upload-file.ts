// box/upload-file@1: Uploads a new file of at most 5 MB to a folder.
import { call, type Ctx, itemOf, FIELDS } from "../lib/client.ts";

type Input = { folderId: string; name: string; contentBase64: string };
type Output = {
  file: { id: string; name: string; folder: boolean; bytes: number | null; modifiedAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const form = new FormData();
  form.set("attributes", JSON.stringify({ name: input.name, parent: { id: input.folderId } })); // Box wants it before the file
  form.set("file", new Blob([Buffer.from(input.contentBase64, "base64")]), input.name);
  const { data } = await call(ctx, "POST", "/api/2.0/files/content", { body: form, query: { fields: FIELDS } });
  return { file: itemOf(data.entries[0]) };
}
