// brandfetch/get-brand@1: Reads a brand by its domain.
import { call, type Ctx } from "../lib/client.ts";

type Input = { domain: string };
type Output = {
  name: string | null;
  domain: string;
  description: string | null;
  logos: { type: string; theme: string | null; url: string; format: string }[];
  colors: { hex: string; type: string }[];
  fonts: string[];
  links: { name: string; url: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/brands/domain/${encodeURIComponent(input.domain)}`);
  return {
    name: data.name ?? null, domain: data.domain, description: data.description ?? null, colors: (data.colors ?? []).map((c: any) => ({ hex: c.hex, type: c.type })),
    logos: (data.logos ?? []).flatMap((l: any) => (l.formats ?? []).map((f: any) => ({ type: l.type, theme: l.theme ?? null, url: f.src, format: f.format }))),
    fonts: (data.fonts ?? []).flatMap((f: any) => (f.name ? [f.name] : [])), links: (data.links ?? []).map((l: any) => ({ name: l.name, url: l.url })),
  };
}
