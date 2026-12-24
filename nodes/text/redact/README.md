# text/redact@1

Takes personal data and secrets out of a text before it goes to a model, a log or somebody else: e-mails, phones, CPF, CNPJ, card numbers, IPv4 addresses, and API keys, tokens and private keys. Each value becomes a tag such as [EMAIL_1], the same value the same tag; found says which was which. It finds shapes, not meanings: a name or a street address stays.

- Input: `kinds` array, `text` string (required)
- Output: `text` string (required), `found` array (required), `clean` boolean (required)
- Errors: none
- Effects: none
- Connections: none
- Add: `blokctl node add text/redact@1`

`text/mask@1`, in the core, masks one value you already have; this node looks for them inside a text.
