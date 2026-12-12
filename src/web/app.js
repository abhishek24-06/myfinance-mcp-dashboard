const byId = id => document.getElementById(id);
const form = byId("transaction");
const fields = form.elements;
const month = byId("month");
const dialog = byId("entry");
const redirect = location.origin + "/";
let config, settings, nextOffset;
let requestId = 0;
let revision = 0;

function showLogin(message = "") {
  sessionStorage.removeItem("access");
  document.dispatchEvent(new Event("finance-signout"));
  revision++;
  document.querySelectorAll("dialog[open]").forEach(box => box.close());
  byId("tabs").hidden = true;
  byId("dashboard").hidden = byId("logout").hidden = true;
  byId("welcome").hidden = false;
  byId("status").textContent = message;
}

async function post(path, data, headers = {}) {
  const encoded = data instanceof URLSearchParams;
  const response = await fetch(path, {
    method: "POST",
    headers: encoded ? headers : { "Content-Type": "application/json", ...headers },
    body: encoded ? data : JSON.stringify(data),
  });
  if (path === "/mcp" && response.status === 401) {
    showLogin("Your session expired. Please sign in again.");
    throw new Error("Please sign in again.");
  }
  if (path === "/revoke" && response.ok) return;
  const result = await response.json();
  if (!response.ok || result.error) {
    throw new Error(result.error_description || result.error?.message || result.error || "Request failed");
  }
  return result;
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

byId("login").onclick = async () => {
  byId("login").disabled = true;
  try {
    let client = localStorage.getItem("client");
    if (!client) {
      const registered = await post("/register", {
        client_name: "MyFinance Dashboard", redirect_uris: [redirect],
        grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none",
      });
      client = registered.client_id;
      localStorage.setItem("client", client);
    }
    const state = crypto.randomUUID();
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    sessionStorage.setItem("login", JSON.stringify({ state, verifier, client }));
    const query = new URLSearchParams({
      client_id: client, redirect_uri: redirect, response_type: "code", state,
      code_challenge: base64url(new Uint8Array(digest)), code_challenge_method: "S256",
      scope: "finance", resource: config.backend + "/mcp",
    });
    location.assign(config.backend + "/authorize?" + query);
  } catch (error) {
    showLogin(error.message);
    byId("login").disabled = false;
  }
};

async function finishLogin(params) {
  history.replaceState(null, "", "/");
  const pending = JSON.parse(sessionStorage.getItem("login"));
  sessionStorage.removeItem("login");
  if (!pending || params.get("state") !== pending.state || !params.has("code") ||
      (params.has("iss") && new URL(params.get("iss")).origin !== config.backend)) {
    throw new Error("Sign-in was interrupted. Please try again.");
  }
  const tokens = await post("/token", new URLSearchParams({
    grant_type: "authorization_code", code: params.get("code"), client_id: pending.client,
    code_verifier: pending.verifier, redirect_uri: redirect, resource: config.backend + "/mcp",
  }));
  sessionStorage.setItem("access", tokens.access_token);
}

byId("logout").onclick = async () => {
  const token = sessionStorage.getItem("access");
  showLogin();
  try {
    await post("/revoke", new URLSearchParams({ token, client_id: localStorage.getItem("client") }));
  } catch {
    byId("status").textContent = "Signed out locally. The server could not confirm token revocation.";
  }
};

async function call(name, args = {}) {
  const reply = await post("/mcp", {
    jsonrpc: "2.0", id: ++requestId, method: "tools/call", params: { name, arguments: args },
  }, {
    Authorization: "Bearer " + sessionStorage.getItem("access"),
    Accept: "application/json, text/event-stream",
  });
  const text = reply.result.content[0].text;
  if (reply.result.isError) throw new Error(text);
  return JSON.parse(text);
}

function today() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: settings.timezone });
}

function money(value, currency = settings.base_currency) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(value);
}

function label(key) {
  return key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

const editor = byId("editor");
const editForm = byId("edit-form");
const tabs = [...document.querySelectorAll("[data-page]")];
const palette = ["#127765", "#e49a49", "#7185d3", "#bc6893", "#76ae51", "#5a9cb5"];
let page = "overview";
let editing;
let filters = {};
let budgets = [];
let accounts = [];
let bills = [];

function button(text, action, style = "plain") {
  const control = element("button", text);
  control.type = "button";
  control.className = style;
  control.onclick = action;
  return control;
}

function line(...children) {
  const row = document.createElement("div");
  row.className = "line";
  row.append(...children);
  return row;
}

function options(keys) {
  return keys.map(key => new Option(label(key), key));
}

function formatDay(day) {
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

function renderSummary(data) {
  byId("net").textContent = money(data.net, data.base_currency);
  byId("income").textContent = money(data.total_income, data.base_currency);
  byId("expense").textContent = money(data.total_expense, data.base_currency);
  const groups = byId("groups");
  groups.replaceChildren();
  if (!data.groups.length) groups.append(element("p", "No expenses this month."));
  const ring = byId("ring");
  ring.hidden = !data.total_expense || data.groups.some(group => group.total < 0);
  const ctx = ring.getContext("2d");
  ctx.clearRect(0, 0, ring.width, ring.height);
  ctx.lineWidth = 38;
  let angle = -Math.PI / 2;
  data.groups.forEach((group, index) => {
    const color = palette[index % palette.length];
    const arc = 2 * Math.PI * group.share_pct / 100;
    if (arc > 0) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(180, 180, 150, angle, angle + arc);
      ctx.stroke();
      angle += arc;
    }
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.backgroundColor = color;
    const name = element("span", label(group.key));
    name.prepend(dot);
    const row = button("", () => {
      byId("filters").reset();
      byId("category").value = group.key;
      filters = { category: group.key };
      navigate("transactions");
    }, "group");
    row.append(name, element("strong", money(group.total, data.base_currency)));
    if (!ring.hidden) row.append(element("span", group.share_pct + "%"));
    groups.append(row);
  });
  ctx.textAlign = "center";
  ctx.fillStyle = "#153f39";
  ctx.font = "bold 62px Segoe UI";
  ctx.fillText(String(data.groups.length), 180, 185);
  ctx.font = "27px Segoe UI";
  ctx.fillText(data.groups.length === 1 ? "category" : "categories", 180, 226);
}

function transactions(offset) {
  const from = month.value + "-01";
  const end = new Date(from + "T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const args = page === "transactions" ? filters : {};
  return call("get_transactions", {
    from, to: end.toISOString().slice(0, 10), offset, limit: page === "overview" ? 5 : 20, ...args,
  });
}

function renderRows(data, append = false) {
  const rows = byId(page === "overview" ? "recent" : "rows");
  if (!append) rows.replaceChildren();
  if (!data.total) rows.append(element("p", "No matching transactions this month."));
  for (const tx of data.transactions) {
    const row = document.createElement("details");
    const title = document.createElement("summary");
    const info = element("strong", tx.merchant || tx.note || label(tx.type));
    info.append(element("small", [formatDay(tx.date), label(tx.category || tx.type)].join(" · ")));
    const amount = element("strong", money(tx.amount, tx.currency));
    amount.className = tx.type;
    const icon = element("span", { income: "↙", expense: "↗", transfer: "⇄" }[tx.type]);
    icon.className = "icon " + tx.type;
    title.append(icon, info, amount);
    row.append(title, element("small", [label(tx.type), tx.account, "ID " + tx.id].join(" · ")));
    if (tx.note) row.append(element("p", tx.note));
    const actions = document.createElement("div");
    if (tx.type !== "transfer") actions.append(button("Edit", () => openTransaction(tx)));
    actions.append(button("Delete", () => {
      if (!confirm("Delete " + (tx.merchant || tx.type) + " for " + money(tx.amount, tx.currency) +
        " on " + formatDay(tx.date) + "? This cannot be undone.")) return;
      runAction(actions, async () => {
        const result = await call("delete_transactions", { ids: [tx.id] });
        await refresh(result.deleted ? "Transaction deleted." : "This transaction was already removed.");
      });
    }, "danger plain"));
    row.append(actions);
    rows.append(row);
  }
  nextOffset = data.next_offset;
  byId("more").hidden = !data.has_more;
}

async function runAction(container, action) {
  const controls = container.querySelectorAll("button");
  controls.forEach(control => control.disabled = true);
  try {
    await action();
  } catch (error) {
    byId("status").textContent = error.message;
  } finally {
    controls.forEach(control => control.disabled = false);
  }
}

let trendRequest = 0;
async function loadTrend() {
  const current = ++trendRequest;
  const chart = byId("chart");
  chart.replaceChildren(element("p", "Loading cash flow…"));
  try {
    const data = await call("get_summary", { trend_months: Number(byId("range").value) });
    if (current !== trendRequest) return;
    const max = Math.max(1, ...data.months.flatMap(m => [Math.abs(m.income), Math.abs(m.expense)]));
    const table = document.createElement("table");
    const heading = table.createTHead().insertRow();
    for (const name of ["Month", "Income", "Expenses"]) heading.append(element("th", name));
    const body = table.createTBody();
    for (const m of [...data.months].reverse()) {
      const row = body.insertRow();
      const date = new Date(m.month + "-01T00:00:00Z");
      row.append(element("th", date.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })));
      for (const key of ["income", "expense"]) {
        const cell = row.insertCell();
        cell.textContent = money(m[key], data.base_currency);
        const bar = document.createElement("progress");
        bar.max = max;
        bar.value = Math.abs(m[key]);
        bar.className = key;
        bar.setAttribute("aria-label", m.month + " " + key);
        cell.append(bar);
      }
    }
    chart.replaceChildren(table);
  } catch (error) {
    if (current === trendRequest) chart.textContent = error.message;
  }
}
byId("range").onchange = loadTrend;

function renderBudgets(data) {
  budgets = data.budgets;
  const section = byId("budgets");
  const caption = "Monthly limits on personal expenses" +
    (data.month ? " · " + data.month + " · " + data.days_left + " days left" : "");
  section.replaceChildren(element("p", caption));
  if (!budgets.length) section.append(element("article", "Set an overall limit or choose a spending category to track."));
  for (const item of budgets) {
    const card = document.createElement("article");
    const bar = document.createElement("progress");
    bar.setAttribute("aria-label", label(item.budget));
    bar.max = 100;
    bar.value = Math.max(0, Math.min(100, item.used_pct));
    if (item.over) bar.className = "expense";
    const remaining = element("strong", money(Math.abs(item.left), data.base_currency) + (item.over ? " over" : " left"));
    if (item.over) remaining.className = "expense";
    card.append(line(element("h2", label(item.budget)), button("Edit limit", () => openBudget(item))),
      line(element("span", money(item.spent, data.base_currency) + " of " + money(item.cap, data.base_currency)), remaining),
      bar, element("small", item.used_pct + "% used"));
    section.append(card);
  }
}

function renderAccounts(data) {
  accounts = data.accounts;
  const section = byId("accounts");
  const hero = document.createElement("article");
  hero.className = "hero";
  hero.append(element("span", "Net worth"), element("strong", money(data.net_worth, data.base_currency)));
  section.replaceChildren(hero);
  if (accounts.length > 1) section.append(button("Transfer between accounts", openTransfer, "secondary"));
  if (!accounts.length) section.append(element("p", "Add an account to track its balance."));
  for (const account of accounts) {
    const card = document.createElement("article");
    const balance = account.balance === null ? "Balance unavailable" : money(account.balance, account.currency);
    card.append(line(element("h2", account.name), element("strong", balance)),
      element("small", [label(account.type), label(account.entity),
        account.anchored_at ? "Balance as of " + account.anchored_at : "Tracked transactions only"].join(" · ")));
    if (account.balance === null) card.append(element("p", "Excluded from net worth because a rate is unavailable."));
    section.append(card);
  }
}

function renderBills(data) {
  bills = data.saved;
  const section = byId("bills");
  const hero = document.createElement("article");
  hero.className = "hero";
  hero.append(element("span", "Estimated monthly cost"), element("strong", money(data.monthly_total, data.base_currency)),
    element("span", money(data.yearly_total, data.base_currency) + " per year, including detected repeats"));
  section.replaceChildren(hero);
  if (data.unpriced.length) section.append(element("p", "Excluded from totals: " + data.unpriced.join(", ")));
  const upcoming = document.createElement("article");
  upcoming.append(element("h2", "Due in the next 30 days"));
  for (const bill of data.upcoming) {
    upcoming.append(line(element("span", formatDay(bill.date) + " · " + bill.name + (bill.saved ? "" : " (estimated)")),
      element("strong", money(bill.amount, bill.currency))));
  }
  if (!data.upcoming.length) upcoming.append(element("p", "No payments due in this period."));
  section.append(upcoming, element("h2", "Saved bills"));
  if (!bills.length) section.append(element("p", "Add a recurring bill to track your next payment."));
  for (const bill of bills) {
    const card = document.createElement("article");
    const remove = button("Remove", () => {
      if (!confirm("Remove " + bill.name + " from recurring bills? Past expenses will stay.")) return;
      runAction(card, async () => {
        await call("set_recurring", { name: bill.name, remove: true });
        await refresh("Bill removed.");
      });
    }, "danger plain");
    card.append(line(element("h2", bill.name), element("strong", money(bill.amount, bill.currency))),
      element("small", label(bill.cadence) + " · Next " + formatDay(bill.next_date) + (bill.auto_log ? " · Automatic" : "")),
      button("Edit", () => openBill(bill)), remove);
    section.append(card);
  }
}

const views = {
  overview: { add: "Add transaction", open: openTransaction },
  transactions: { add: "Add transaction", open: openTransaction },
  budgets: { add: "Set budget", open: openBudget, tool: "get_budget_progress", render: renderBudgets },
  accounts: { add: "Add account", open: openAccount, tool: "get_accounts", render: renderAccounts },
  bills: { add: "Add bill", open: openBill, tool: "get_recurring", render: renderBills },
};

function navigate(destination) {
  page = destination;
  for (const tab of tabs) {
    const active = tab.dataset.page === page;
    byId(tab.dataset.page).hidden = !active;
    if (active) {
      tab.setAttribute("aria-current", "page");
      byId("page-title").textContent = tab.textContent;
      document.title = "MyFinance | " + tab.textContent;
    } else tab.removeAttribute("aria-current");
  }
  month.hidden = Boolean(views[page].tool);
  byId("add").textContent = "＋ " + views[page].add;
  return refresh();
}

async function refresh(message = "") {
  const current = ++revision;
  const view = views[page];
  byId("report").hidden = byId("retry").hidden = true;
  byId("status").textContent = message || "Loading…";
  byId("add").disabled = Boolean(view.tool);
  if (!view.tool && !month.value) {
    byId("status").textContent = "Select a month.";
    return;
  }
  try {
    if (view.tool) {
      const result = await call(view.tool);
      if (current !== revision) return;
      settings.base_currency = result.base_currency || settings.base_currency;
      view.render(result);
    } else {
      const [summary, data] = await Promise.all([
        page === "overview" ? call("get_summary", { period: month.value }) : null, transactions(0),
      ]);
      if (current !== revision) return;
      settings.base_currency = data.base_currency;
      if (summary) {
        renderSummary(summary);
        loadTrend();
      }
      renderRows(data);
    }
    byId("add").disabled = false;
    byId("report").hidden = false;
    byId("status").textContent = message;
  } catch (error) {
    if (current !== revision) return;
    byId("status").textContent = message + " " + error.message;
    byId("retry").hidden = false;
  }
}

tabs.forEach(tab => tab.onclick = () => navigate(tab.dataset.page));
byId("all").onclick = () => {
  filters = {};
  byId("filters").reset();
  navigate("transactions");
};
byId("add").onclick = () => views[page].open();
byId("more").onclick = () => runAction(byId("transactions"), async () => {
  const current = revision;
  const data = await transactions(nextOffset);
  if (current === revision) renderRows(data, true);
});
month.onchange = byId("refresh").onclick = byId("retry").onclick = () => refresh();
byId("filters").onsubmit = event => {
  event.preventDefault();
  filters = {};
  const query = byId("query").value.trim();
  if (query) filters.query = query;
  if (byId("category").value) filters.category = byId("category").value;
  refresh();
};
byId("category").onchange = () => byId("filters").requestSubmit();
byId("clear").onclick = () => {
  byId("filters").reset();
  filters = {};
  refresh();
};

function categories() {
  fields.category.replaceChildren(...options(config[fields.type.value]));
  fields.category.value = "other";
}
fields.type.onchange = categories;

async function openTransaction(tx) {
  editing = tx;
  form.reset();
  byId("title").textContent = tx ? "Edit transaction" : "Add transaction";
  fields.type.value = tx?.type ?? "expense";
  fields.date.value = tx?.date ?? today();
  fields.currency.value = tx?.currency ?? settings.base_currency;
  fields.amount.value = tx?.amount ?? "";
  if (tx?.amount < 0) fields.amount.removeAttribute("min");
  else fields.amount.min = "0.01";
  fields.note.value = tx?.note ?? "";
  fields.merchant.value = tx?.merchant ?? "";
  fields.merchant.required = !tx;
  categories();
  fields.category.value = tx?.category || "other";
  const account = tx?.account || "Manual";
  fields.account.replaceChildren(new Option(account, account));
  byId("error").textContent = "";
  dialog.showModal();
  const current = revision;
  try {
    const data = await call("get_accounts");
    if (current !== revision || !dialog.open || editing !== tx) return;
    const names = new Set(["Manual", ...data.accounts.map(a => a.name), account]);
    fields.account.replaceChildren(...Array.from(names, name => new Option(name, name)));
    fields.account.value = account;
  } catch (error) {
    if (dialog.open) byId("error").textContent = "Could not load other accounts. " + error.message;
  }
}

function bindForm(target, saveId, cancelId, errorId, submit) {
  const box = target.closest("dialog");
  const save = byId(saveId);
  const cancel = byId(cancelId);
  cancel.onclick = () => box.close();
  box.oncancel = event => {
    if (save.disabled) event.preventDefault();
  };
  target.onsubmit = async event => {
    event.preventDefault();
    if (save.disabled) return;
    const data = Object.fromEntries(new FormData(target));
    if ("amount" in data) data.amount = Number(data.amount);
    if (data.currency) data.currency = data.currency.toUpperCase();
    save.disabled = cancel.disabled = true;
    byId(errorId).textContent = "";
    try {
      const message = await submit(data);
      box.returnValue = message;
      box.close();
      await refresh(message);
    } catch (error) {
      byId(errorId).textContent = error.message + " Check your records before retrying.";
    } finally {
      save.disabled = cancel.disabled = false;
    }
  };
}

bindForm(form, "save", "cancel", "error", async data => {
  data.merchant = data.merchant.trim();
  if (data.amount === 0 || (data.type === "income" && data.amount < 0)) throw new Error("Enter a valid amount.");
  let saved;
  if (editing) {
    // Sending unchanged amount or currency would trigger a fresh exchange-rate lookup.
    const changes = Object.fromEntries(Object.entries(data).filter(([key, value]) => value !== (editing[key] ?? "")));
    if (changes.type) changes.category = data.category;
    if (!Object.keys(changes).length) return "No changes.";
    saved = await call("update_transaction", { id: editing.id, ...changes });
  } else {
    const { type, ...args } = data;
    saved = await call("log_" + type, args);
  }
  month.value = data.date.slice(0, 7);
  byId("filters").reset();
  filters = {};
  return "Saved " + data.type + " · Transaction ID " + saved.id;
});

let submitEditor;
bindForm(editForm, "submit", "dismiss", "warning", data => submitEditor(data));

function showEditor(template, title, submit) {
  byId("editor-title").textContent = title;
  byId("inputs").replaceChildren(byId(template + "-form").content.cloneNode(true));
  byId("warning").textContent = "";
  byId("submit").textContent = "Save";
  submitEditor = submit;
  editor.showModal();
  return editForm.elements;
}

function openBudget(item) {
  const inputs = showEditor("budget", item ? "Edit budget" : "Set budget", async data => {
    if (item) data.category = item.budget === "overall" ? "" : item.budget;
    if (!data.category) delete data.category;
    const result = await call("set_budget", data);
    return label(result.budget) + " budget saved.";
  });
  byId("inputs").querySelector(".unit").textContent = settings.base_currency;
  inputs.category.append(...options(config.expense));
  inputs.category.value = item && item.budget !== "overall" ? item.budget : "";
  if (item) {
    inputs.category.disabled = true;
    inputs.amount.value = item.cap;
    byId("submit").textContent = "Update limit";
    return;
  }
  inputs.category.onchange = () => {
    const previous = budgets.find(b => b.budget === (inputs.category.value || "overall"));
    inputs.amount.value = previous?.cap ?? "";
    byId("submit").textContent = previous ? "Update limit" : "Set limit";
  };
  inputs.category.onchange();
}

function openAccount() {
  const inputs = showEditor("account", "Add account", async data => {
    await call("manage_account", { action: "create", ...data, name: data.name.trim() });
    return "Account created.";
  });
  inputs.currency.value = settings.base_currency;
}

function openTransfer() {
  const inputs = showEditor("transfer", "Transfer between accounts", async data => {
    if (data.from_account === data.to_account) throw new Error("Choose two different accounts.");
    const source = accounts.find(a => a.name === data.from_account);
    await call("log_transfer", { ...data, currency: source.currency });
    return "Transfer recorded.";
  });
  for (const select of [inputs.from_account, inputs.to_account]) {
    select.append(...accounts.map(a => new Option(a.name + " (" + a.currency + ")", a.name)));
  }
  inputs.to_account.selectedIndex = 1;
  inputs.date.value = today();
}

function openBill(item) {
  const inputs = showEditor("bill", item ? "Edit bill" : "Add bill", async data => {
    data.name = data.name.trim();
    if (!item && bills.some(b => b.name.toLowerCase() === data.name.toLowerCase())) {
      throw new Error("This bill already exists. Edit it from the list.");
    }
    if (item && item.next_date === data.next_date) delete data.next_date;
    await call("set_recurring", data);
    return "Recurring bill saved.";
  });
  inputs.category.append(...options(config.expense));
  inputs.category.value = item?.category ?? "subscriptions";
  inputs.currency.value = item?.currency ?? settings.base_currency;
  inputs.next_date.min = today();
  inputs.next_date.value = item?.next_date ?? today();
  if (item) {
    inputs.namedItem("name").value = item.name;
    inputs.namedItem("name").readOnly = true;
    inputs.amount.value = item.amount;
    inputs.cadence.value = item.cadence;
    byId("bill-help").textContent = item.auto_log ? "Automatic expense logging is enabled." : "Reminder only.";
  }
}

async function start() {
  config = await (await fetch("/config")).json();
  if (location.search) await finishLogin(new URLSearchParams(location.search));
  if (!sessionStorage.getItem("access")) return showLogin();
  settings = await call("get_settings");
  month.value = today().slice(0, 7);
  byId("category").append(...options([...new Set([...config.expense, ...config.income])].sort()));
  byId("tabs").hidden = byId("dashboard").hidden = byId("logout").hidden = false;
  await navigate("overview");
}
window.onpageshow = event => {
  if (event.persisted) location.reload();
};
start().catch(error => showLogin(error.message));

