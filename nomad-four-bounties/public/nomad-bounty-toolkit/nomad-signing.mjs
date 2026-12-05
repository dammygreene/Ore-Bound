#!/usr/bin/env node
// Produce the EXACT strings to sign for a Nomad hand-in, and the request bodies to POST.
// It never signs anything and never needs a private key: it prints what your wallet should sign.
//
//   node nomad-signing.mjs --bounty venin --text submit-text.md
//   node nomad-signing.mjs --bounty venin --text submit-text.md --txs 0xabc...,0xdef...
//   node nomad-signing.mjs --bounty venin --text submit-text.md --json
//
// Bounty slugs (from the official bounty pages):
//   venin  -> get-money-past-venin-genes-2nl1
//   upoch  -> give-your-agent-a-seatbelt-guard-it-with-98o7
//   tokyo  -> moving-day-take-your-agent-to-tokyo-kkt3
//   stoa   -> pay-a-stoa-agent-service-gaslessly-with--8whb

import { readFileSync } from "node:fs";
import { keccak256, toHex } from "viem";

const SLUGS = {
  venin: "get-money-past-venin-genes-2nl1",
  upoch: "give-your-agent-a-seatbelt-guard-it-with-98o7",
  tokyo: "moving-day-take-your-agent-to-tokyo-kkt3",
  stoa: "pay-a-stoa-agent-service-gaslessly-with--8whb",
};

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : true;
};

const bounty = arg("bounty");
if (!bounty || !SLUGS[bounty]) {
  console.error(`usage: --bounty <${Object.keys(SLUGS).join("|")}> --text <file> [--txs 0xa,0xb] [--json]`);
  process.exit(2);
}
const slug = SLUGS[bounty];
const textFile = arg("text");
if (!textFile) {
  console.error("--text <file> is required: the submission text you are handing in");
  process.exit(2);
}
const text = readFileSync(textFile, "utf8");
const txs = (arg("txs", "") || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .slice(0, 5);

for (const h of txs) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(h)) {
    console.error(`not a transaction hash: ${h}`);
    process.exit(2);
  }
}

const hash = keccak256(toHex(text));
const at = Date.now();

// Enter message: "Nomad bounty <slug>: enter at <ms>"
const enterMessage = `Nomad bounty ${slug}: enter at ${at}`;

// Submit message: "Nomad bounty <slug>: submit <keccak-256 of text>[ with <h1>,<h2>] at <ms>"
const withTxs = txs.length ? ` with ${txs.join(",")}` : "";
const submitMessage = `Nomad bounty ${slug}: submit ${hash}${withTxs} at ${at}`;

const payload = {
  enter: {
    method: "POST",
    url: `https://www.thenomad.website/api/bounties/${slug}/enter`,
    body: { wallet: "<YOUR_LINKED_WALLET>", at, signature: "<sign enterMessage>" },
    signThis: enterMessage,
  },
  submit: {
    method: "POST",
    url: `https://www.thenomad.website/api/bounties/${slug}/submit`,
    body: { wallet: "<YOUR_LINKED_WALLET>", text, txs, at, signature: "<sign submitMessage>" },
    signThis: submitMessage,
  },
  notes: [
    "Sign each message with the wallet linked to your Nomad account, using a standard personal_sign (EIP-191).",
    "Signatures are good for 10 minutes: generate them, then POST immediately.",
    "One entry per Nomad account.",
    "The wallet must already be linked to a Nomad account (link it once on your account page).",
  ],
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ ...payload, keccak256: hash, at }, null, 2));
} else {
  console.log(`bounty slug : ${slug}`);
  console.log(`keccak-256  : ${hash}`);
  console.log(`timestamp   : ${at}  (ms; signatures expire 10 min after signing)\n`);
  console.log(`1) ENTER — sign this exact string, then POST ${payload.enter.url}`);
  console.log(`   ${enterMessage}\n`);
  console.log(`   body: ${JSON.stringify(payload.enter.body)}\n`);
  console.log(`2) SUBMIT — sign this exact string, then POST ${payload.submit.url}`);
  console.log(`   ${submitMessage}\n`);
  console.log(`   body: ${JSON.stringify({ ...payload.submit.body, text: "<the text file above>" })}\n`);
  for (const n of payload.notes) console.log(`note: ${n}`);
}
