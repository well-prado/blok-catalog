// couchdb/delete-document@1: Deletes a document; one that is not there is no error.
import { call, type Ctx, at } from "../lib/client.ts";

type Input = { database: string; id: string; rev?: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = at(input.database, input.id);
  try {
    const rev = input.rev ?? (await call(ctx, "HEAD", path)).headers.get("etag")?.replace(/^W\/|"/g, "");
    await call(ctx, "DELETE", path, { query: { rev } });
    return { deleted: true };
  } catch (e: any) {
    if (e.code === "not_found") return { deleted: false };
    throw e;
  }
}
