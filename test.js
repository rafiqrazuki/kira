// Checks Kira's sums by hand-checkable examples. Run: node test.js
const assert = require("assert");
const K = require("./kira-core.js");
const eq = assert.deepStrictEqual;
const day = "2026-04-10";

const doc = K.emptyDoc();
const a = K.addAccount(doc, "My KWSP", "EPF", "KWSP");
const b = K.addAccount(doc, "Myvi", "Car loan", "Bank");
K.addBalance(doc, a, 10000, "2026-01-01");
K.addBalance(doc, a, 12000, "2026-02-01");                 // newer wins for "latest"
K.addBalance(doc, b, 5000, "2026-01-01");
let s = K.state(doc, null, day);
eq(s.net_worth, 7000);                                     // asset minus liability
eq(s.allocation, { EPF: 12000 });                          // loan left out of the allocation
eq(s.history[0], { date: "2026-01-01", net_worth: 5000 });
eq(s.retire.auto, 12000);                                  // EPF counts as invested

// budget: month totals, category vs limit, average spend
K.addTxn(doc, "in", "Salary", 5000, "2026-03-01");
K.addTxn(doc, "out", "Makan", 100, "2026-03-05");
K.addTxn(doc, "out", "Makan", 50, "2026-03-06");
K.setBudget(doc, "Makan", 120);
const m = K.monthSummary(doc, "2026-03");
eq([m.income, m.spent], [5000, 150]);
eq(m.cats, [{ category: "Makan", spent: 150, budget: 120 }]);
eq(K.avgMonthlySpend(doc, day), 150);

// phone capture: a row comes in once, the shop's last category is reused, a correction teaches the next one
const cap = (id, merchant, amount) => ({ id, merchant, amount, card: "Maybank Visa", as_of: "2026-03-07" });
K.apply(doc, "POST", "/api/inbox", { rows: [cap(1, "MYDIN", "40.50")] });
K.apply(doc, "POST", "/api/inbox", { rows: [cap(1, "MYDIN", "40.50")] });   // same row again: skipped
const first = doc.txns.find(t => t.src === 1);
eq([doc.txns.filter(t => t.src === 1).length, first.category, first.note, first.card], [1, "Others", "MYDIN", "Maybank Visa"]);
K.apply(doc, "POST", "/api/txn/" + first.id, { category: "Groceries" });
K.takeIn(doc, [cap(2, "mydin", 9.5)]);
eq(doc.txns.find(t => t.src === 2).category, "Groceries");
eq(K.monthSummary(doc, "2026-03").cards, [{ card: "Maybank Visa", spent: 50 }]);
assert.throws(() => K.setTxnCat(doc, first.id, "Salary"), /Unknown category/);
assert.throws(() => K.takeIn(doc, [cap(3, "X", "abc")]), /out of range/);
doc.txns = doc.txns.filter(t => !t.src);                         // leave the sums below as they were

// emergency fund: bank accounts count by default, target = months x spending
const c = K.addAccount(doc, "Maybank", "Bank");
K.addBalance(doc, c, 9000, "2026-02-01");
const f = K.state(doc, null, day).fund;
eq([f.fund, f.monthly, f.target], [9000, 150, 900]);

// debt payoff
const d = (balance, rate, monthly) => ({ balance, rate, monthly });
eq(K.payoff([d(1200, 0, 100)], 0, false).months, 12);
eq(K.payoff([d(1200, 0, 100)], 100).months, 6);
eq(K.payoff([d(1000, 12, 1010)]), { months: 1, interest: 10, per: [1] });   // 1% a month on RM1,000
eq(K.payoff([d(1000, 12, 5)]).months, null);                                // payment below interest
eq(K.payoff([d(1000, 0, 100), d(1000, 12, 100)], 1000).per, [2, 1]);        // extra hits the 12% debt first

// retirement: flat numbers so the sums are checkable by hand
const flat = { ...K.PLAN_DEFAULTS, salary: 5000, spend: 1000, salary_growth: 0, return_pct: 0,
  retire_return_pct: 0, inflation: 0 };
const r = K.project(flat, 0);
eq([r.at_retire, r.needed, r.gap], [432000, 312000, -120000]);   // RM1,200 x 12 x 30; RM12,000 x 26
const crash = K.project({ ...flat, crash_age: 50, crash_pct: 50, spend: 2000 }, 0);
eq([crash.at_retire, crash.runs_out], [288000, 72]);
assert.throws(() => K.setPlan(doc, { end_age: 20 }), /Plan-until age/);

// zakat and income tax
eq(K.zakat(60000, 0, 10000, 38748).total, 1500);
eq(K.zakat(60000, 30000, 40000, 38748).on_wealth, 1000);         // income below nisab, savings above
eq([K.taxOn(5000), K.taxOn(35000), K.taxOn(50000), K.taxOn(100000)], [0, 600, 1500, 9400]);
eq(K.incomeTax(60000, 11, 0, 0, 0).tax, 1320);                   // chargeable 47,000
eq(K.incomeTax(60000, 11, 0, 1500, 0).tax, 0);                   // zakat rebate stops at zero
eq(K.incomeTax(40000, 11, 0, 0, 0).tax, 0);                      // RM360 wiped by the RM400 rebate

// commitments: total, ticks per year, cascade on delete
const u = K.addBill(doc, "Utility", "Unifi", 151.75);
const v = K.addBill(doc, "Loan", "CIMB", 1845);
K.setPaid(doc, u, "2026-01", true);
K.setPaid(doc, u, "2026-03", true);
K.setPaid(doc, u, "2026-03", false);
K.setPaid(doc, u, "2025-12", true);                              // another year stays out
const bl = K.bills(doc, 2026);
eq([bl.total, bl.rows.map(x => x.paid.filter(Boolean).length)], [1996.75, [1, 0]]);
// a skipped month (the black cell in the spreadsheet) is left out of that month's sums, tick or no tick
K.setSkip(doc, v, "2026-02", true);
K.setPaid(doc, v, "2026-02", true);
const bm = K.bills(doc, 2026);
eq([bm.months[0], bm.months[1], bm.rows[1].skip[1], bm.total],
  [{ total: 1996.75, paid: 151.75, left: 1845 }, { total: 151.75, paid: 0, left: 151.75 }, true, 1996.75]);
K.setSkip(doc, v, "2026-02", false);
K.setPaid(doc, v, "2026-02", false);
K.setSkip(doc, u, "2026-05", true);
K.deleteBill(doc, u);
eq([doc.paid, doc.skip], [{}, {}]);
const old = K.emptyDoc(); delete old.skip;                         // a document saved before skip existed
K.setSkip(old, K.addBill(old, "Utility", "Coway", 94), "2026-02", true);
eq(K.bills(old, 2026).months[1].total, 0);
assert.throws(() => K.setPaid(doc, v, "2026-13", true), /Month/);

// the page's calls, and files
K.apply(doc, "POST", "/api/account", { name: "ASB", type: "ASB", amount: "2500", as_of: "2026-03-01" });
K.apply(doc, "DELETE", "/api/account/" + b);
eq(K.state(doc, null, day).net_worth, 12000 + 9000 + 2500);
assert.throws(() => K.apply(doc, "POST", "/api/balance", { account_id: 999, amount: 1 }), /no longer exists/);
assert.throws(() => K.fromFile({ v: 2 }), /not a copy/);
eq(K.fromFile(JSON.parse(JSON.stringify(doc))).next, doc.next);

// type to add: amount, category by keyword, paid-with, and a note typed before keeps its category
const t = K.emptyDoc();
eq(K.readLine(t, "Nasi lemak 5 pakai TnG"), { amount: 5, category: "Makan", note: "Nasi lemak", card: "TnG" });
eq(K.readLine(t, "Grab to KLCC 15"), { amount: 15, category: "Transport", note: "Grab to KLCC", card: "" });
eq(K.readLine(t, "7 eleven rm12,50"), { amount: 12.5, category: "Others", note: "7 eleven", card: "" });   // RM wins over 7
eq(K.readLine(t, "petrol ron95 1,200.50").amount, 1200.5);                                       // ron95 is not an amount
eq(K.readLine(t, "kedai runcit").amount, 0);
K.addTxn(t, "out", "Groceries", 12.5, "2026-03-30", "7 Eleven", "tng ewallet");
eq(K.readLine(t, "7 eleven 3 pakai TNG eWallet"), { amount: 3, category: "Groceries", note: "7 eleven", card: "tng ewallet" });

// spending pace: running totals, this month stops at today, beside the whole month before
K.addTxn(t, "out", "Makan", 10, "2026-04-02");
K.addTxn(t, "out", "Makan", 5, "2026-04-10");
K.addTxn(t, "out", "Makan", 99, "2026-04-20");                     // after "today", not counted yet
const pc = K.pace(t, "2026-04", day);
eq([pc.days, pc.day, pc.spent, pc.now.slice(0, 3), pc.last.length, pc.last_by_day], [30, 10, 15, [0, 10, 10], 31, 0]);
eq(K.pace(t, "2026-03", day).spent, 12.5);                         // a finished month runs to its end
eq(K.pace(t, "2026-05", day).now, []);

// due days: overdue, due within a week (next month's first days too), a tick or a skip clears it
const w = K.addBill(t, "Loan", "Car", 500, "", "", "", 5), x = K.addBill(t, "Utility", "TNB", 80, "", "", "", "15");
const yb = K.addBill(t, "Utility", "Air", 20);
eq(K.dueStatus(t, day), { overdue: 1, soon: 1, days: { [w]: -5, [x]: 5 } });
K.setPaid(t, w, "2026-04", true);
K.apply(t, "POST", "/api/bill/" + yb, { due: 31 });
eq(K.dueStatus(t, day), { overdue: 0, soon: 1, days: { [x]: 5, [yb]: 20 } });    // the 31st means 30 April
eq(K.dueStatus(t, "2026-04-29"), { overdue: 1, soon: 2, days: { [x]: -14, [yb]: 1 } });   // Car is due 5 May
K.apply(t, "POST", "/api/bill/" + yb, { amount: 25 });
K.apply(t, "POST", "/api/bill/" + x, { due: 0 });
eq([t.bills[2].amount, t.bills[2].due, "due" in t.bills[1]], [25, 31, false]);
assert.throws(() => K.addBill(t, "x", "y", 1, "", "", "", 32), /out of range/);

// cards: a saved card collects entries by name whatever the capitals, shows with nothing spent, and can go
const kd = K.emptyDoc();
K.apply(kd, "POST", "/api/card", { name: " Maybank Visa ", type: "Credit card", limit: "5000" });
const tng = K.addCard(kd, "TnG", "E-wallet");
assert.throws(() => K.addCard(kd, " "), /name/);
K.addTxn(kd, "out", "Makan", 40, "2026-03-05", "", "MAYBANK VISA");
K.addTxn(kd, "out", "Makan", 10, "2026-03-06", "", "Maybank Visa");
K.addTxn(kd, "out", "Makan", 7, "2026-03-06", "", "Cash");
eq(K.monthSummary(kd, "2026-03").cards, [
  { id: 1, card: "Maybank Visa", type: "Credit card", limit: 5000, spent: 50 },
  { id: tng, card: "TnG", type: "E-wallet", limit: 0, spent: 0 }, { card: "Cash", spent: 7 }]);
eq(K.readLine(kd, "kopi 3 pakai tng").card, "TnG");                 // a saved card gives its spelling
K.apply(kd, "DELETE", "/api/card/" + tng);
eq([kd.cards.length, kd.txns.length], [1, 3]);
const older = JSON.parse(JSON.stringify(kd)); delete older.cards;       // a copy saved before cards existed
eq(K.fromFile(older).cards, []);
eq(K.fromFile(JSON.parse(JSON.stringify(kd))).next, kd.next);

// statement and due day: saving the same name changes the card; the statement takes what came after its last day
K.apply(kd, "POST", "/api/card", { name: "maybank visa", type: "Credit card", limit: 5000, stmt: "5", due: 25 });
eq([kd.cards.length, kd.cards[0].id], [1, 1]);
for (const [d, amt] of [["2026-04-05", 20], ["2026-04-06", 30], ["2026-04-10", 5], ["2026-04-12", 8]]) {
  K.addTxn(kd, "out", "Makan", amt, d, "", "Maybank Visa");
}
eq(K.monthSummary(kd, "2026-04", day).cards[0],                    // today is 10 April: 30 + 5 since the 5th
  { id: 1, card: "maybank visa", type: "Credit card", limit: 5000, spent: 63, stmt: 5, cycle: 35, due: 25, due_in: 15 });
K.addCard(kd, "Maybank Visa", "Credit card", 0, 15, 3);            // statement still open since 15 March, due day gone by
const mv = K.monthSummary(kd, "2026-04", day).cards[0];
eq([mv.limit, mv.cycle, mv.due_in], [0, 55, 23]);                  // next due day is 3 May
assert.throws(() => K.addCard(kd, "X", "Cash", 0, 32), /out of range/);

console.log("test ok: net worth, budget, emergency fund, debts, retirement, zakat, tax, commitments, type to add, pace, due days, cards, files");
