import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";

const cwd = process.cwd();
const envPath = path.join(cwd, ".env");

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing env file at ${filePath}`);
  }

  const parsed = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    parsed[key] = value;
  }
  return parsed;
}

function waitForSocket(host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const finish = (result) => {
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish({ ok: true }));
    socket.once("timeout", () => finish({ ok: false, reason: "timeout" }));
    socket.once("error", (error) => finish({ ok: false, reason: error.message }));
    socket.connect(port, host);
  });
}

function commandExists(command) {
  const check = spawnSync(command, ["--version"], {
    stdio: "ignore",
  });
  return check.status === 0;
}

async function main() {
  console.log("SRPNT db:doctor");

  let env;
  try {
    env = readEnvFile(envPath);
  } catch (error) {
    console.error(`- ${error.message}`);
    process.exit(1);
  }

  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("- DATABASE_URL is missing from .env");
    process.exit(1);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(databaseUrl);
  } catch {
    console.error("- DATABASE_URL is not a valid URL");
    process.exit(1);
  }

  const host = parsedUrl.hostname;
  const port = Number(parsedUrl.port || "5432");
  const user = decodeURIComponent(parsedUrl.username);
  const password = decodeURIComponent(parsedUrl.password);
  const database = parsedUrl.pathname.replace(/^\//, "");

  console.log(`- DATABASE_URL host: ${host}`);
  console.log(`- DATABASE_URL port: ${port}`);
  console.log(`- DATABASE_URL database: ${database}`);
  console.log(`- DATABASE_URL user: ${user || "(missing)"}`);

  if (host === "localhost" && port === 5432) {
    console.log("- Note: the repo-managed Docker Postgres defaults to localhost:5433 to avoid collisions with system Postgres.");
  }

  const socketResult = await waitForSocket(host, port);
  if (!socketResult.ok) {
    console.error(`- Could not reach ${host}:${port} (${socketResult.reason})`);
    console.error("- If you want the repo-managed database, run `pnpm infra:up` and use port 5433 in .env.");
    process.exit(1);
  }

  console.log(`- TCP connection to ${host}:${port} succeeded`);

  if (!commandExists("psql")) {
    console.log("- psql is not available in PATH, so auth verification was skipped.");
    console.log("- Next step: run `pnpm db:push` and use the error message together with this connectivity check.");
    process.exit(0);
  }

  const authCheck = spawnSync(
    "psql",
    ["-h", host, "-p", String(port), "-U", user, "-d", database, "-c", "select 1"],
    {
      env: {
        ...process.env,
        PGPASSWORD: password,
      },
      encoding: "utf8",
    }
  );

  if (authCheck.status === 0) {
    console.log("- Postgres authentication succeeded");
    process.exit(0);
  }

  const stderr = (authCheck.stderr || "").trim();
  console.error("- Postgres authentication failed");
  if (stderr) {
    console.error(stderr);
  }

  if (stderr.includes('role') && stderr.includes('does not exist')) {
    console.error("- The configured database user does not exist on this Postgres instance.");
  } else if (stderr.includes('database') && stderr.includes('does not exist')) {
    console.error("- The configured database does not exist on this Postgres instance.");
  } else if (stderr.toLowerCase().includes('password authentication failed')) {
    console.error("- The configured password is incorrect for the selected Postgres user.");
  }

  process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
