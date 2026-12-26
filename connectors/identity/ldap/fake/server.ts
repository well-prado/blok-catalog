// LDAP is not HTTP: the tests run against OpenLDAP in Docker (osixia/openldap, kit/docker.ts), with a certificate
// authority made on each start (needs openssl; the image's own expired). Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "ldapts";
import { freePort, startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-ldap-pass";
export const BASE = "dc=example,dc=org";
const ADMIN = `cn=admin,${BASE}`;

function certificates(): string {
  const dir = mkdtempSync(join(tmpdir(), "blokcat-ldap-"));
  const openssl = (...args: string[]) => {
    const r = Bun.spawnSync(["openssl", ...args], { cwd: dir, stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error(`openssl ${args[0]} failed: ${r.stderr}`);
  };
  const key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"];
  writeFileSync(join(dir, "names"), "subjectAltName=DNS:localhost\n");
  openssl("req", "-x509", ...key, "-keyout", "ca.key", "-out", "ca.crt", "-days", "2", "-subj", "/CN=Fake company CA");
  openssl("req", ...key, "-keyout", "ldap.key", "-out", "ldap.csr", "-subj", "/CN=localhost");
  openssl("x509", "-req", "-in", "ldap.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-out", "ldap.crt", "-days", "2", "-extfile", "names");
  return dir;
}

export async function startLdap() {
  const certs = certificates();
  const ca = readFileSync(join(certs, "ca.crt"), "utf8");
  const tlsPort = freePort();
  const box = await startContainer({
    image: "osixia/openldap:1.5.0", port: 389, args: ["--hostname", "localhost", "-p", `127.0.0.1:${tlsPort}:636`, "-v", `${certs}:/fake-certs:ro`, "--entrypoint", "/bin/sh"],
    command: ["-c", "cp /fake-certs/ca.crt /fake-certs/ldap.crt /fake-certs/ldap.key /container/service/slapd/assets/certs/ && exec /container/tool/run"],
    env: { LDAP_ADMIN_PASSWORD: PASSWORD, LDAP_DOMAIN: "example.org", LDAP_TLS_VERIFY_CLIENT: "never" },
    ready: async () => {
      // The image starts the server once to set it up, then again for good: only the second one listens on TLS.
      const c = new Client({ url: `ldaps://localhost:${tlsPort}`, connectTimeout: 2000, timeout: 2000, tlsOptions: { rejectUnauthorized: false } });
      await c.bind(ADMIN, PASSWORD).finally(() => c.unbind().catch(() => {}));
    },
  }).finally(() => rmSync(certs, { recursive: true, force: true }));
  const conn = { url: `ldaps://localhost:${tlsPort}`, bindDn: ADMIN, password: PASSWORD, baseDn: BASE, ca };
  return { ...box, conn, plainUrl: `ldap://localhost:${box.port}` };
}

if (import.meta.main) {
  const server = await startLdap();
  console.log(`OpenLDAP as ${server.name}:`, server.conn, server.plainUrl);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
