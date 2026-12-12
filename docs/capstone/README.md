# MyFinance MCP capstone

A student buys lunch between lectures and later wants to know how much they spent this month. The receipt is easy to lose, and re-entering purchases in a spreadsheet takes time. MyFinance lets the student describe a purchase in chat, saves it in PostgreSQL and retrieves a monthly breakdown on demand.

**Demonstration objectives.** Record one purchase with a transaction ID, retrieve it in a separate call, and prove that the monthly total changes by exactly the purchase amount. Display the breakdown in chat. Explain which component sees the receipt, stores the record and computes the total.

Use the [six-slide presentation](MyFinance.pptx) with the [test record](TESTING.md). The original MIT-licensed application is credited to Rteam in the [project README](../../README.md) and [license](../../LICENSE). This capstone preparation adds a dashboard error-state repair, a browser regression check, verified test evidence and presentation materials. Each member should identify their own work and any assistance they used.

## Architecture

```mermaid
sequenceDiagram
    actor U as Student
    participant H as AI host and model
    participant C as MCP client inside host
    participant S as MyFinance MCP server
    participant D as PostgreSQL
    participant F as External FX provider
    participant V as Dashboard inside host
    U->>H: Log lunch at Campus Cafe
    C->>S: After OAuth, initialize and tools/list
    H->>C: Select log_expense and supply fields
    C->>S: tools/call over Streamable HTTP, POST /mcp
    opt Currency conversion needs an uncached rate
        S->>F: Request historical exchange rate
        F-->>S: Rate for conversion
    end
    S->>D: Write user-scoped transaction and frozen rate
    S-->>C: Transaction ID and amount in base currency
    C-->>H: Tool result
    U->>H: Show my spending this month
    H->>C: Select get_summary
    C->>S: tools/call get_summary
    S->>D: Aggregate this user's records for the period
    D-->>S: Totals and groups
    S-->>C: Summary result
    C->>S: resources/read ui://myfinancemcp/dashboard
    S-->>C: HTML resource linked by tool metadata
    H->>V: Load resource and deliver tool result
    V-->>U: Render totals and category breakdown
```

The host handles the conversation and user confirmations. Its MCP client handles discovery, authenticated requests and responses. The server validates arguments, scopes operations to the signed-in user and queries PostgreSQL through Prisma. The dashboard receives the result from the host. A receipt photo is interpreted on the host side. The same-currency demonstration works without a bank connection.

## Team plan

Use the roles below to assign rehearsal work. Combine roles for a smaller team. Enter real names and the work each person actually performed before submission.

| Work area | Owner | Evidence the owner should show |
| --- | --- | --- |
| Problem and workflow | To assign | Explain the use case, baseline and success criterion. Identify the team's contribution relative to Rteam's project. |
| MCP and persistence | To assign | Trace the authenticated HTTP request from discovery through the expense write and SQL summary. |
| UI and host integration | To assign | Open the linked resource, show the real host rendering and explain the stale-display repair. |
| Validation and security | To assign | Present the test record, invalid-input result and data-access boundary. |

Milestones in order: agree on the problem and responsibilities, trace the implementation, verify the server in isolation, exercise the UI, rehearse in the presentation host, then deliver the group demonstration and individual viva. The [tool catalog](../../README.md#mcp-tools) covers the wider project. The demonstration focuses on `get_settings`, `log_expense`, `get_transactions` and `get_summary`.

## Live demo script

| Time | Action | What the assessor should see |
| --- | --- | --- |
| Before class | Connect your chosen MCP Apps-capable host to your presentation instance using its MCP endpoint. Sign in with a dedicated demonstration account, verify writes are available, confirm EUR base currency and check the inline dashboard. | Working OAuth session and tools in the host. A remote host needs a reachable endpoint. Use the build containing your repair if demonstrating it. |
| 0:00 | Introduce the real problem, team responsibilities and upstream credit. | Each presenter can identify their own contribution. |
| 0:45 | Ask “What did I spend this month? Show the category breakdown.” Expand the tool call and record the period, currency and baseline. | `get_summary` and the original monthly expense total. An empty demo account starts at zero. |
| 1:30 | Ask “I spent EUR 12.50 today at Campus Cafe. Log it once under restaurants.” Approve the write if prompted. | `log_expense`, amount 12.50, category `restaurants` and a returned transaction ID. |
| 2:15 | In a fresh conversation using the same account, ask for the Campus Cafe transaction, then repeat the first summary question. | Persisted transaction, matching period, and monthly spending exactly EUR 12.50 above baseline. Rehearsal data is fine if the baseline is taken first. |
| 3:15 | Ask “Show my monthly spending trend for the last three months.” Expand “View as table” in the dashboard. | `get_summary` with `trend_months: 3`, an inline chart and an interactive table. |
| 4:00 | Show the diagram and test record, then have each member explain one decision and its evidence. | Connection between the live behavior, implementation, security and validation. |

If a write times out, query `get_transactions` for Campus Cafe before retrying. If the numbers differ, compare the account, month, currency and number of matching purchases. If the host only shows text, check host support and the tool's resource metadata. The bundled video is a rehearsal aid. Record an actual host run for the group's evidence.

## Individual viva practice

| Question | What to explain or show |
| --- | --- |
| Where is the MCP client? | Inside the host. The model chooses a tool, the client sends the protocol request, and the server handles it. Trace one request in [the HTTP handler](../../src/index.ts). |
| Why can a fresh chat see the purchase? | The record belongs to the authenticated account in PostgreSQL. Conversation history is unnecessary for retrieval. Show the [schema](../../prisma/schema.prisma). |
| How would two currencies affect the total? | Show [FX conversion](../../src/fx.ts). Explain the recorded original amount, frozen rate and base amount. The server aggregates the base amounts. |
| How does an MCP tool display HTML? | Show [the resource URI and metadata](../../src/ui.ts) and [resource registration](../../src/mcp.ts). Explain the host's resource read and tool-result notification. |
| What stops a bad write? | OAuth protects the endpoint. The authenticated user determines the data scope. Tool schemas validate fields. Show the invalid-category check in the [test suite](../../scripts/gate-a-e2e.ts). |
| What did testing uncover? | Describe a valid chart followed by an unreadable result. Show the old-table assertion in the [browser check](../../demo/dashboard-check.mjs) and the status message in the [dashboard](../../src/ui/dashboard.html). |
| What did you personally contribute? | Identify one artifact, decision or test you personally produced or verified. Explain the evidence, a limitation and how you would test the next change. |

## Rubric evidence

Criteria 1 and 9 use the problem, objectives, role assignments and attribution above. Criteria 2 through 7 use the architecture, working server, tools, host dashboard, OAuth and validation evidence. Criterion 8 uses the test record and before/after regression. Criterion 10 requires the group to present the slides and demonstrate the running workflow. Criterion 11 requires each member to answer independently.
