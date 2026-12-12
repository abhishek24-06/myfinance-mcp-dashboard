# MyFinance validation record

Run date: 11 December 2026. Environment: Windows, Bun 1.4.5, Node 24.19.0, PostgreSQL 17 and MCP Inspector 2.13.0. Each database run used a newly initialized loopback-only cluster and a disposable test account. The public FX service supplied rates for the end-to-end suite. The suite used local provider fixtures for bank connections, mail and sign-in providers.

| Check | Expected | Observed |
| --- | --- | --- |
| Locked install, Prisma generation and TypeScript build | Project compiles | Passed with Prisma 7.8.0. |
| ESLint | No errors | Exit 0, with 66 existing warnings. |
| End-to-end gate | All assertions pass on the dedicated local database | **469 passed.** The first attempt had no network access to FX and stopped before server startup. Repeating with FX access on a fresh database passed. |
| Inspector discovery and resource read | Discover the tools and retrieve the dashboard HTML | Passed. The returned resource included the tool-result notification handler. |
| Inspector calls | Every tool advertised to the fixture account responds successfully with appropriate arguments | **21 distinct tools called.** The optional bank connector was enabled for the fixture. Connector probes used the status action. |
| Expense reconciliation | A EUR 12.50 restaurant expense increases this month's total expense by EUR 12.50 | Passed. Inspector read the baseline, logged the purchase, checked the returned ID and compared a second summary with the first. |
| Invalid input | Reject an expense with an unknown category | Passed in the end-to-end gate. |
| Dashboard views | Show the supplied amounts in summary, budgets, accounts and the expanded trend table | All four passed in headless Edge using the shipped HTML inside an iframe. |
| Unreadable result after a chart | Replace the old financial figures with a visible status | Failed before the repair. Passed after the repair. |
| Human-operated AI host | Model chooses the tools and the embedded dashboard renders during the group presentation | Pending group rehearsal and live demonstration. |

### Inspector coverage

The [captured Inspector summary](inspector-results.txt) contains the observed method and tool names. The verification used the official CLI with the real HTTP server and a test token obtained through the suite's local OAuth flow. The runner compared successful tool names with the result of `tools/list`. A successful call covers the selected action of each tool. The full suite exercises further actions and failure cases.

### Bug and fix

The browser check first rendered a monthly trend and expanded its table. Sending a new tool result with unreadable text cleared the internal payload, but the renderer returned early and left the previous chart visible. The repaired renderer replaces that chart with “Dashboard data unavailable.” The browser check waits for that text and asserts the previous table has disappeared. The four valid views still passed after the change.

### Reproduce the checks

1. From the repository root install Bun and PostgreSQL, then run `bun install --frozen-lockfile`, `bun x prisma generate`, `bun run lint` and `bun run build`.
2. Create a dedicated local PostgreSQL database for testing. Set `E2E_DATABASE_URL` privately to that database and keep it separate from the app's `DATABASE_URL`. With public FX access available, run `bun run e2e` with no endpoint argument. The script provisions the schema, starts a test server, exercises the tools and erases its own fixture account.
3. For a manual Inspector walkthrough, configure a separate local demo instance as in the [project setup](../../README.md#self-hosting), run `bun run dev`, then launch `npx @modelcontextprotocol/inspector@2.13.0 --web`. Connect using Streamable HTTP at `http://localhost:8788/mcp` and sign in. List the tools, call `get_summary` with `{}`, then call `log_expense` with `{"amount":12.5,"currency":"EUR","category":"restaurants","merchant":"Campus Cafe"}`. Repeat the same summary. On the Resources tab, read `ui://myfinancemcp/dashboard`. Use a disposable account when testing erasure.
4. For the browser regression, provide Playwright Core as in [the demo recorder](../../demo/record.mjs). Set `PLAYWRIGHT_CORE` to its importable entry point if installed outside the project. On Windows use a `file:///` module URL for an absolute import. Set `EDGE_PATH` to an installed Edge executable or use Playwright's installed Chromium. Run `node demo/dashboard-check.mjs`. Expect five PASS lines.

### Group evidence to add after rehearsal

Record the date, presenter, host, instance/version, account base currency, period, before total, after total, difference and whether the dashboard table opened. Capture the tool name and the dashboard on screen. Use a demo account and omit sign-in codes, tokens and personal financial data. Add each member's actual role in the [capstone guide](README.md).
