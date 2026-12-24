# aws-iam

Create, list and remove the users of an AWS account and put them in groups.

| Node | What it does | Effects |
|---|---|---|
| `aws-iam/list-users@1` | Lists the account's users. `{pathPrefix?, limit?, marker?}` → `{users, nextMarker}` | none |
| `aws-iam/get-user@1` | Reads a user and the groups it is in. `{userName}` → `{user, groups}` | none |
| `aws-iam/create-user@1` | Creates a user, with no password, key or permission. A name that is taken is a conflict, so a repeat never makes two. `{userName, path?, tags?}` → `{user}` | `aws.iam.write` |
| `aws-iam/delete-user@1` | Deletes a user. AWS refuses one that still has keys, a password, groups or policies: that is a conflict. `{userName}` → `{status}` | `aws.iam.delete` |
| `aws-iam/list-groups@1` | Lists the account's groups. `{limit?, marker?}` → `{groups, nextMarker}` | none |
| `aws-iam/add-to-group@1` | Puts a user in a group, which gives it the group's permissions. One already in it stays in it. `{userName, groupName}` → `{status}` | `aws.iam.write` |
| `aws-iam/remove-from-group@1` | Takes a user out of a group, and with it the group's permissions. `{userName, groupName}` → `{status}` | `aws.iam.write` |

Errors are the catalog's common codes (STANDARD.md), the message in AWS IAM's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. IAM answers a throttled call with HTTP 400: it is `rate_limited` all the same. `conflict` is a name that is taken, or a user that still has keys, groups or policies.

## Connection

`aws-iam`, provider `aws-iam`:

- `accessKeyId`: The access key id, with iam:ListUsers, iam:GetUser, iam:CreateUser, iam:DeleteUser, iam:ListGroups, iam:AddUserToGroup and iam:RemoveUserFromGroup, as the nodes you use need.
- `secretAccessKey`: Its secret access key (secret).
- `sessionToken`: Optional. For temporary credentials (secret).
- `region`: Optional. Default us-east-1, where IAM is signed for the common partition; cn-north-1 for China, us-gov-west-1 for GovCloud (with their apiBase).
- `apiBase`: Optional. Default https://iam.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add aws-iam --name aws-iam --field accessKeyId=<accessKeyId> --field secretAccessKey=<secretAccessKey>
```

## Steps

```json
{ "name": "listUsers", "node": "aws-iam/list-users@1", "inputs": { "limit": 2 }, "connect": { "aws-iam": "aws-iam" } }
```

```json
{ "name": "getUser", "node": "aws-iam/get-user@1", "inputs": { "userName": "ada" }, "connect": { "aws-iam": "aws-iam" } }
```

```json
{ "name": "createUser", "node": "aws-iam/create-user@1", "inputs": { "userName": "ada", "tags": { "team": "sales" } }, "connect": { "aws-iam": "aws-iam" } }
```

```json
{ "name": "deleteUser", "node": "aws-iam/delete-user@1", "inputs": { "userName": "ada" }, "connect": { "aws-iam": "aws-iam" } }
```

```json
{ "name": "listGroups", "node": "aws-iam/list-groups@1", "inputs": {}, "connect": { "aws-iam": "aws-iam" } }
```

```json
{ "name": "addToGroup", "node": "aws-iam/add-to-group@1", "inputs": { "userName": "ada", "groupName": "devs" }, "connect": { "aws-iam": "aws-iam" } }
```

```json
{ "name": "removeFromGroup", "node": "aws-iam/remove-from-group@1", "inputs": { "userName": "ada", "groupName": "devs" }, "connect": { "aws-iam": "aws-iam" } }
```

## Use it

`examples/aws-iam-list-users.json` is ejected as `workflows/v1/aws-iam-list-users/aws-iam-list-users.json`: `POST /aws-iam/list-users` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/IAM/latest/APIReference/welcome.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
