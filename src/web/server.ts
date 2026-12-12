import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "../categories";

const backend = new URL(process.env.MYFINANCE_BACKEND ?? "http://127.0.0.1:8788");
if (backend.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(backend.hostname)) {
  throw new Error("MYFINANCE_BACKEND must be a local HTTP origin");
}
const port = Number(process.env.MYFINANCE_WEB_PORT ?? 5173);
const origin = "http://127.0.0.1:" + port;
const assets = new Map([
  ["/", "index.html"],
  ["/app.js", "app.js"],
  ["/chat.js", "chat.js"],
  ["/app.css", "app.css"],
]);
const headers = {
  "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.headers.get("host") !== new URL(origin).host) return new Response(null, { status: 403 });
    if (request.method === "GET") {
      const file = assets.get(path);
      if (file) return new Response(Bun.file(import.meta.dir + "/" + file), { headers });
      if (path === "/config") {
        return Response.json({
          backend: backend.origin,
          expense: EXPENSE_CATEGORIES,
          income: INCOME_CATEGORIES,
        }, { headers });
      }
    }
    // Keep credentials and browser cookies out of the proxy except for the explicit bearer header.
    if (request.method !== "POST" || request.headers.get("origin") !== origin ||
        !["/register", "/token", "/revoke", "/mcp"].includes(path)) {
      return new Response(null, { status: 404 });
    }
    const forwarded = new Headers();
    for (const key of ["content-type", "accept", "authorization", "mcp-protocol-version"]) {
      const value = request.headers.get(key);
      if (value) forwarded.set(key, value);
    }
    try {
      const result = await fetch(backend.origin + path, {
        method: "POST", headers: forwarded, body: await request.arrayBuffer(), redirect: "error",
      });
      return new Response(result.body, {
        status: result.status,
        headers: { ...headers, "Content-Type": result.headers.get("content-type") ?? "application/json" },
      });
    } catch {
      return Response.json({ error: "Start the MyFinance backend and try again." }, { status: 502 });
    }
  },
});
console.log("MyFinance dashboard " + origin);
