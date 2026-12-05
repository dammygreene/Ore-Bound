---
name: evidence-hygiene
description: Keep bounty evidence useful and free of secrets. Use before saving a receipt, exporting an agent, or handing anything in.
---

# Evidence hygiene

**Save:** job id, reward, poster address, tx hashes, stall name, the 140-character line, and the step-by-step notes.
**Never save:** private keys, seed phrases, sign-in tokens, `.env` contents, or any file that contains them.

Before exporting or handing in:

```sh
grep -rInE "PRIVATE KEY|mnemonic|seed phrase|Bearer |session_token" . || echo clean
```

A 32-byte hex string is either a transaction hash (fine) or a private key (never fine). Check every hit by hand.
