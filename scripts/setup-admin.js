import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { db, provisionFirstAdmin } from "../api/_lib/db.js";
import { hashPassword, normalizeEmail, validEmail, validPassword } from "../api/_lib/password.js";

async function readPassword() {
  const muted = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const input = createInterface({ input: process.stdin, output: muted, terminal: true });
  try {
    process.stderr.write("First administrator password (hidden): ");
    return await input.question("");
  } finally {
    input.close();
    process.stderr.write("\n");
  }
}

async function main() {
  const email = normalizeEmail(process.argv[2]);
  if (!validEmail(email) || process.argv.length !== 3 || !process.stdin.isTTY) {
    console.error("Usage: npm run setup:admin -- <email> from an interactive terminal.");
    process.exitCode = 1;
    return;
  }
  if (!process.env.TURSO_DATABASE_URL) {
    console.error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN for the intended database before running setup.");
    process.exitCode = 1;
    return;
  }

  const password = await readPassword();
  if (!validPassword(password)) {
    console.error("Use a password between 12 and 256 characters.");
    process.exitCode = 1;
    return;
  }

  const client = db();
  try {
    const created = await provisionFirstAdmin({ id: randomUUID(), email, passwordHash: await hashPassword(password) });
    console.log(created
      ? `Created administrator ${email} and linked the legacy CV library.`
      : `Administrator ${email} was already provisioned. The saved password and ownership were preserved.`);
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error.message === "This database already has accounts." ? error.message : "Administrator setup failed. Check the database connection and try again.");
  process.exitCode = 1;
});
