import { Filter, FilterParser } from "ldapts";
import { fail, session, textOf, type Ctx } from "../lib/ldap";

type Input = {
  filter: string; values?: Record<string, string>; base?: string; scope?: "base" | "one" | "sub";
  attributes?: string[]; limit?: number; timeoutSeconds?: number;
};
type Entry = { dn: string; attributes: Record<string, string[]> };
type Output = { entries: Entry[]; count: number; more: boolean };

// Never answered, whatever the step asks for: a password, or what stands for one.
const SECRET = /^(userPassword|unicodePwd|dBCSPwd|ntPwdHistory|lmPwdHistory|supplementalCredentials|ms-Mcs-AdmPwd|msLAPS-.*Password.*|msDS-ManagedPassword|krbPrincipalKey|ipaNTHash|sambaNTPassword|sambaLMPassword)$/i;
const BYTES = ["objectGUID", "objectSid", "sIDHistory", "thumbnailPhoto", "jpegPhoto", "userCertificate", "userCertificate;binary"];
const MAX_ANSWER = 5 * 1024 * 1024;

// {name} in the filter takes a value, which stays one value whatever it holds (RFC 4515).
function filterOf(filter: string, values: Record<string, string>): Filter {
  const text = filter.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_, name: string) => {
    if (!Object.hasOwn(values, name)) throw fail("invalid_input", `the filter asks for {${name}}, which is not in values`);
    return Filter.escape(values[name]!);
  });
  try {
    return FilterParser.parseString(text);
  } catch (e) {
    throw fail("invalid_input", `the filter is not an LDAP filter: ${(e as Error).message}`);
  }
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const filter = filterOf(input.filter, input.values ?? {});
  const asked = input.attributes ?? ["*"];
  const secret = asked.find((a) => SECRET.test(a.split(";")[0]!));
  if (secret) throw fail("invalid_input", `${secret} is a password: this node never reads one`);
  const limit = input.limit ?? 100;
  const seconds = input.timeoutSeconds ?? 15;

  return session(ctx, seconds * 1000, async (client, baseDn) => {
    const entries: Entry[] = [];
    let size = 0;
    const pages = client.searchPaginated(input.base ?? baseDn, {
      scope: input.scope ?? "sub", filter, attributes: asked, timeLimit: seconds, paged: { pageSize: Math.min(limit + 1, 500) }, explicitBufferAttributes: BYTES,
    });
    for await (const page of pages) {
      for (const { dn, ...found } of page.searchEntries) {
        if (entries.length === limit) return { entries, count: limit, more: true };
        const attributes: Record<string, string[]> = {};
        for (const [name, value] of Object.entries(found)) {
          if (SECRET.test(name.split(";")[0]!)) continue;
          const all = (Array.isArray(value) ? value : [value]).map((v) => textOf(name, v));
          if (all.length) attributes[name] = all;
          size += all.reduce((sum, v) => sum + v.length, name.length);
        }
        if (size > MAX_ANSWER) throw fail("ldap_too_large", "the entries hold over 5 MB: ask for fewer attributes, or a lower limit");
        entries.push({ dn, attributes });
      }
    }
    return { entries, count: entries.length, more: false };
  });
}
