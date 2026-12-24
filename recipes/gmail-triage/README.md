# gmail-triage

Sorts a Gmail inbox with AI: each new message gets a label, and one that expects an answer gets a draft in its thread.
It never sends anything: you read the draft and send it yourself.

| Workflow | What it does |
|---|---|
| cron, every 5 minutes | Lists the inbox's messages since the last look; then, in one transaction, queues one job per message and moves the cursor. The first run only notes where to start: older messages are not touched |
| queue `gmail-triage` | The model reads the message and picks a label, made when missing; one that expects an answer gets a draft |

```bash
blokctl add recipe gmail-triage     # also adds the gmail and openai connectors
blokctl connection add google --name gmail --field accessToken=<OAuth token with gmail.modify and gmail.compose>
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_AI_MODEL=<model> blokctl serve --workers
```

Google's access tokens last an hour: refreshing the connection's token is the app's job (see the gmail connector's
README).

- Who you are and how you write goes in `templates/gmail-triage.txt`.
- The labels are the `enum` in `workflows/v1/gmail-triage/sort`.

A crash between listing and queueing changes nothing: the next run lists the same messages, and the job's id keeps each
one sorted once. After a stop of a week or more Gmail no longer has the history, and the recipe starts from now: the
messages in between stay as they are.

`blokctl check` warns (`no-undo`) that a label stays when the draft after it fails. That is what we want: the message
is sorted, and only the draft is missing.

Tested by `tests/gmail-triage.test.ts` against both connectors' fakes: each new message labeled once, a draft only where
an answer is expected, nothing sent, and a history Gmail dropped.
