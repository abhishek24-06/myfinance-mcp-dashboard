// Local finance chat. Reads use the signed-in MCP session. Writes go through
// the same editable dialogs and explicit Save buttons as the dashboard.
(() => {
  const panel = byId("chat");
  const launcher = byId("ask");
  const log = byId("conversation");
  const composer = byId("composer");
  const input = byId("question");
  const send = byId("send");
  let lastReport;
  let generation = 0;

  function bubble(text, mine = false) {
    const node = element("div", text);
    node.className = mine ? "bubble mine" : "bubble";
    log.append(node);
    log.scrollTop = log.scrollHeight;
    return node;
  }

  function reset() {
    generation++;
    lastReport = undefined;
    input.value = "";
    send.disabled = false;
    log.replaceChildren();
    bubble("What would you like to check? I can look up your finances or prepare an entry for you to review.\n\nTry “Spent 150 at Campus Cafe for lunch” or “Compare this month with last month”.");
  }

  function toggle(open) {
    panel.hidden = !open;
    launcher.hidden = open;
    launcher.setAttribute("aria-expanded", String(open));
    if (open) {
      input.focus();
      log.scrollTop = log.scrollHeight;
    } else launcher.focus();
  }

  launcher.onclick = () => toggle(true);
  byId("close-chat").onclick = () => toggle(false);
  byId("clear-chat").onclick = reset;
  document.addEventListener("finance-signout", () => {
    reset();
    toggle(false);
  });
  panel.onkeydown = event => {
    if (event.key === "Escape") toggle(false);
  };
  input.onkeydown = event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      composer.requestSubmit();
    }
  };
  byId("suggestions").onclick = event => {
    if (event.target.tagName !== "BUTTON" || send.disabled) return;
    input.value = event.target.textContent;
    composer.requestSubmit();
  };

  function dateBack(months, days = 0) {
    const date = new Date(today() + "T00:00:00Z");
    if (months) date.setUTCMonth(date.getUTCMonth() - months, 1);
    date.setUTCDate(date.getUTCDate() - days);
    return date.toISOString().slice(0, 10);
  }

  function periodFor(text) {
    if (/\byesterday\b/i.test(text)) return { from: dateBack(0, 1), to: dateBack(0, 1) };
    if (/\btoday\b/i.test(text)) return { from: today(), to: today() };
    const days = text.match(/\b(?:past|last) (\d{1,3}) days?\b/i);
    if (days && Number(days[1])) return { from: dateBack(0, Number(days[1]) - 1), to: today() };
    const explicit = text.match(/\b\d{4}-(?:0[1-9]|1[0-2])\b/);
    if (explicit) return { period: explicit[0] };
    const previous = /\b(last|previous) month\b/i.test(text) && !/\b(this month|compare|comparison)\b/i.test(text);
    return { period: dateBack(previous ? 1 : 0).slice(0, 7) };
  }

  function categoryFor(text, type) {
    const normalized = " " + text.toLowerCase().replace(/[^a-z]+/g, " ") + " ";
    const direct = config[type].find(key => normalized.includes(" " + key.replaceAll("_", " ") + " "));
    if (direct || type === "income") return direct;
    if (/\b(lunch|breakfast|dinner|restaurant|cafe|dining)\b/i.test(text)) return "restaurants";
    if (/\b(grocery|supermarket)\b/i.test(text)) return "groceries";
    if (/\b(bus|train|taxi|uber|metro)\b/i.test(text)) return "transport";
    if (/\b(petrol|diesel)\b/i.test(text)) return "fuel";
    if (/\brent\b/i.test(text)) return "housing";
  }

  function parseEntry(text) {
    const amountMatch = text.match(/(?:₹|\$|€|£|\b(?:inr|rs\.?|usd|eur|gbp)\s*)?\s*(\d[\d,]*(?:\.\d+)?)/i);
    const amount = amountMatch ? Number(amountMatch[1].replaceAll(",", "")) : undefined;
    const code = text.match(/₹|\$|€|£|\b(?:INR|USD|EUR|GBP|rupees?|rs|dollars?|euros?)\b/i)?.[0].toLowerCase();
    let currency = settings.base_currency;
    if (code) {
      if (/^(₹|inr|rs|rupee)/.test(code)) currency = "INR";
      else if (/^(\$|usd|dollar)/.test(code)) currency = "USD";
      else if (/^(€|eur)/.test(code)) currency = "EUR";
      else currency = "GBP";
    }
    const type = /\b(salary|income|earned|received|freelance)\b/i.test(text) ? "income" : "expense";
    const merchant = text.match(/\b(?:at|from|to)\s+(.+?)(?=\s+(?:on|today|yesterday|under|for|as|in|with|using)\b|[.!?\n]|$)/i)?.[1].trim();
    const date = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ||
      (/\byesterday\b/i.test(text) ? dateBack(0, 1) : today());
    return { type, merchant, amount, currency, date, category: categoryFor(text, type) };
  }

  function offerForm(reply, title, box, open) {
    const review = button(title, () => {
      review.disabled = true;
      box.returnValue = "";
      open();
      box.addEventListener("close", () => {
        if (!reply.isConnected) return;
        if (box.returnValue) {
          review.remove();
          bubble(box.returnValue);
        } else {
          review.disabled = false;
          bubble("Cancelled. No changes saved.");
        }
        if (!panel.hidden) input.focus();
      }, { once: true });
    }, "secondary");
    reply.append(review);
  }

  function draft(reply, text) {
    const entry = parseEntry(text);
    const { amount, currency, category, merchant, type, date } = entry;
    if (/\bbudget\b/i.test(text)) {
      if (currency !== settings.base_currency) {
        reply.textContent = "Your budget uses " + settings.base_currency + ". Enter the spending limit in that currency.";
        return;
      }
      const limit = category || (/\boverall\b/i.test(text) ? "overall" : "");
      reply.textContent = "Monthly budget · " + (limit ? label(limit) : "Choose a category") +
        (amount ? "\n" + money(amount) : "") + "\nSaving replaces the selected monthly limit.";
      offerForm(reply, "Review budget", editor, () => {
        openBudget();
        const controls = editForm.elements;
        controls.category.value = category || "";
        controls.category.onchange();
        if (amount) controls.amount.value = amount;
      });
      return;
    }
    reply.textContent = [label(type) + " draft", amount ? money(amount, currency) : "Enter amount",
      merchant, label(category || "other"), date].filter(Boolean).join(" · ");
    offerForm(reply, "Review " + type, dialog, () => {
      openTransaction();
      fields.type.value = type;
      categories();
      fields.category.value = category || "other";
      fields.date.value = date;
      fields.amount.value = amount || "";
      fields.currency.value = currency;
      fields.merchant.value = merchant || "";
    });
  }

  async function answer(text, reply) {
    const addRow = (key, value) => reply.append(line(element("span", key), element("strong", value)));
    async function read(tool, args = {}) {
      const data = await call(tool, args);
      if (!reply.isConnected) return;
      reply.replaceChildren();
      reply.append(element("small", tool));
      return data;
    }
    const title = value => reply.prepend(element("strong", value));
    const note = value => reply.append(element("small", value));
    const followup = /^(and |what about |how about )?(last month|this month|today|yesterday|last \d+ days)[?.! ]*$/i.test(text);
    const category = categoryFor(text, "expense");
    const asking = /^(how|what|where|did|have|show|list|find|when|compare|can i|do i)\b/i.test(text);
    if (/\b(delete|remove|edit|update transaction|transfer|cancel)\b/i.test(text)) {
      reply.textContent = "Use Transactions to edit or delete an entry, Accounts for transfers, or Recurring bills to remove a bill.";
      return;
    }
    if (!asking && /\b(add|record|log|spent|paid|received|earned|set|create)\b/i.test(text) &&
        !/\b(show|list|summary|report)\b/i.test(text)) {
      if (/\b(?:recurring|every month|subscription|reminder|bill)\b/i.test(text) && !/\bbudget\b/i.test(text)) {
        reply.textContent = "Review the schedule and amount before saving this reminder.";
        offerForm(reply, "Add recurring bill", editor, () => {
          openBill();
          const entry = parseEntry(text);
          editForm.elements.amount.value = entry.amount || "";
          editForm.elements.currency.value = entry.currency;
        });
      } else if (/\b(?:create|add) (?:a |an )?(?:bank |cash |card )?account\b/i.test(text)) {
        reply.textContent = "Choose the account name, type and currency.";
        offerForm(reply, "Add account", editor, openAccount);
      } else draft(reply, text);
      return;
    }
    if (/\bbudgets?\b/i.test(text)) {
      const data = await read("get_budget_progress");
      if (!data) return;
      title("Personal budgets · This month");
      const matches = data.budgets.filter(b => !category || b.budget === category);
      for (const b of matches) {
        addRow(label(b.budget), money(b.spent) + " of " + money(b.cap));
        note(money(Math.abs(b.left)) + (b.over ? " over budget" : " left"));
      }
      if (!matches.length) note("No matching budget yet. Try “Set a restaurants budget of 5000”.");
      return;
    }
    if (/\b(bills?|subscriptions?|recurring|upcoming)\b/i.test(text)) {
      const data = await read("get_recurring");
      if (!data) return;
      title("Upcoming payments · Next 30 days");
      for (const bill of data.upcoming) {
        addRow(bill.name, money(bill.amount, bill.currency));
        note(formatDay(bill.date) + (bill.saved ? "" : " · estimated"));
      }
      if (!data.upcoming.length) note("No payments due in the next 30 days.");
      addRow("Estimated monthly cost", money(data.monthly_total, data.base_currency));
      if (data.unpriced.length) note("Excluded from total: " + data.unpriced.join(", "));
      return;
    }
    if (/\b(accounts?|balances?|net worth)\b/i.test(text)) {
      const data = await read("get_accounts");
      if (!data) return;
      title("Account balances");
      for (const a of data.accounts) addRow(a.name, a.balance === null ? "Unavailable" : money(a.balance, a.currency));
      addRow("Net worth", money(data.net_worth, data.base_currency));
      if (data.hint) note(data.hint);
      return;
    }
    const trend = text.match(/\b(?:last|past|for)\s+(\d+)\s+months?\b/i);
    if (trend || /\b(trends?|cash flow)\b/i.test(text)) {
      const n = Number(trend?.[1] || 3);
      if (n < 2 || n > 24) {
        reply.textContent = "Choose between 2 and 24 months.";
        return;
      }
      const data = await read("get_summary", { trend_months: n });
      if (!data) return;
      title("Monthly cash flow");
      for (const m of data.months) {
        addRow(m.month, money(m.expense, data.base_currency) + " spent");
        note("Income " + money(m.income, data.base_currency));
      }
      return;
    }
    if (/\b(transactions?|purchases?|latest|recent|find|search)\b/i.test(text) ||
        (followup && lastReport?.name === "get_transactions")) {
      const limit = Math.min(20, Number(text.match(/\b(?:last|latest|recent) (\d+)/i)?.[1]) || 5);
      const merchant = text.match(/\b(?:at|from|for|find|search)\s+(.+?)(?=\s+(?:transactions?|purchases?|today|yesterday|this month|last month|in|from)\b|[?.!]|$)/i)?.[1];
      const args = followup ? { ...lastReport.args } : { limit };
      if (merchant && !/^(my|the|transactions?|today|yesterday|this month|last month)$/i.test(merchant)) args.merchant = merchant;
      if (category) args.category = category;
      if (followup || /\b(today|yesterday|this month|last month|last \d+ days)\b/i.test(text)) {
        const range = periodFor(text);
        if (range.period) {
          args.from = range.period + "-01";
          const end = new Date(args.from + "T00:00:00Z");
          end.setUTCMonth(end.getUTCMonth() + 1, 0);
          args.to = end.toISOString().slice(0, 10);
        } else Object.assign(args, range);
      }
      const data = await read("get_transactions", args);
      if (!data) return;
      lastReport = { name: "get_transactions", args };
      title(data.total ? "Showing " + data.count + " of " + data.total + " transactions" : "No matching transactions");
      for (const tx of data.transactions) {
        addRow(tx.merchant || label(tx.type), money(tx.amount, tx.currency));
        note(formatDay(tx.date) + " · " + label(tx.category || tx.type) + " · " + tx.account);
        const detail = document.createElement("details");
        detail.append(element("summary", "Transaction ID"), element("small", tx.id));
        reply.append(detail);
      }
      return;
    }
    if (followup || category || /\b(summary|spent|spend|spending|expenses?|income|earn|earned|net|savings?|report|compare|comparison|categories|financial|paid)\b/i.test(text)) {
      const args = periodFor(text);
      const focus = category || (followup ? lastReport?.args.category : null);
      if (focus) args.category = focus;
      if (/\b(compare|comparison|vs)\b/i.test(text)) args.compare = "previous";
      const currency = text.match(/\bin (INR|EUR|USD|GBP)\b/i)?.[1];
      if (currency) args.currency = currency.toUpperCase();
      const data = await read("get_summary", args);
      if (!data) return;
      lastReport = { name: "get_summary", args };
      const fmt = value => money(value, data.report_currency || data.base_currency);
      title((focus ? label(focus) : "Financial summary") + " · " + data.period);
      addRow("Expenses", fmt(data.total_expense));
      if (!focus) {
        addRow("Income", fmt(data.total_income));
        addRow("Net income", fmt(data.net));
        for (const g of data.groups) addRow(label(g.key), fmt(g.total));
      }
      if (data.previous) {
        note("Previous period: " + data.previous.from + " to " + data.previous.to);
        addRow("Previous expenses", fmt(data.previous.total_expense));
      }
      return;
    }
    reply.textContent = "I can check spending, budgets, transactions, accounts and upcoming bills. Try “Show groceries last month”, “Last 3 months” or “Record 500 as income from tutoring”.";
  }

  composer.onsubmit = async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (send.disabled || !text) return;
    const active = generation;
    input.value = "";
    send.disabled = true;
    bubble(text, true);
    const reply = bubble("Checking…");
    try {
      await answer(text.replace(/^use myfinance_local (?:to )?/i, ""), reply);
    } catch (error) {
      reply.textContent = "I couldn't complete that request. " + error.message;
    } finally {
      if (generation === active) {
        send.disabled = false;
        log.scrollTop = log.scrollHeight;
        if (!panel.hidden && !document.querySelector("dialog[open]")) input.focus();
      }
    }
  };
  reset();
})();
