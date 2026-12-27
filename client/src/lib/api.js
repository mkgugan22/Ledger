// Netlify serves the UI and proxies /api to Render. A relative URL keeps
// the browser request same-site, so session cookies are first-party.
// Other hosts retain their configured API URL for local and Render-client use.
const isNetlifyHost = typeof window !== "undefined" && window.location.hostname.endsWith(".netlify.app");
const API_URL = isNetlifyHost ? "/api" : import.meta.env.VITE_API_URL || "http://localhost:5000/api";

// `timeoutMs` is an optional, opt-in addition to the normal fetch options.
// When omitted (every existing call site keeps working exactly as before —
// no AbortController is created and the request waits as long as it always
// did). When provided, the request is aborted after `timeoutMs` and a clear,
// user-facing error is thrown instead of leaving the caller's "loading"
// state spinning forever with nothing to show.
async function request(path, options = {}) {
  const { timeoutMs, ...fetchOptions } = options;

  let controller;
  let timeoutId;

  if (timeoutMs) {
    controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  }

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      ...fetchOptions,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("Ledger AI is taking longer than usual to respond. Please try again in a moment.", { cause: err });
    }
    throw new Error("Can't reach the server. It may be down or misconfigured — please try again in a moment.", { cause: err });
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event("ledger:session-expired"));
    const body = await res.json().catch(() => ({}));
    const error = new Error(body.error || `Request failed (${res.status})`);
    error.code = body.code;
    error.status = res.status;
    error.details = body;
    throw error;
  }
  return res.json();
}

function withId(doc) {
  return { ...doc, id: doc._id };
}

function collection(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.items)) return body.items;
  throw new Error("The server returned an invalid list response.");
}

// Shared by every "download this as a file" export helper: fetch with
// credentials, surface server errors the same way `request()` does, then
// save the blob under the given filename without navigating away. Behavior
// is unchanged from the original inline exportTransactionsCSV() — this just
// lets exportFullBackup() reuse the same logic instead of duplicating it.
async function downloadFile(path, filename) {
  const res = await fetch(`${API_URL}${path}`, { credentials: "include" });
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event("ledger:session-expired"));
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const fetchTransactions = async () => collection(await request("/transactions")).map(withId);
export const createTransaction = async (data) => withId(await request("/transactions", { method: "POST", body: JSON.stringify(data) }));
export const editTransaction = async (id, data) => withId(await request(`/transactions/${id}`, { method: "PUT", body: JSON.stringify(data) }));
export const removeTransaction = (id) => request(`/transactions/${id}`, { method: "DELETE" });
export async function uploadTransactionReceipt(transactionId, file) {
  if (!file || file.size > 5 * 1024 * 1024) throw new Error("Choose a JPEG, PNG, or PDF under 5 MB.");
  if (!["image/jpeg", "image/png", "application/pdf"].includes(file.type)) throw new Error("Only JPEG, PNG, and PDF receipts are supported.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return request(`/transactions/${transactionId}/receipts`, { method: "POST", body: JSON.stringify({ filename: file.name, contentType: file.type, data: btoa(binary) }) });
}
export const fetchTransactionReceipts = (transactionId) => request(`/transactions/${transactionId}/receipts`);
export const transactionReceiptUrl = (transactionId, receiptId) => `${API_URL}/transactions/${transactionId}/receipts/${receiptId}`;

export async function parsePayslipDocument(file) {
  if (!file || file.size > 5 * 1024 * 1024) throw new Error("Choose a PDF under 5 MB.");
  if (file.type !== "application/pdf") throw new Error("Only PDF payslips are supported for auto-fill.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  const res = await request("/documents/parse-payslip", {
    method: "POST",
    body: JSON.stringify({ filename: file.name, contentType: file.type, data: btoa(binary) }),
  });
  return res.suggestion;
}

export const generateRecurringTransactions = async (month) => {
  const result = await request("/transactions/generate-recurring", { method: "POST", body: JSON.stringify({ month }) });
  return { ...result, created: result.created.map(withId) };
};

export const exportTransactionsCSV = () =>
  downloadFile("/transactions/export", `ledger-transactions-${new Date().toISOString().slice(0, 10)}.csv`);

// Downloads a single JSON file containing every one of the signed-in
// user's records (transactions, valuations, investments, bonds, budgets,
// debts, and bills) — a full account backup the user can keep for
// themselves. Purely additive and read-only: it does not change anything
// in the app, and existing export/import flows are untouched.
export const exportFullBackup = () =>
  downloadFile("/export/backup", `ledger-backup-${new Date().toISOString().slice(0, 10)}.json`);

export const importTransactionsCSV = (csvText) =>
  request("/transactions/import", { method: "POST", body: JSON.stringify({ csv: csvText }) });

export const fetchValuations = async () => collection(await request("/valuations")).map(withId);
export const upsertValuation = async (data) => withId(await request("/valuations", { method: "POST", body: JSON.stringify(data) }));
export const removeValuation = (id) => request(`/valuations/${id}`, { method: "DELETE" });

export const warmApi = () => request("/health");
export const login = (data) => request("/auth/login", { method: "POST", body: JSON.stringify(data) });
export const register = (data) => request("/auth/register", { method: "POST", body: JSON.stringify(data) });
export const verifyEmail = (token) => request("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) });
export const resendVerification = (email) => request("/auth/resend-verification", { method: "POST", body: JSON.stringify({ email }) });
export const requestPasswordReset = (email) => request("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
export const resetPassword = async (token, password) => {
  const result = await request("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) });
  // The server increments tokenVersion, invalidating every previously issued
  // cookie. Clear the current UI session as soon as the reset is confirmed.
  window.dispatchEvent(new Event("ledger:session-expired"));
  return result;
};
// Fetch all collections needed by the initial app shell in one request.
// withId keeps the item shape expected by existing page components.
export async function fetchBootstrap() {
  const data = await request("/bootstrap");
  return {
    transactions: collection(data.transactions).map(withId),
    valuations: collection(data.valuations).map(withId),
    investments: collection(data.investments).map(withId),
    bonds: collection(data.bonds).map(withId),
    budgets: collection(data.budgets).map(withId),
    debts: collection(data.debts).map(withId),
    bills: collection(data.bills).map(withId),
  };
}
export const fetchSession = () => request("/auth/me");
export const completeProductTour = () => request("/auth/tour/complete", { method: "POST" });
export const logout = () => request("/auth/logout", { method: "POST" });

export const fetchInvestments = async () => collection(await request("/investments")).map(withId);
export const createInvestment = async (data) => withId(await request("/investments", { method: "POST", body: JSON.stringify(data) }));
export const editInvestment = async (id, data) => withId(await request(`/investments/${id}`, { method: "PUT", body: JSON.stringify(data) }));
export const removeInvestment = (id) => request(`/investments/${id}`, { method: "DELETE" });
// Monthly SIP consent: what is waiting for an answer, then confirm (adds the entries) or skip.
export const fetchPendingAutoSip = async () => (await request("/investments/auto-sip/pending")).pending || [];
export const confirmAutoSip = async (month) => (await request("/investments/auto-sip/confirm", { method: "POST", body: JSON.stringify({ month }) })).created.map(withId);
export const skipAutoSip = (month) => request("/investments/auto-sip/skip", { method: "POST", body: JSON.stringify({ month }) });
export const searchMarketFunds = (query) => request(`/market/search?q=${encodeURIComponent(query)}`);
export const fetchMarketFund = (schemeCode) => request(`/market/${encodeURIComponent(schemeCode)}`);
export const fetchBonds = async () => collection(await request("/bonds")).map(withId);
export const createBond = async (data) => withId(await request("/bonds", { method: "POST", body: JSON.stringify(data) }));
export const editBond = async (id, data) => withId(await request(`/bonds/${id}`, { method: "PUT", body: JSON.stringify(data) }));
export const removeBond = (id) => request(`/bonds/${id}`, { method: "DELETE" });
export const fetchBudgets = async (month) => collection(await request(month ? `/budgets?month=${encodeURIComponent(month)}` : "/budgets")).map(withId);
export const upsertBudget = async (data) => withId(await request("/budgets", { method: "POST", body: JSON.stringify(data) }));
export const removeBudget = (id) => request(`/budgets/${id}`, { method: "DELETE" });

export const fetchLedgerAIHistory = () => request("/ai/history");
export const createLedgerAIShare = (messages) =>
  request("/ai/share", { method: "POST", body: JSON.stringify({ messages }) });
export const fetchLedgerAIShares = () => request("/ai/shares");
export const revokeLedgerAIShare = (id) => request(`/ai/shares/${encodeURIComponent(id)}`, { method: "DELETE" });
export const fetchSharedLedgerAIChat = (token) =>
  request(`/ai/share/${encodeURIComponent(token)}`);

export const fetchDebts = async () => collection(await request("/debts")).map(withId);
export const createDebt = async (data) => withId(await request("/debts", { method: "POST", body: JSON.stringify(data) }));
export const editDebt = async (id, data) => withId(await request(`/debts/${id}`, { method: "PUT", body: JSON.stringify(data) }));
export const removeDebt = (id) => request(`/debts/${id}`, { method: "DELETE" });

export const fetchBills = async () => collection(await request("/bills")).map(withId);
export const createBill = async (data) => withId(await request("/bills", { method: "POST", body: JSON.stringify(data) }));
export const editBill = async (id, data) => withId(await request(`/bills/${id}`, { method: "PUT", body: JSON.stringify(data) }));
export const removeBill = (id) => request(`/bills/${id}`, { method: "DELETE" });

// Used only when the page is closing while a deletion is still inside its
// "Undo" window: `keepalive` lets the browser finish the request after the page
// is gone. Failures are ignored — the record simply stays, which is the safe outcome.
export const deleteInBackground = (path) => request(path, { method: "DELETE", keepalive: true }).catch(() => {});

const STREAM_ERROR_MARKER = "\u0000LEDGER_AI_STREAM_ERROR\u0000";

export function chatWithLedgerAI({ message, history }, onChunk) {
  return new Promise((resolve, reject) => {
    (async () => {
      const controller = new AbortController();
      let idleTimeout;

      const resetIdleTimeout = () => {
        clearTimeout(idleTimeout);
        idleTimeout = setTimeout(() => controller.abort(), 30000);
      };

      resetIdleTimeout();

      let res;
      try {
        res = await fetch(`${API_URL}/ai/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ message, history }),
          signal: controller.signal,
        });
      } catch (err) {
        clearTimeout(idleTimeout);
        if (err.name === "AbortError") {
          reject(new Error("Ledger AI is taking longer than usual to respond. Please try again in a moment."));
        } else {
          reject(new Error("Can't reach the server. It may be down or misconfigured — please try again in a moment."));
        }
        return;
      }

      if (!res.ok) {
        clearTimeout(idleTimeout);
        if (res.status === 401) window.dispatchEvent(new Event("ledger:session-expired"));
        const body = await res.json().catch(() => ({}));
        reject(new Error(body.error || `Request failed (${res.status})`));
        return;
      }

      const finish = (text) => {
        const markerIndex = text.indexOf(STREAM_ERROR_MARKER);
        if (markerIndex !== -1) {
          const message = text.slice(markerIndex + STREAM_ERROR_MARKER.length).trim();
          reject(new Error(message || "Ledger AI could not answer right now."));
          return;
        }
        resolve({ answer: text.trim(), generatedAt: new Date().toISOString() });
      };

      if (!res.body) {
        clearTimeout(idleTimeout);
        finish(await res.text());
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let full = "";
      let reportedLength = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          resetIdleTimeout();
          full += decoder.decode(value, { stream: true });

          if (full.indexOf(STREAM_ERROR_MARKER) === -1 && onChunk && full.length > reportedLength) {
            onChunk(full.slice(reportedLength));
            reportedLength = full.length;
          }
        }
      } catch (err) {
        clearTimeout(idleTimeout);
        if (err.name === "AbortError") {
          reject(new Error("Ledger AI is taking longer than usual to respond. Please try again in a moment."));
        } else {
          reject(new Error("Can't reach the server. It may be down or misconfigured — please try again in a moment."));
        }
        return;
      }

      clearTimeout(idleTimeout);
      finish(full);
    })();
  });
}

export const fetchFinancialInsights = (month) => request(`/insights/overview${month ? `?month=${encodeURIComponent(month)}` : ""}`);
export const fetchPersonalizedInsights = (month) => request(`/insights/personalized${month ? `?month=${encodeURIComponent(month)}` : ""}`);
export const fetchMonthlyFinancialReport = (month) => request(`/insights/monthly-report?month=${encodeURIComponent(month)}`);
export const fetchTaxOrganizationSummary = (year) => request(`/insights/tax-summary?year=${encodeURIComponent(year)}`);
export const searchLedger = (query, limit = 8) => request(`/productivity/search?q=${encodeURIComponent(query)}&limit=${limit}`);
export const fetchFinancialNotifications = () => request("/productivity/notifications");
export const enqueueMonthlyReport = (year, month) => request("/jobs/monthly-report", { method: "POST", body: JSON.stringify({ year, month }) });
export const fetchBackgroundJob = (id) => request(`/jobs/${encodeURIComponent(id)}`);
export const fetchApiMetrics = () => request("/ops/metrics");
export const startMfaSetup = () => request("/auth/mfa/setup", { method: "POST", body: JSON.stringify({}) });
export const enableMfa = (code) => request("/auth/mfa/enable", { method: "POST", body: JSON.stringify({ code }) });
export const disableMfa = (code) => request("/auth/mfa/disable", { method: "POST", body: JSON.stringify({ code }) });
