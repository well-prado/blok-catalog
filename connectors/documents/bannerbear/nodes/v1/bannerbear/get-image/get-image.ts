// bannerbear/get-image@1: Reads an image: where its files are once completed.
import { call, type Ctx, imageOf } from "../lib/client.ts";

type Input = { id: string };
type Output = {
  id: string;
  status: "pending" | "completed" | "failed";
  png: string | null;
  jpg: string | null;
  pdf: string | null;
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return imageOf((await call(ctx, "GET", `/images/${encodeURIComponent(input.id)}`)).data);
}
