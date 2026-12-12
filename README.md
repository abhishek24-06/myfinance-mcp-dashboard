# MyFinance MCP Dashboard

Track expenses, income, budgets and recurring bills from a browser or an AI assistant. Both interfaces use the same authenticated Model Context Protocol (MCP) server and PostgreSQL database. Record a purchase in chat, then find the same transaction ID in the dashboard.

![MyFinance overview with category spending, monthly totals and a chat expense draft using sample data](docs/dashboard.png)

## What you can do

| View | Features |
| --- | --- |
| Overview | Check monthly net income, explore spending by category and compare 3, 6 or 12 months of cash flow. |
| Transactions | Search merchants and notes, filter by category, edit entries and inspect transaction IDs. |
| Budgets | Set monthly limits on personal spending and see amounts remaining or over budget. |
| Accounts | Track cash, bank, card and investment balances. Transfers between your accounts are excluded from spending. |
| Recurring bills | Schedule reminders, see upcoming payments and review estimated monthly and annual costs. |

**Ask MyFinance** works in the browser without an AI API key. A local rule-based parser recognizes common finance requests. It calls MCP tools for lookups and opens editable forms for new entries. Review the details and select **Save** to write a record.

Try “How much did I spend this month?”, “What about last month?”, “Spent ₹150 at Campus Cafe for lunch” or “Set my groceries budget to 5000”.

For open-ended requests, connect an MCP host such as Codex. The host chooses tools using its language model.

## Run locally

Install [Bun](https://bun.sh/) and [PostgreSQL](https://www.postgresql.org/download/) 15 or newer. The setup below uses PowerShell, a running local PostgreSQL service and the PostgreSQL command-line tools on your PATH.

### 1. Install dependencies and prepare the database

```powershell
git clone https://github.com/abhishek24-06/myfinance-mcp-dashboard.git
Set-Location myfinance-mcp-dashboard
bun install --frozen-lockfile
bun run prisma generate
createdb -h 127.0.0.1 -U postgres -W myfinance
Copy-Item .env.example app.env
```

Skip database creation if you already have a dedicated MyFinance database. Copy the template only on a fresh installation.

### 2. Configure local sign-in

Open `app.env` in a local editor. Set these values, leaving `LEGACY_BASE_URLS` empty. Replace the example email and database credentials. URL-encode special characters in the database password.

```dotenv
PORT=8788
BASE_URL=http://127.0.0.1:8788
LEGACY_BASE_URLS=
DATABASE_URL=postgresql://postgres:YOUR_ENCODED_PASSWORD@127.0.0.1:5432/myfinance
MYFINANCE_MCP_EMAIL=you@example.com
MYFINANCE_MCP_PASSWORD_HASH=
```

Save the file. From the project directory run this once to set the dashboard password. The script writes the hash directly to the existing password line in `app.env`.

```powershell
$secret = Read-Host "Choose a MyFinance password" -AsSecureString
if ($secret.Length -eq 0) { throw "Enter a password" }
try {
    $env:MYFINANCE_SETUP_PASSWORD = [System.Net.NetworkCredential]::new("", $secret).Password
@"
const file = Bun.file("app.env");
const data = await file.text();
const line = /^MYFINANCE_MCP_PASSWORD_HASH=.*$/m;
if (!line.test(data)) throw new Error("Missing password hash line");
const hash = await Bun.password.hash(process.env.MYFINANCE_SETUP_PASSWORD);
await Bun.write("app.env", data.replace(line, () => "MYFINANCE_MCP_PASSWORD_HASH=" + hash));
"@ | bun -
} finally {
    Remove-Item Env:MYFINANCE_SETUP_PASSWORD
    $secret.Dispose()
}
```

Keep `app.env` private and restrict file access to your user account. On Linux or macOS use `chmod 600 app.env`. Bank connections are optional. For bank credentials, encryption keys and Docker backend setup, see [Self-hosting](docs/SELF_HOSTING.md).

### 3. Apply the schema and start both services

```powershell
bun --env-file=app.env run prisma db push
.\start-local.cmd
```

Open [the dashboard](http://127.0.0.1:5173) and sign in with the configured email and dashboard password. The [health endpoint](http://127.0.0.1:8788/health) should return `ok: true`.

For later sessions, run `.\start-local.cmd` from the project directory. It reuses matching services already running. The equivalent Bun entry point is `bun src/web/start.ts`. If the backend is already running, `bun run frontend` starts just the browser interface.

## Connect Codex

With the backend running, register it once in a terminal with the Codex CLI installed.

```sh
codex mcp add myfinance_local --url http://127.0.0.1:8788/mcp
codex mcp login myfinance_local
codex mcp list
```

Complete sign-in in the browser. In a new Codex chat ask “Use myfinance_local to show this month’s spending by category.” Clients supporting MCP Apps can render the interactive resource at `ui://myfinancemcp/dashboard`.

## Architecture

```mermaid
flowchart LR
    UI[Browser and local chat] --> Proxy[Bun web server :5173]
    Proxy -->|POST /mcp| Server[Express MCP server :8788]
    Host[Codex or another MCP host] -->|Streamable HTTP| Server
    Server -->|OAuth and schema validation| Tools[Finance tools]
    Tools --> Prisma --> DB[(PostgreSQL)]
    Tools -->|On cache miss| FX[Exchange rate providers]
    Server -->|Linked HTML resource| Host
```

The server scopes queries to the signed-in user. Each transaction retains its original currency, base amount and exchange rate. The server calculates reports from stored records. A foreign-currency entry may require internet access for pricing.

| Source | Responsibility |
| --- | --- |
| [src/web](src/web) | Dashboard, local chat, OAuth client, frontend proxy and launcher |
| [src/index.ts](src/index.ts) | HTTP endpoints and authentication middleware |
| [src/mcp.ts](src/mcp.ts) and [src/tools.ts](src/tools.ts) | Tool discovery, validation, finance operations and UI registration |
| [src/ui/dashboard.html](src/ui/dashboard.html) | Embedded MCP Apps dashboard |
| [prisma/schema.prisma](prisma/schema.prisma) | Accounts, transactions, budgets, subscriptions and authorization data |

## Development and verification

```sh
bun run build
bun run lint
bun run check:site
```

For end-to-end testing, set `E2E_DATABASE_URL` in `app.env` to a **separate local test database** and run `bun --env-file=app.env run e2e`. The suite creates and removes test records and requires access to exchange-rate providers. For manual inspection, connect MCP Inspector to the local MCP endpoint using Streamable HTTP.

- [Test results and reproduction steps](docs/capstone/TESTING.md)
- [Live walkthrough and sample prompts](docs/capstone/PANEL_WALKTHROUGH.md)
- [Architecture and capstone presentation](docs/capstone/README.md)

## Credits and license

This capstone extends [MyFinance MCP by Rteam FZE LLC](https://github.com/alex-odoo/myfinance-mcp). Local additions include the standalone web dashboard, Ask MyFinance chat, Windows launcher and embedded dashboard regression check. The bundled static site and deployment scripts belong to the upstream hosted project. Use the local launcher for this version.

Released under the [MIT License](LICENSE). Original copyright © 2026 Rteam FZE LLC.
