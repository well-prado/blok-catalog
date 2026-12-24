// unleashed/list-products@1: Lists the products on sale, by code or words.
import { call, type Ctx, date } from "../lib/client.ts";

type Input = {
  search?: string;
  code?: string;
  barcode?: string;
  obsolete?: boolean;
  modifiedSince?: string;
  page?: number;
  limit?: number;
};
type Output = {
  products: { productId: string; code: string; description: string; barcode: string | null; group: string | null; sellPrice: number | null; purchasePrice: number | null; obsolete: boolean; updatedAt: string | null }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/Products/${input.page ?? 1}`, {
    query: { product: input.search, productCode: input.code, ProductBarcode: input.barcode, includeObsolete: input.obsolete, modifiedSince: input.modifiedSince, pageSize: input.limit ?? 200 },
  });
  const products = data.Items.map((x: any) => ({
    productId: x.Guid, code: x.ProductCode, description: x.ProductDescription ?? "", barcode: x.Barcode ?? null, group: x.ProductGroup?.GroupName ?? null, sellPrice: x.DefaultSellPrice ?? null, purchasePrice: x.DefaultPurchasePrice ?? null,
    obsolete: x.Obsolete ?? false, updatedAt: date(x.LastModifiedOn),
  }));
  return { products, total: data.Pagination?.NumberOfItems ?? data.Items.length, pages: data.Pagination?.NumberOfPages ?? 1 };
}
