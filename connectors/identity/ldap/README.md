# ldap

Finds people, groups and computers in an LDAP directory with `ldapts` (9.3.11): Active Directory, OpenLDAP, FreeIPA. It only
reads.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `ldap/search@1` | Entries that match a filter, up to 1,000 | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `quota_exceeded`, `provider_rejected`, `upstream_unavailable`, `timeout`, `ldap_too_large` | none |

## Steps

One person of an Active Directory:

```json
{
  "name": "found",
  "node": "ldap/search@1",
  "inputs": {
    "filter": "(&(objectCategory=person)(objectClass=user)(sAMAccountName={login}))",
    "values": { "login": "${request.params.login}" },
    "attributes": ["displayName", "mail", "memberOf"]
  },
  "connect": { "ldap": "ldap" }
}
```

`${found.entries.0.attributes.mail.0}` is the address. Every attribute is a list, even one with a single value; one the
entry does not have is absent.

| To find | Filter |
|---|---|
| Accounts not disabled (AD) | `(&(objectCategory=person)(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2)))` |
| Who is in a group, groups inside it too (AD) | `(memberOf:1.2.840.113556.1.4.1941:={group})`, `group` being its DN |
| A person (OpenLDAP) | `(&(objectClass=inetOrgPerson)(uid={login}))` |

## Good to know

- **What comes from outside goes in `values`.** Each one is escaped (RFC 4515), so `*` or `)(uid=*` finds only an entry that
  has that very text. Never build `filter` or `base` with `${request...}`.
- **It never answers a password** (`userPassword`, `unicodePwd`, LAPS and the like), even if the account may read it.
- `objectGUID` and `objectSid` come as Active Directory writes them (`S-1-5-21-...`); photos and certificates in base64.
- `more: true` says the limit cut the answer: narrow the filter. A directory gives entries in no order.
- An Active Directory answers at most 1,500 values of one attribute (a big group's `member`): search for who has the group in
  `memberOf` instead.
- To check a person's login and password use the company's sign-in (the `oidc` connector), not this.
- 5 MB of answer at most (`ldap_too_large`): ask only for the attributes you need.

## Connection

`ldap`, provider `ldap`:

- `url`: ldaps://dc1.example.com, with :port when it is not 636. ldap:// needs startTls.
- `bindDn`: The account that reads: its DN, or user@domain in Active Directory. Give the app one of its own that only reads.
- `password`: Its password (secret).
- `baseDn`: Where searches start: dc=example,dc=com.
- `startTls`: Optional. true: encrypt an ldap:// connection before signing in.
- `ca`: Optional. The certificate, in PEM, of the authority that signed the directory's, when it is the company's own.
- `allowPlain`: Optional. true: send the password in the clear over ldap://. Only inside a private network.

```bash
blokctl connection add ldap --name ldap --field url=ldaps://dc1.example.com --field bindDn=app@example.com \
  --field password=<password> --field baseDn=dc=example,dc=com --field ca="$(cat company-ca.pem)"
```

The password never travels in the clear unless `allowPlain` says so, and the server's certificate is always checked.

The app installs the driver: `bun add ldapts@9.3.11`.

## Fake and tests

`fake/server.ts` starts OpenLDAP in Docker (`kit/docker.ts`) on free ports of 127.0.0.1, with a certificate authority of its own (`openssl`),
and removes that one container at the end. The tests need Docker. What is particular to Active Directory (its ids, its
filters) was checked against its documentation, not against a real one.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.1.0: first release.
