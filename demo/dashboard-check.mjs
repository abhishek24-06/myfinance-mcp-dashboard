// Run with PLAYWRIGHT_CORE as in record.mjs. EDGE_PATH can select installed Edge.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const { chromium } = (await import(process.env.PLAYWRIGHT_CORE ?? "playwright-core")).default;
const browser = await chromium.launch({ executablePath: process.env.EDGE_PATH });
try {
  const page = await browser.newPage();
  const html = await readFile(new URL("../src/ui/dashboard.html", import.meta.url), "utf8");
  await page.setContent("<iframe></iframe>");
  const frame = page.frames()[1];
  await frame.setContent(html);
  async function deliver(result) {
    await page.evaluate((params) => document.querySelector("iframe").contentWindow.postMessage({
      jsonrpc: "2.0", method: "ui/notifications/tool-result", params
    }, "*"), result);
  }
  for (const [heading, data, value] of [
    ["Summary", { groups: [], total_expense: 12.5, total_income: 0, net: -12.5 }, "€12.50"],
    ["Budgets", { budgets: [{ budget: "overall", cap: 20, spent: 12.5, left: 7.5 }] }, "€7.50"],
    ["Accounts", { accounts: [], net_worth: 45 }, "€45.00"],
    ["Monthly trend", { months: [{ month: "2026-01", expense: 12.5, income: 0 }] }, "€12.50"],
  ]) {
    await deliver({ structuredContent: { base_currency: "EUR", ...data } });
    await frame.getByRole("heading", { name: heading }).waitFor();
    if (heading === "Monthly trend") await frame.getByText("View as table").click();
    assert.ok((await frame.locator("#root").innerText()).includes(value), heading);
    console.log("PASS", heading);
  }
  await deliver({ content: [{ type: "text", text: "unreadable result" }] });
  await frame.getByText("Dashboard data unavailable.").waitFor({ timeout: 3000 });
  assert.equal(await frame.getByRole("table").count(), 0);
  console.log("PASS unreadable result clears the previous financial figures");
} finally {
  await browser.close();
}
