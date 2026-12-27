import { z } from "zod";

// Generic middleware factory: validates req.body against a zod schema
// before the route touches Mongoose, so malformed input returns a clean
// 400 with a specific message instead of a schema-cast error or a 500.
export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const message = result.error.issues[0]?.message || "Invalid request body.";
      return res.status(400).json({ error: message });
    }
    req.body = result.data;
    next();
  };
}

export function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) return res.status(400).json({ error: result.error.issues[0]?.message || "Invalid query parameters." });
    req.query = result.data;
    next();
  };
}

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be in YYYY-MM format.");
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Date must be a valid calendar date.");

function validateTransactionMonth(data, context) {
  if (data.date && data.date.slice(0, 7) !== data.month) {
    context.addIssue({
      code: "custom",
      path: ["date"],
      message: "Entry date must fall within the selected month.",
    });
  }
}
// Do not default these here: routes use the absence of page/limit to preserve
// their legacy plain-array response. Defaults are applied only after a caller
// explicitly asks for a paginated response.
const pageSchema = z.coerce.number().int().min(1, "page must be at least 1.");
const limitSchema = z.coerce.number().int().min(1, "limit must be at least 1.").max(500, "limit cannot exceed 500.");

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(80),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(12, "Password must be at least 12 characters.").max(128, "Password cannot exceed 128 characters.").refine((value) => Buffer.byteLength(value, "utf8") <= 72, { message: "Password cannot exceed 72 UTF-8 bytes (bcrypt limit)." }),
});

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Email is required."),
  password: z.string().min(1, "Password is required."),
  mfaCode: z.string().trim().optional(),
});

// `recurring`/`frequency` are optional and default to off, so existing
// clients that never send them keep working exactly as before. When
// `recurring` is true and no `frequency` is given, it defaults to "monthly"
// (the only supported cadence right now).
export const transactionSchema = z
  .object({
    mode: z.enum(["Income", "Needs", "Savings", "Spending"]),
    type: z.string().trim().min(1, "Type is required."),
    amount: z.number().min(0, "Amount must be zero or greater."),
    month: monthSchema,
    date: dateSchema.optional(),
    account: z.string().trim().max(120).optional().default(""),
    merchant: z.string().trim().max(160).optional().default(""),
    paymentMethod: z.string().trim().max(80).optional().default(""),
    note: z.string().trim().max(500).optional().default(""),
    recurring: z.boolean().optional().default(false),
    frequency: z.enum(["monthly"]).optional(),
  })
  .superRefine(validateTransactionMonth)
  .transform((data) => ({
    ...data,
    frequency: data.recurring ? data.frequency || "monthly" : undefined,
  }));

export const valuationSchema = z.object({
  month: monthSchema,
  instrument: z.string().trim().min(1, "Instrument is required."),
  value: z.number().min(0, "Value must be zero or greater."),
});

export const investmentSchema = z.object({
  fund: z.string().trim().min(1, "Fund is required."),
  type: z.enum(["SIP", "Additional", "Status"]).optional().default("SIP"),
  monthly: z.number().min(0).optional().default(0),
  invested: z.number().min(0, "Invested amount must be zero or greater."),
  currentValue: z.number().min(0, "Current value must be zero or greater."),
  date: z.string().trim().min(1, "Date is required."),
  nav: z.number().min(0).optional(),
  units: z.number().min(0).optional(),
  xirr: z.number().optional(),
  source: z.string().trim().optional().default("Manual entry"),
  assetClass: z.enum(["Equity", "Debt", "Gold", "International", "Other"]).optional().default("Equity"),
  benchmarkReturn: z.number().optional(),
});

// PUT allows partial updates.
export const investmentUpdateSchema = investmentSchema.partial();

// Body of POST /investments/auto-sip/confirm and /skip: only the month being answered.
export const autoSipMonthSchema = z.object({ month: monthSchema });

export const bondSchema = z.object({
  issuer: z.string().trim().min(1, "Issuer is required."),
  bondType: z.enum(["Government", "Corporate", "Municipal", "PSU", "Other"]).optional().default("Government"),
  type: z.enum(["Purchase", "Status"]).optional().default("Purchase"),
  faceValue: z.number().min(0, "Face value must be zero or greater."),
  currentValue: z.number().min(0, "Current value must be zero or greater."),
  couponRate: z.number().min(0).optional(),
  purchaseDate: z.string().trim().optional(),
  maturityDate: z.string().trim().optional(),
  date: z.string().trim().min(1, "Date is required."),
  source: z.string().trim().optional().default("Manual entry"),
});

// PUT allows partial updates.
export const bondUpdateSchema = bondSchema.partial();

// Body for POST /api/transactions/generate-recurring
export const generateRecurringSchema = z.object({
  month: monthSchema,
});

export const budgetSchema = z.object({
  month: monthSchema,
  mode: z.enum(["Income", "Needs", "Savings", "Spending"]),
  type: z.string().trim().min(1, "Type is required."),
  plannedAmount: z.number().min(0, "Planned amount must be zero or greater."),
});

// --- CSV import row validation --------------------------------------------
// Every value coming out of a CSV parser is a string, so this schema
// coerces before validating, then reshapes to match transactionSchema's
// output — used by POST /api/transactions/import to give one specific,
// row-numbered error per bad line instead of failing the whole file.

const csvBoolean = z.preprocess((v) => {
  if (typeof v !== "string") return v;
  const s = v.trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes";
}, z.boolean());

const csvNumber = (message) =>
  z.preprocess((v) => {
    if (typeof v !== "string") return v;
    const trimmed = v.trim();
    if (trimmed === "") return NaN;
    const n = Number(trimmed);
    return Number.isNaN(n) ? NaN : n;
  }, z.number(message ? { error: () => message } : undefined).min(0, message));

export const csvTransactionRowSchema = z
  .object({
    mode: z.enum(["Income", "Needs", "Savings", "Spending"]),
    type: z.string().trim().min(1, "Type is required."),
    amount: csvNumber("Amount must be a number 0 or greater."),
    month: monthSchema,
    date: dateSchema.optional(),
    account: z.string().trim().max(120).optional().default(""),
    merchant: z.string().trim().max(160).optional().default(""),
    paymentMethod: z.string().trim().max(80).optional().default(""),
    note: z.string().trim().optional().default(""),
    recurring: csvBoolean.optional().default(false),
    frequency: z.string().trim().optional().default(""),
  })
  .superRefine(validateTransactionMonth)
  .transform((data) => ({
    mode: data.mode,
    type: data.type,
    amount: data.amount,
    month: data.month,
    date: data.date,
    account: data.account,
    merchant: data.merchant,
    paymentMethod: data.paymentMethod,
    note: data.note,
    recurring: data.recurring,
    frequency: data.recurring ? data.frequency || "monthly" : undefined,
  }));

export const transactionListQuerySchema = z.object({
  month: monthSchema.optional(),
  from: monthSchema.optional(),
  to: monthSchema.optional(),
  mode: z.enum(["Income", "Needs", "Savings", "Spending"]).optional(),
  category: z.string().trim().max(120).optional(),
  q: z.string().trim().max(80).optional(),
  dateFrom: dateSchema.optional(),
  dateTo: dateSchema.optional(),
  minAmount: z.coerce.number().min(0).optional(),
  maxAmount: z.coerce.number().min(0).optional(),
  page: pageSchema.optional(),
  limit: limitSchema.optional(),
}).strict()
  .refine((value) => !(value.month && (value.from || value.to)), { message: "Use month or from/to, not both." })
  .refine((value) => !value.from || !value.to || value.from <= value.to, { message: "from must not be after to." })
  .refine((value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo, { message: "dateFrom must not be after dateTo." })
  .refine((value) => value.minAmount === undefined || value.maxAmount === undefined || value.minAmount <= value.maxAmount, { message: "minAmount must not exceed maxAmount." });

export const investmentListQuerySchema = z.object({
  page: pageSchema.optional(),
  limit: limitSchema.optional(),
}).strict();

export const bondListQuerySchema = z.object({
  page: pageSchema.optional(),
  limit: limitSchema.optional(),
}).strict();

const HISTORY_ITEM_MAX = 2000;

export const ledgerAiChatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Write a question for Ledger AI.")
    .max(2000, "Questions can be at most 2,000 characters."),

  // History items are earlier turns the client replays for context, and the
  // assistant's own answers are often longer than 2,000 characters. Rejecting
  // them made every follow-up question fail once an answer was long, so they are
  // trimmed to fit instead (the AiChatLog model also caps each item at 2,000).
  // The user's actual `message` above keeps its strict limit and clear error.
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z
      .string()
      .trim()
      .min(1)
      .transform((text) => (text.length > HISTORY_ITEM_MAX ? `${text.slice(0, HISTORY_ITEM_MAX - 1).trimEnd()}…` : text)),
  }))
    .max(6, "Conversation history can contain at most six messages.")
    .optional()
    .default([]),
}).strict();

export const debtSchema = z.object({
  name: z.string().trim().min(1, "Debt name is required.").max(120),
  debtType: z.enum(["Loan", "Credit Card", "EMI", "Other"]).optional().default("Loan"),
  originalAmount: z.number().min(0),
  outstandingAmount: z.number().min(0),
  interestRate: z.number().min(0).optional(),
  minimumPayment: z.number().min(0).optional().default(0),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Due date must be in YYYY-MM-DD format.").optional(),
  status: z.enum(["active", "paid"]).optional().default("active"),
  note: z.string().trim().max(500).optional().default(""),
});
export const debtUpdateSchema = debtSchema.partial();

const billBaseSchema = z.object({
  name: z.string().trim().min(1, "Bill name is required.").max(120),
  amount: z.number().min(0),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Due date must be in YYYY-MM-DD format."),
  category: z.string().trim().max(80).optional().default("General"),
  recurring: z.boolean().optional().default(false),
  frequency: z.enum(["monthly"]).optional(),
  status: z.enum(["active", "paid"]).optional().default("active"),
  note: z.string().trim().max(500).optional().default(""),
});

export const billSchema = billBaseSchema.transform((data) => ({
  ...data,
  frequency: data.recurring ? data.frequency || "monthly" : undefined,
}));
export const billUpdateSchema = billBaseSchema.partial();
