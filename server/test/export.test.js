import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { _resetLegacyClaimCache } from "../src/routes/auth.js";
import { clearCollections, startTestDB, stopTestDB } from "./setup.js";
import Transaction from "../src/models/Transaction.js";
import Valuation from "../src/models/Valuation.js";
import Investment from "../src/models/Investment.js";
import Bond from "../src/models/Bond.js";
import Budget from "../src/models/Budget.js";
import Debt from "../src/models/Debt.js";
import Bill from "../src/models/Bill.js";

const app = createApp();
const entry = { mode: "Needs", type: "Groceries", amount: 1250, month: "2026-08", note: "weekly" };
let agent;

beforeAll(startTestDB);
afterEach(async () => {
  await clearCollections();
  _resetLegacyClaimCache();
  agent = request.agent(app);
});
afterAll(stopTestDB);

async function signUp(email = "export@example.com") {
  const active = agent || request.agent(app);
  await active.post("/api/auth/register").send({ name: "Export User", email, password: "password12345" }).expect(201);
  return active;
}

describe("full backup export", () => {
  it("requires authentication", async () => {
    await request(app).get("/api/export/backup").expect(401);
  });

  it("returns every collection, scoped to the signed-in user, as a downloadable JSON file", async () => {
    const first = await signUp("export-one@example.com");
    const firstSession = await first.get("/api/auth/me").expect(200);
    const firstUserId = firstSession.body.user.id;

    const second = request.agent(app);
    await second.post("/api/auth/register").send({
      name: "Other Export User",
      email: "export-two@example.com",
      password: "anotherpassword123",
    }).expect(201);
    const secondSession = await second.get("/api/auth/me").expect(200);
    const secondUserId = secondSession.body.user.id;

    await Promise.all([
      Transaction.create({ ...entry, user: firstUserId }),
      Valuation.create({ user: firstUserId, month: "2026-08", instrument: "Gold", value: 100 }),
      Investment.create({ user: firstUserId, fund: "Index Fund", invested: 100, currentValue: 110, date: "2026-08-01" }),
      Bond.create({ user: firstUserId, issuer: "Government", faceValue: 1000, currentValue: 1010, date: "2026-08-01" }),
      Budget.create({ user: firstUserId, month: "2026-08", mode: "Needs", type: "Rent", plannedAmount: 500 }),
      Debt.create({ user: firstUserId, name: "Personal loan", originalAmount: 1000, outstandingAmount: 500 }),
      Bill.create({ user: firstUserId, name: "Internet", amount: 900, dueDate: "2026-08-15" }),
      Transaction.create({ ...entry, user: secondUserId, type: "Private to second user" }),
    ]);

    const res = await first.get("/api/export/backup").expect(200);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="ledger-backup-\d{4}-\d{2}-\d{2}\.json"/);

    expect(res.body.version).toBe(1);
    expect(typeof res.body.exportedAt).toBe("string");
    for (const collectionName of ["transactions", "valuations", "investments", "bonds", "budgets", "debts", "bills"]) {
      expect(res.body[collectionName]).toHaveLength(1);
    }

    const secondRes = await second.get("/api/export/backup").expect(200);
    expect(secondRes.body.transactions).toHaveLength(1);
    expect(secondRes.body.transactions[0].type).toBe("Private to second user");
    expect(secondRes.body.valuations).toHaveLength(0);
  });

  it("never triggers Auto-SIP side effects (unlike /api/bootstrap)", async () => {
    // A plain signed-in user with no investments at all should get an empty
    // export, not an error, and no records should be created as a side effect.
    const active = await signUp();
    const res = await active.get("/api/export/backup").expect(200);
    expect(res.body.investments).toEqual([]);
    expect(await Investment.countDocuments()).toBe(0);
  });
});
