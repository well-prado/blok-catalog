// A fake Unleashed on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the unleashed connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

import { createHmac } from "node:crypto";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ Description: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/Products/1", () => Response.json({ Pagination: { NumberOfItems: 1, PageSize: 200, PageNumber: 1, NumberOfPages: 1 }, Items: [{ Guid: "23280680-a2bd-4873-a390-501e0f3399d1", ProductCode: "NAIL-M", ProductDescription: "Medium Nails", Barcode: null, ProductGroup: { GroupName: "Nails" }, DefaultSellPrice: 2, DefaultPurchasePrice: 1, Obsolete: false, LastModifiedOn: "/Date(1564963200000)/" }] })],
  ["GET", "/StockOnHand/1", () => Response.json({ Pagination: { NumberOfItems: 1, PageSize: 200, PageNumber: 1, NumberOfPages: 1 }, Items: [{ ProductGuid: "23280680-a2bd-4873-a390-501e0f3399d1", ProductCode: "NAIL-M", ProductDescription: "Medium Nails", WarehouseCode: "MAIN", QtyOnHand: 10, AllocatedQty: 3, AvailableQty: 7, OnPurchase: 0, AvgCost: 1.5 }] })],
  ["GET", "/StockOnHand/23280680-a2bd-4873-a390-501e0f3399d1", () => Response.json({ ProductGuid: "23280680-a2bd-4873-a390-501e0f3399d1", ProductCode: "NAIL-M", ProductDescription: "Medium Nails", WarehouseCode: "MAIN", QtyOnHand: 10, AllocatedQty: 3, AvailableQty: 7, OnPurchase: 0, AvgCost: 1.5 })],
  ["GET", "/SalesOrders/1", () => Response.json({ Pagination: { NumberOfItems: 1, PageSize: 200, PageNumber: 1, NumberOfPages: 1 }, Items: [{ Guid: "23280680-a2bd-4873-a390-501e0f3399d1", OrderNumber: "SO-138", OrderDate: "/Date(1564963200000)/", RequiredDate: "/Date(1564963200000)/", CompletedDate: null, OrderStatus: "Parked", Customer: { CustomerCode: "WADE", CustomerName: "Wade's" }, Warehouse: { WarehouseCode: "MAIN" }, Currency: { CurrencyCode: "GBP" }, SubTotal: 10, TaxTotal: 2, Total: 12, SalesOrderLines: [{ LineNumber: 1, Product: { ProductCode: "NAIL-M", ProductDescription: "Medium Nails" }, OrderQuantity: 5, UnitPrice: 2, LineTotal: 10 }] }] })],
  ["GET", "/SalesOrders/23280680-a2bd-4873-a390-501e0f3399d1", () => Response.json({ Guid: "23280680-a2bd-4873-a390-501e0f3399d1", OrderNumber: "SO-138", OrderDate: "/Date(1564963200000)/", RequiredDate: "/Date(1564963200000)/", CompletedDate: null, OrderStatus: "Parked", Customer: { CustomerCode: "WADE", CustomerName: "Wade's" }, Warehouse: { WarehouseCode: "MAIN" }, Currency: { CurrencyCode: "GBP" }, SubTotal: 10, TaxTotal: 2, Total: 12, SalesOrderLines: [{ LineNumber: 1, Product: { ProductCode: "NAIL-M", ProductDescription: "Medium Nails" }, OrderQuantity: 5, UnitPrice: 2, LineTotal: 10 }] })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("api-auth-id") === "fake-unleashed-apiid" && req.headers.get("api-auth-signature") === createHmac("sha256", "fake-unleashed-apikey").update(req.query.toString()).digest("base64");

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Unleashed on ${startFake().url}`);
