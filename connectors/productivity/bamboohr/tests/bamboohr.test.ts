// The bamboohr nodes against the fake BambooHR: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listEmployees from "../nodes/v1/bamboohr/list-employees/list-employees";
import listEmployeesContract from "../nodes/v1/bamboohr/list-employees/list-employees.contract.json";
import createEmployee from "../nodes/v1/bamboohr/create-employee/create-employee";
import createEmployeeContract from "../nodes/v1/bamboohr/create-employee/create-employee.contract.json";
import listTimeOff from "../nodes/v1/bamboohr/list-time-off/list-time-off";
import listTimeOffContract from "../nodes/v1/bamboohr/list-time-off/list-time-off.contract.json";
import requestTimeOff from "../nodes/v1/bamboohr/request-time-off/request-time-off";
import requestTimeOffContract from "../nodes/v1/bamboohr/request-time-off/request-time-off.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { companyDomain: "fake-bamboohr-companydomain", apiKey: "fake-bamboohr-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { bamboohr: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("bamboohr/list-employees@1", () => {
  const input = {};

  test("GET /api/v1/employees/directory: what it sends and what it answers", async () => {
    const out = await listEmployees(input as any, ctx());
    expect(out).toEqual({ employees: [ { id: "4", name: "Ada Lovelace", jobTitle: "Engineer", department: null, email: "ada@example.com" } ] } as any);
    fits(out, listEmployeesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/employees/directory");
  });
});

describe("bamboohr/create-employee@1", () => {
  const input = { firstName: "Ada", lastName: "Lovelace" };

  test("POST /api/v1/employees: what it sends and what it answers", async () => {
    const out = await createEmployee(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "9" } as any);
    fits(out, createEmployeeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/employees");
    expect(req.body).toEqual({ firstName: "Ada", lastName: "Lovelace" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createEmployee(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createEmployeeContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("bamboohr/list-time-off@1", () => {
  const input = { start: "2026-01-01", end: "2026-01-31", status: "approved" };

  test("GET /api/v1/time_off/requests: what it sends and what it answers", async () => {
    const out = await listTimeOff(input as any, ctx());
    expect(out).toEqual({ requests: [ { id: "1", employeeId: "4", name: "Ada Lovelace", start: "2026-01-05", end: "2026-01-06", type: "Vacation", status: "approved", amount: 2, unit: "days" } ] } as any);
    fits(out, listTimeOffContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/time_off/requests");
    expect(Object.fromEntries(req.query)).toEqual({ start: "2026-01-01", end: "2026-01-31", status: "approved" });
  });
});

describe("bamboohr/request-time-off@1", () => {
  const input = { employeeId: "4", start: "2026-01-05", end: "2026-01-06", timeOffTypeId: "78" };

  test("PUT /api/v1/employees/4/time_off/request: what it sends and what it answers", async () => {
    const out = await requestTimeOff(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "1348" } as any);
    fits(out, requestTimeOffContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/v1/employees/4/time_off/request");
    expect(req.body).toEqual({ status: "requested", start: "2026-01-05", end: "2026-01-06", timeOffTypeId: "78" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await requestTimeOff(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, requestTimeOffContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listEmployees, {}, listEmployeesContract, "/api/v1/employees/directory"],
  [createEmployee, { firstName: "Ada", lastName: "Lovelace" }, createEmployeeContract, "/api/v1/employees"],
  [listTimeOff, { start: "2026-01-01", end: "2026-01-31", status: "approved" }, listTimeOffContract, "/api/v1/time_off/requests"],
  [requestTimeOff, { employeeId: "4", start: "2026-01-05", end: "2026-01-06", timeOffTypeId: "78" }, requestTimeOffContract, "/api/v1/employees/4/time_off/request"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { bamboohr: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
