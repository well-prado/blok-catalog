// box/share-file@1: Gives a file a shared link, or answers the one it has with the new access.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string; access: "open" | "company" | "collaborators" };
type Output = { url: string; downloadUrl: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/2.0/files/${encodeURIComponent(input.id)}`, { query: { fields: "shared_link" }, json: { shared_link: { access: input.access } } });
  return { url: data.shared_link.url, downloadUrl: data.shared_link.download_url ?? null };
}
