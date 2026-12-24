// firecrawl/verify-webhook@1: Checks a crawl webhook's signature over the raw body and answers its pages.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = {
  type: string;
  crawlId: string;
  pages: { url: string; title: string | null; markdown: string }[];
  error: string | null;
  event: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.firecrawl?.webhookSecret;
  if (!secret) throw new Error("the firecrawl connection has no webhookSecret field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(input.body).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Firecrawl-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    type: String(event?.type ?? ""), crawlId: String(event?.id ?? ""), error: event?.error ?? null, event,
    pages: [event?.data ?? []].flat().map((p: any) => ({ url: p.metadata?.url ?? p.metadata?.sourceURL ?? "", title: [p.metadata?.title].flat()[0] ?? null, markdown: p.markdown ?? "" })),
  };
}
