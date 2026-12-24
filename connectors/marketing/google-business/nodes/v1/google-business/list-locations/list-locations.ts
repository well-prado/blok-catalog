// google-business/list-locations@1: Lists an account's locations, a page at a time.
import { call, type Ctx, accountPath } from "../lib/client.ts";

type Input = { account: string; filter?: string; limit?: number; cursor?: string };
type Output = {
  locations: { id: string; title: string; storeCode: string | null; phone: string | null; website: string | null; address: string | null; mapsUrl: string | null; reviewUrl: string | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/${accountPath(input.account)}/locations`, {
    query: { readMask: "name,title,storeCode,phoneNumbers,websiteUri,storefrontAddress,metadata", filter: input.filter, pageSize: input.limit ?? 50, pageToken: input.cursor },
  });
  const addressOf = (x: any) => (x ? [...(x.addressLines ?? []), x.locality, x.administrativeArea, x.postalCode, x.regionCode].filter(Boolean).join(", ") : null);
  return {
    locations: (data.locations ?? []).map((x: any) => ({
      id: x.name, title: x.title ?? "", storeCode: x.storeCode || null, phone: x.phoneNumbers?.primaryPhone ?? null, website: x.websiteUri ?? null, address: addressOf(x.storefrontAddress),
      mapsUrl: x.metadata?.mapsUri ?? null, reviewUrl: x.metadata?.newReviewUri ?? null,
    })),
    cursor: data.nextPageToken ?? null,
  };
}
