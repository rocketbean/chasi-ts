#!/usr/bin/env node
/**
 * npm run key: saves a random oauthkey in .env. It never replaces a key of your own.
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import { parse } from "dotenv";

const PUBLIC_KEYS = ["chasi", "chasi-dev"]; // the same list as in src/package/framework/Server/AuthKey.ts
const FILE = ".env";

if (!fs.existsSync(FILE)) {
  console.error("There is no .env here yet. Make it first: cp template.env .env");
  process.exit(1);
}

const before = fs.readFileSync(FILE, "utf8");
const old = (parse(before).oauthkey ?? "").trim();
// to compare two servers without showing the key
const print = (key) => createHash("sha256").update(key).digest("hex").slice(0, 8);

if (old && !PUBLIC_KEYS.includes(old.toLowerCase())) {
  console.log(`.env has an oauthkey already, so nothing was changed. Its fingerprint is ${print(old)}.`);
  console.log("To make a new one, empty that line and run this again. Everyone then has to sign in again.");
} else {
  const key = randomBytes(32).toString("hex");
  const newline = before.includes("\r\n") ? "\r\n" : "\n";
  const line = /^[ \t]*(?:export[ \t]+)?oauthkey[ \t]*=[^\r\n]*/gm;
  let after = before.replace(line, `oauthkey=${key}`);
  if (after === before) after = `${before}${!before || before.endsWith("\n") ? "" : newline}oauthkey=${key}${newline}`;
  if (parse(after).oauthkey !== key) {
    console.error("The oauthkey line in .env could not be changed. Please change it by hand.");
    process.exit(1);
  }
  fs.writeFileSync(FILE, after);
  console.log(`Saved a new oauthkey in .env. Its fingerprint is ${print(key)}.`);
  console.log("Keep a safe copy: .env is not saved in git. Every server of the same environment needs the same key.");
}
