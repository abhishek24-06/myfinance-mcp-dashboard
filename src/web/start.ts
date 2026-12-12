import { readFile } from "node:fs/promises";

const backend = new URL(process.env.MYFINANCE_BACKEND ?? "http://127.0.0.1:8788");
if (backend.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(backend.hostname)) {
  throw new Error("Use a loopback HTTP URL for MYFINANCE_BACKEND");
}

async function ready() {
  try {
    const response = await fetch(new URL("/health", backend), { signal: AbortSignal.timeout(1500) });
    const health = await response.json() as { ok: boolean; server: string };
    return health.ok && health.server === "myfinancemcp";
  } catch {
    return false;
  }
}

if (!(await ready())) {
  // Keep literal dollar signs in the Argon2 hash when Bun loads app.env.
  const settings = await readFile("app.env", "utf8");
  const hash = settings.match(/^MYFINANCE_MCP_PASSWORD_HASH=(.+)$/m)?.[1]?.trim();
  if (!hash) throw new Error("Check MYFINANCE_MCP_PASSWORD_HASH in app.env.");
  const child = Bun.spawn([process.execPath, "--env-file=app.env", "src/index.ts"], {
    env: { ...process.env, MYFINANCE_MCP_PASSWORD_HASH: hash, MYFINANCE_BIND_HOST: "127.0.0.1" },
    stdout: "inherit", stderr: "inherit",
  });
  process.on("exit", () => child.kill());
  process.on("SIGINT", () => process.exit(0));
  child.exited.then(() => process.exit(1));
  const deadline = Date.now() + 30000;
  while (!(await ready())) {
    if (Date.now() > deadline) throw new Error("Check PostgreSQL and the backend port in app.env.");
    await Bun.sleep(350);
  }
}
console.log("MyFinance backend ready at " + backend.origin);
try {
  await import("./server");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
  const port = Number(process.env.MYFINANCE_WEB_PORT ?? 5173);
  const origin = "http://127.0.0.1:" + port;
  const config = await fetch(origin + "/config", {
    redirect: "error",
    signal: AbortSignal.timeout(1500),
  }).then(response => response.ok ? response.json() as Promise<Record<string, unknown>> : null)
    .catch(() => null);
  if (config?.backend !== backend.origin || !Array.isArray(config.expense) || !Array.isArray(config.income)) {
    console.error(`Port ${port} is occupied. Set $env:MYFINANCE_WEB_PORT to a free port and run .\\start-local.cmd again.`);
    process.exit(1);
  }
  console.log("MyFinance dashboard already running at " + origin);
}
