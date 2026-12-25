// The apollo nodes against the fake Apollo: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchPeople from "../nodes/v1/apollo/search-people/search-people";
import searchPeopleContract from "../nodes/v1/apollo/search-people/search-people.contract.json";
import enrichPerson from "../nodes/v1/apollo/enrich-person/enrich-person";
import enrichPersonContract from "../nodes/v1/apollo/enrich-person/enrich-person.contract.json";
import searchCompanies from "../nodes/v1/apollo/search-companies/search-companies";
import searchCompaniesContract from "../nodes/v1/apollo/search-companies/search-companies.contract.json";
import enrichCompany from "../nodes/v1/apollo/enrich-company/enrich-company";
import enrichCompanyContract from "../nodes/v1/apollo/enrich-company/enrich-company.contract.json";
import saveContact from "../nodes/v1/apollo/save-contact/save-contact";
import saveContactContract from "../nodes/v1/apollo/save-contact/save-contact.contract.json";
import updateContact from "../nodes/v1/apollo/update-contact/update-contact";
import updateContactContract from "../nodes/v1/apollo/update-contact/update-contact.contract.json";
import searchContacts from "../nodes/v1/apollo/search-contacts/search-contacts";
import searchContactsContract from "../nodes/v1/apollo/search-contacts/search-contacts.contract.json";
import listSequences from "../nodes/v1/apollo/list-sequences/list-sequences";
import listSequencesContract from "../nodes/v1/apollo/list-sequences/list-sequences.contract.json";
import addToSequence from "../nodes/v1/apollo/add-to-sequence/add-to-sequence";
import addToSequenceContract from "../nodes/v1/apollo/add-to-sequence/add-to-sequence.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-apollo-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { apollo: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("apollo/search-people@1", () => {
  const input = { titles: [ "cto" ], domains: [ "loja.com" ], employees: [ "1,10" ], limit: 2 };

  test("POST /mixed_people/api_search: what it sends and what it answers", async () => {
    const out = await searchPeople(input as any, ctx());
    expect(out).toEqual({ people: [ { id: "p1", firstName: "Ana", title: "CTO", company: "Loja", hasEmail: true } ], total: 40 } as any);
    fits(out, searchPeopleContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/mixed_people/api_search");
    expect(Object.fromEntries(req.query)).toEqual({ "person_titles[]": "cto", "q_organization_domains_list[]": "loja.com", "organization_num_employees_ranges[]": "1,10", per_page: "2" });
  });

  test("a list goes as the same name again and again", async () => {
    await searchPeople({ titles: ["cto", "ceo"] }, ctx());
    expect(fake.requests[0]!.query.getAll("person_titles[]")).toEqual(["cto", "ceo"]);
  });
});

describe("apollo/enrich-person@1", () => {
  const input = { name: "Ana Silva", domain: "loja.com" };

  test("POST /people/match: what it sends and what it answers", async () => {
    const out = await enrichPerson(input as any, ctx());
    expect(out).toEqual({ person: { id: "c1", name: "Ana Silva", title: "CTO", email: "ana@example.com", emailStatus: "verified", linkedinUrl: null, city: "Campinas", country: "Brazil", company: "Loja" }, confidence: "high" } as any);
    fits(out, enrichPersonContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/people/match");
    expect(Object.fromEntries(req.query)).toEqual({ name: "Ana Silva", domain: "loja.com" });
  });

  test("nobody found: null", async () => {
    fake.script({ path: "/people/match", body: { person: null } });
    expect(await enrichPerson(input, ctx())).toEqual({ person: null, confidence: null });
  });
});

describe("apollo/search-companies@1", () => {
  const input = { keywords: [ "retail" ], locations: [ "brazil" ] };

  test("POST /mixed_companies/search: what it sends and what it answers", async () => {
    const out = await searchCompanies(input as any, ctx());
    expect(out).toEqual({ companies: [ { id: "o1", name: "Loja", domain: "loja.com", website: "http://www.loja.com", linkedinUrl: "http://www.linkedin.com/company/loja", phone: "+55 11 5555", foundedYear: 2015 } ], total: 9 } as any);
    fits(out, searchCompaniesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/mixed_companies/search");
    expect(Object.fromEntries(req.query)).toEqual({ "q_organization_keyword_tags[]": "retail", "organization_locations[]": "brazil" });
  });
});

describe("apollo/enrich-company@1", () => {
  const input = { domain: "loja.com" };

  test("GET /organizations/enrich: what it sends and what it answers", async () => {
    const out = await enrichCompany(input as any, ctx());
    expect(out).toEqual({ company: { id: "o1", name: "Loja", domain: "loja.com", website: "http://www.loja.com", linkedinUrl: "http://www.linkedin.com/company/loja", phone: "+55 11 5555", foundedYear: 2015, industry: "retail", employees: 120, city: "Campinas", country: "Brazil", description: "Sells." } } as any);
    fits(out, enrichCompanyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/organizations/enrich");
    expect(Object.fromEntries(req.query)).toEqual({ domain: "loja.com" });
  });
});

describe("apollo/save-contact@1", () => {
  const input = { firstName: "Ana", lastName: "Silva", email: "ana@example.com", company: "Loja", lists: [ "Site" ] };

  test("POST /contacts: what it sends and what it answers", async () => {
    const out = await saveContact(input as any, ctx());
    expect(out).toEqual({ contactId: "c1" } as any);
    fits(out, saveContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts");
    expect(req.body).toEqual({ first_name: "Ana", last_name: "Silva", email: "ana@example.com", organization_name: "Loja", label_names: [ "Site" ], run_dedupe: true });
  });
});

describe("apollo/update-contact@1", () => {
  const input = { contactId: "c1", stageId: "st1" };

  test("PATCH /contacts/c1: what it sends and what it answers", async () => {
    const out = await updateContact(input as any, ctx());
    expect(out).toEqual({ contactId: "c1" } as any);
    fits(out, updateContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/contacts/c1");
    expect(req.body).toEqual({ contact_stage_id: "st1" });
  });
});

describe("apollo/search-contacts@1", () => {
  const input = { keywords: "ana@example.com" };

  test("POST /contacts/search: what it sends and what it answers", async () => {
    const out = await searchContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: "c1", name: "Ana Silva", title: "CTO", email: "ana@example.com", emailStatus: "verified", linkedinUrl: null, city: "Campinas", country: "Brazil", company: "Loja" } ], total: 1 } as any);
    fits(out, searchContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/contacts/search");
    expect(req.body).toEqual({ q_keywords: "ana@example.com" });
  });
});

describe("apollo/list-sequences@1", () => {
  const input = { name: "Novos" };

  test("POST /emailer_campaigns/search: what it sends and what it answers", async () => {
    const out = await listSequences(input as any, ctx());
    expect(out).toEqual({ sequences: [ { id: "sq1", name: "Novos leads", active: true, archived: false } ], total: 1 } as any);
    fits(out, listSequencesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/emailer_campaigns/search");
    expect(Object.fromEntries(req.query)).toEqual({ q_name: "Novos" });
  });
});

describe("apollo/add-to-sequence@1", () => {
  const input = { sequenceId: "sq1", contactIds: [ "c1" ], mailboxId: "m1" };

  test("POST /emailer_campaigns/sq1/add_contact_ids: what it sends and what it answers", async () => {
    const out = await addToSequence(input as any, ctx());
    expect(out).toEqual({ added: [ "c1" ], skipped: [ { contactId: "c2", reason: "contacts_active_in_other_campaigns" } ] } as any);
    fits(out, addToSequenceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/emailer_campaigns/sq1/add_contact_ids");
    expect(Object.fromEntries(req.query)).toEqual({ emailer_campaign_id: "sq1", "contact_ids[]": "c1", send_email_from_email_account_id: "m1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchPeople, { titles: [ "cto" ], domains: [ "loja.com" ], employees: [ "1,10" ], limit: 2 }, searchPeopleContract, "/mixed_people/api_search"],
  [enrichPerson, { name: "Ana Silva", domain: "loja.com" }, enrichPersonContract, "/people/match"],
  [searchCompanies, { keywords: [ "retail" ], locations: [ "brazil" ] }, searchCompaniesContract, "/mixed_companies/search"],
  [enrichCompany, { domain: "loja.com" }, enrichCompanyContract, "/organizations/enrich"],
  [saveContact, { firstName: "Ana", lastName: "Silva", email: "ana@example.com", company: "Loja", lists: [ "Site" ] }, saveContactContract, "/contacts"],
  [updateContact, { contactId: "c1", stageId: "st1" }, updateContactContract, "/contacts/c1"],
  [searchContacts, { keywords: "ana@example.com" }, searchContactsContract, "/contacts/search"],
  [listSequences, { name: "Novos" }, listSequencesContract, "/emailer_campaigns/search"],
  [addToSequence, { sequenceId: "sq1", contactIds: [ "c1" ], mailboxId: "m1" }, addToSequenceContract, "/emailer_campaigns/sq1/add_contact_ids"],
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
    const e: any = await run(input, ctx({ connections: { apollo: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
