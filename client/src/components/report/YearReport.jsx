import { useEffect, useMemo, useState } from "react";
import { Button, Form } from "react-bootstrap";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import {
  AlertTriangle, CalendarCheck, CheckCircle2, CircleDashed, CreditCard, Download, FileText, Landmark,
  MinusCircle, PiggyBank, Printer, ShieldCheck, Sparkles, TrendingDown, TrendingUp, Wallet,
} from "lucide-react";
import EmptyState from "../shared/EmptyState.jsx";
import { MODE_COLOR } from "../../lib/constants.js";
import { currentDate, fmtINR } from "../../lib/format.js";
import { availableYears, buildYearReport, monthlySummaryCSV } from "../../lib/yearReport.js";
import "../dashboard/dashboard-refresh.css";
import "./YearReport.css";

const money = (value) => `₹${fmtINR(Math.round(Math.abs(Number(value) || 0)))}`;
// A minus sign and a word are used alongside colour, so a negative is never colour-only.
const signed = (value) => {
  const n = Math.round(Number(value) || 0);
  return n < 0 ? `−₹${fmtINR(Math.abs(n))}` : `₹${fmtINR(n)}`;
};
const compact = (v) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(1)}Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)}L` : v >= 1e3 ? `₹${Math.round(v / 1e3)}k` : `₹${Math.round(v)}`);
const percent = (value, digits = 0) => (value === null || value === undefined || Number.isNaN(value) ? "—" : `${Number(value).toFixed(digits)}%`);
const changeText = (value) => (value === null || value === undefined ? "" : `${value >= 0 ? "▲" : "▼"} ${Math.abs(value).toFixed(0)}%`);

const tooltipStyle = { background: "var(--lg-surface)", color: "var(--lg-text)", border: "1px solid var(--lg-rule)", borderRadius: 12 };
const axisTick = { fill: "var(--lg-text-dim)", fontSize: 11 };

const STATUS = {
  ytd: { tone: "info", icon: CalendarCheck, title: "Year to date" },
  provisional: { tone: "watch", icon: AlertTriangle, title: "Provisional" },
  ready: { tone: "good", icon: CheckCircle2, title: "Ready to finalise" },
  final: { tone: "good", icon: CheckCircle2, title: "Final report" },
};

const RATING = {
  good: { label: "Healthy", icon: CheckCircle2 },
  fair: { label: "Fair", icon: MinusCircle },
  watch: { label: "Needs attention", icon: AlertTriangle },
  na: { label: "Not enough data", icon: CircleDashed },
};

function statusMessage(status, year, monthsRecorded) {
  if (status === "ytd") return `${monthsRecorded} of 12 months of ${year} have entries. The final report is ready once December is recorded for every source you track.`;
  if (status === "provisional") return `December ${year} isn't fully recorded yet. Figures below are accurate for what is saved; the items marked missing would change the year-end totals.`;
  if (status === "ready") return `December is recorded for every source you track. Review the figures, then print or save this report once the month is complete.`;
  return `All sources are recorded through December ${year}.`;
}

function Panel({ title, subtitle, icon: Icon, children, className = "" }) {
  return (
    <section className={`lg-dashboard-panel lg-yir-panel ${className}`}>
      <div className="lg-dashboard-panel-head">
        <div>
          <h2 className="lg-dashboard-panel-title">{title}</h2>
          {subtitle && <div className="lg-dashboard-panel-subtitle">{subtitle}</div>}
        </div>
        {Icon && <Icon size={18} aria-hidden="true" />}
      </div>
      <div className="lg-dashboard-panel-body">{children}</div>
    </section>
  );
}

function Kpi({ label, value, foot, icon: Icon, color, tint }) {
  return (
    <div className="lg-dashboard-kpi" style={{ "--kpi-tint": tint }}>
      <div className="lg-dashboard-kpi-label"><span>{label}</span><Icon size={17} color={color} aria-hidden="true" /></div>
      <div className="lg-dashboard-kpi-value" style={{ color }}>{value}</div>
      {foot && <div className="lg-dashboard-kpi-foot">{foot}</div>}
    </div>
  );
}

function BarList({ items, empty }) {
  if (!items.length) return <div className="text-secondary small py-2">{empty}</div>;
  const max = Math.max(1, ...items.map((item) => item.amount));
  return items.map((item) => {
    const color = MODE_COLOR[item.mode] || "var(--lg-text-dim)";
    return (
      <div className="lg-dashboard-category" key={item.name}>
        <div className="lg-dashboard-category-name" title={item.name}>{item.name}</div>
        <div className="lg-dashboard-category-amount">{money(item.amount)} <span className="text-secondary fw-normal">· {percent(item.share)}</span></div>
        <div className="lg-dashboard-category-track"><div className="lg-dashboard-category-fill" style={{ width: `${Math.max(2, (item.amount / max) * 100)}%`, background: color }} /></div>
      </div>
    );
  });
}

// One stacked bar. A 2px surface-coloured gap separates segments and every
// segment is named in the legend with its value, so colour is never the only cue.
function ShareBar({ segments }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (!total) return null;
  return (
    <>
      <div className="lg-yir-share" role="img" aria-label={segments.map((s) => `${s.label} ${percent((s.value / total) * 100)}`).join(", ")}>
        {segments.filter((s) => s.value > 0).map((s) => <span key={s.label} style={{ width: `${(s.value / total) * 100}%`, background: s.color }} />)}
      </div>
      <ul className="lg-yir-legend">
        {segments.map((s) => (
          <li key={s.label}><span className="lg-yir-swatch" style={{ background: s.color }} />{s.label}<strong>{money(s.value)}</strong><span className="text-secondary">{percent((s.value / total) * 100)}</span></li>
        ))}
      </ul>
    </>
  );
}

// `lowerIsBetter` flips the colour for measures such as expenses, where a rise is bad.
// The arrow and percentage always accompany the colour.
function Delta({ value, lowerIsBetter = false }) {
  if (value === null || value === undefined) return <span className="text-secondary">—</span>;
  const good = lowerIsBetter ? value <= 0 : value >= 0;
  return <span className={good ? "lg-yir-up" : "lg-yir-down"}>{changeText(value)}</span>;
}

function downloadText(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function YearReport({ transactions = [], investments = [], bonds = [], valuations = [], budgets = [], debts = [], bills = [] }) {
  const today = currentDate();
  const todayYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(todayYear);

  const years = useMemo(
    () => availableYears({ transactions, investments, bonds, valuations, budgets }, todayYear),
    [transactions, investments, bonds, valuations, budgets, todayYear],
  );
  const report = useMemo(
    () => buildYearReport({ year, transactions, investments, bonds, valuations, budgets, debts, bills, today }),
    [year, transactions, investments, bonds, valuations, budgets, debts, bills, today],
  );

  // Scopes the print stylesheet to this page only; removed again on leaving.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("lg-printing-report");
    return () => root.classList.remove("lg-printing-report");
  }, []);

  const { summary, months, breakdown, assets, budget, obligations, scorecard: card, readiness: ready, yoy, extremes: ex } = report;
  const status = STATUS[ready.status];
  const StatusIcon = status.icon;
  const outflow = summary.expenses + summary.savings;
  const leftOver = Math.max(0, summary.income - outflow);
  const best = ex.bestSavingsMonth?.month;
  const weakest = ex.weakestMonth?.month;

  return (
    <div className="lg-dashboard lg-yir">
      <div className="lg-dashboard-head">
        <div>
          <div className="lg-dashboard-eyebrow"><Sparkles size={13} className="me-1" aria-hidden="true" /> Year in review</div>
          <h1 className="lg-dashboard-title">{year} financial report</h1>
          <div className="lg-dashboard-subtitle">Income, spending, savings, investments and obligations in one view</div>
        </div>
        <div className="d-flex flex-wrap align-items-center gap-2 lg-yir-noprint">
          <Form.Select size="sm" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Report year" style={{ width: "auto" }}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Form.Select>
          <Button size="sm" variant="outline-secondary" onClick={() => downloadText(`ledger-${year}-monthly-summary.csv`, monthlySummaryCSV(months), "text/csv;charset=utf-8")} disabled={!report.hasData}><Download size={14} className="me-1" aria-hidden="true" />CSV</Button>
          <Button size="sm" variant="dark" onClick={() => window.print()} disabled={!report.hasData}><Printer size={14} className="me-1" aria-hidden="true" />Print / Save PDF</Button>
        </div>
      </div>

      <section className={`lg-yir-status lg-yir-tone-${status.tone}`} aria-label="Report status">
        <div className="d-flex align-items-start gap-3">
          <StatusIcon size={22} aria-hidden="true" className="flex-shrink-0 mt-1" />
          <div>
            <div className="lg-yir-status-title">{status.title} · {year}</div>
            <div className="small">{statusMessage(ready.status, year, summary.monthsRecorded)}</div>
          </div>
        </div>
        <ul className="lg-yir-checklist">
          {ready.items.map((item) => {
            const Icon = item.state === "done" ? CheckCircle2 : item.state === "missing" ? AlertTriangle : CircleDashed;
            const word = item.state === "done" ? "Recorded" : item.state === "missing" ? "Missing" : "Not tracked";
            return (
              <li key={item.key}>
                <Icon size={15} aria-hidden="true" />
                <div>
                  <span className="fw-semibold">{item.label}</span> <span className="lg-yir-state">{word}</span>
                  <div className="small text-secondary">{item.detail}{item.state === "missing" && item.missing.length ? ` Missing: ${item.missing.join(", ")}.` : ""}</div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {!report.hasData ? (
        <Panel title="Nothing recorded yet" icon={FileText}><EmptyState text={`There are no records for ${year}. Add entries, then come back to see the report.`} /></Panel>
      ) : (
        <>
          <div className="lg-dashboard-kpis">
            <Kpi label="Income" value={money(summary.income)} icon={TrendingUp} color={MODE_COLOR.Income} tint="rgba(63,151,119,.16)" foot={yoy?.change.income != null ? `${changeText(yoy.change.income)} vs ${year - 1} (to ${yoy.through})` : `${summary.monthsRecorded} months recorded`} />
            <Kpi label="Expenses" value={money(summary.expenses)} icon={TrendingDown} color={MODE_COLOR.Spending} tint="rgba(214,105,92,.15)" foot={summary.expenseRatio !== null ? `${percent(summary.expenseRatio)} of income (needs + spending)` : "Needs + spending"} />
            <Kpi label="Saved" value={money(summary.savings)} icon={PiggyBank} color={MODE_COLOR.Savings} tint="rgba(103,158,214,.17)" foot={summary.savingsRate !== null ? `${percent(summary.savingsRate, 1)} savings rate` : "No income recorded"} />
            <Kpi label="In hand" value={signed(summary.inHand)} icon={Wallet} color={summary.inHand >= 0 ? MODE_COLOR.Income : MODE_COLOR.Spending} tint="rgba(205,151,78,.16)" foot={summary.inHand >= 0 ? "Left after expenses and savings" : "Spent more than earned"} />
          </div>
          <div className="lg-dashboard-kpis">
            <Kpi label="Tracked assets" value={money(assets.end.total)} icon={Landmark} color={MODE_COLOR.Income} tint="rgba(63,151,119,.16)" foot={assets.hasStart ? `${assets.change >= 0 ? "▲" : "▼"} ${money(assets.change)} since ${year - 1}` : "No opening balance from last year"} />
            <Kpi label="Market gain" value={signed(assets.investmentMarketGain)} icon={TrendingUp} color={assets.investmentMarketGain >= 0 ? MODE_COLOR.Income : MODE_COLOR.Spending} tint="rgba(103,158,214,.17)" foot="Fund value change, excluding money added" />
            <Kpi label="Debt outstanding" value={money(obligations.outstanding)} icon={CreditCard} color={MODE_COLOR.Needs} tint="rgba(205,151,78,.16)" foot={obligations.activeCount ? `${obligations.activeCount} active · as of today` : "No active debts"} />
            <Kpi label="Health checks" value={card.rated ? `${card.healthy} of ${card.rated}` : "—"} icon={ShieldCheck} color={card.healthy >= card.rated / 2 ? MODE_COLOR.Income : MODE_COLOR.Needs} tint="rgba(143,208,184,.2)" foot="Healthy measures with enough data" />
          </div>

          <Panel title="Month by month" subtitle="Income, expenses and savings for each month" icon={TrendingUp}>
            <div className="lg-dashboard-chart" style={{ height: 280 }} role="img" aria-label={`Bar chart of monthly income, expenses and savings for ${year}. The table below lists the same figures.`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={months} barGap={2} barCategoryGap="22%" margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 5" stroke="var(--lg-rule)" vertical={false} />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} />
                  <YAxis axisLine={false} tickLine={false} tick={axisTick} tickFormatter={compact} />
                  <Tooltip formatter={(v) => money(v)} contentStyle={tooltipStyle} cursor={{ fill: "var(--lg-page-dim)", opacity: 0.45 }} />
                  <Legend iconType="circle" />
                  <Bar dataKey="income" name="Income" fill={MODE_COLOR.Income} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="expenses" name="Expenses" fill={MODE_COLOR.Spending} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="savings" name="Savings" fill={MODE_COLOR.Savings} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="table-responsive mt-3">
              <table className="lg-dashboard-transactions lg-yir-table">
                <thead>
                  <tr><th>Month</th><th className="text-end">Income</th><th className="text-end">Expenses</th><th className="text-end">Saved</th><th className="text-end">In hand</th><th className="text-end">Saved %</th></tr>
                </thead>
                <tbody>
                  {months.map((m) => m.recorded ? (
                    <tr key={m.month}>
                      <td className="fw-semibold">{m.label}{m.month === best && <span className="lg-yir-tag lg-yir-tag-good">Best saver</span>}{m.month === weakest && months.filter((x) => x.recorded).length > 2 && <span className="lg-yir-tag lg-yir-tag-watch">Lowest</span>}</td>
                      <td className="text-end">{money(m.income)}</td>
                      <td className="text-end">{money(m.expenses)}</td>
                      <td className="text-end">{money(m.savings)}</td>
                      <td className={`text-end fw-semibold ${m.inHand >= 0 ? "lg-yir-up" : "lg-yir-down"}`}>{signed(m.inHand)}</td>
                      <td className="text-end">{percent(m.savingsRate)}</td>
                    </tr>
                  ) : (
                    <tr key={m.month} className="text-secondary"><td>{m.label}</td><td colSpan={5}>No entries</td></tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="fw-bold"><td>Year</td><td className="text-end">{money(summary.income)}</td><td className="text-end">{money(summary.expenses)}</td><td className="text-end">{money(summary.savings)}</td><td className={`text-end ${summary.inHand >= 0 ? "lg-yir-up" : "lg-yir-down"}`}>{signed(summary.inHand)}</td><td className="text-end">{percent(summary.savingsRate)}</td></tr>
                </tfoot>
              </table>
            </div>
          </Panel>

          <div className="lg-yir-grid">
            <Panel title="Where your money went" subtitle="Needs and spending by category" icon={Wallet}>
              <BarList items={breakdown.expenses.items} empty="No expenses recorded." />
            </Panel>
            <Panel title="Where your income went" subtitle="Share of everything you earned" icon={PiggyBank}>
              {summary.income > 0 ? (
                <ShareBar segments={[
                  { label: "Needs", value: summary.needs, color: MODE_COLOR.Needs },
                  { label: "Spending", value: summary.spending, color: MODE_COLOR.Spending },
                  { label: "Savings", value: summary.savings, color: MODE_COLOR.Savings },
                  { label: "Left over", value: leftOver, color: MODE_COLOR.Income },
                ]} />
              ) : <div className="text-secondary small">No income recorded.</div>}
              {summary.income > 0 && outflow > summary.income && <div className="small lg-yir-down mt-2">Outflow exceeded income by {money(outflow - summary.income)}.</div>}
              <div className="lg-yir-subhead">Income sources</div>
              <BarList items={breakdown.income.items.map((i) => ({ ...i, mode: "Income" }))} empty="No income recorded." />
            </Panel>
          </div>

          {(breakdown.merchants.items.length > 0 || breakdown.paymentMethods.items.length > 0) && (
            <div className="lg-yir-grid">
              <Panel title="Top merchants" subtitle="Where you spent most, by name" icon={Wallet}><BarList items={breakdown.merchants.items.map((i) => ({ ...i, mode: "Spending" }))} empty="No merchants recorded on entries." /></Panel>
              <Panel title="How you paid" subtitle="Needs and spending by payment method" icon={CreditCard}><BarList items={breakdown.paymentMethods.items.map((i) => ({ ...i, mode: "Needs" }))} empty="No payment methods recorded on entries." /></Panel>
            </div>
          )}

          <Panel title="Net worth movement" subtitle="Investments, bonds and savings instruments at each month-end" icon={Landmark}>
            {report.timeline.length >= 2 ? (
              <>
                <div className="lg-dashboard-chart" style={{ height: 240 }} role="img" aria-label={`Line chart of tracked assets at each month-end of ${year}. The data table below lists the same figures.`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={report.timeline} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 5" stroke="var(--lg-rule)" vertical={false} />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} />
                      <YAxis axisLine={false} tickLine={false} tick={axisTick} tickFormatter={compact} domain={["auto", "auto"]} />
                      <Tooltip formatter={(v) => money(v)} contentStyle={tooltipStyle} />
                      <Line type="monotone" dataKey="total" name="Tracked assets" stroke={MODE_COLOR.Savings} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "var(--lg-surface)", fill: MODE_COLOR.Savings }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <details className="lg-yir-data">
                  <summary>View as table</summary>
                  <table className="lg-dashboard-transactions lg-yir-table"><thead><tr><th>Month-end</th><th className="text-end">Investments</th><th className="text-end">Bonds</th><th className="text-end">Savings</th><th className="text-end">Total</th></tr></thead>
                    <tbody>{report.timeline.map((p) => <tr key={p.month}><td>{p.label}</td><td className="text-end">{money(p.investments)}</td><td className="text-end">{money(p.bonds)}</td><td className="text-end">{money(p.savings)}</td><td className="text-end fw-semibold">{money(p.total)}</td></tr>)}</tbody></table>
                </details>
              </>
            ) : <div className="text-secondary small">Record investment, bond or savings values in at least two months to see this trend.</div>}

            <div className="table-responsive mt-3">
              <table className="lg-dashboard-transactions lg-yir-table">
                <thead><tr><th>Source</th><th className="text-end">{year - 1} end</th><th className="text-end">{year} end</th><th className="text-end">Change</th></tr></thead>
                <tbody>
                  {[["Investments", assets.start.investments, assets.end.investments], ["Bonds", assets.start.bonds, assets.end.bonds], ["Savings instruments", assets.start.savings, assets.end.savings]].map(([name, a, b]) => (
                    <tr key={name}><td>{name}</td><td className="text-end">{money(a)}</td><td className="text-end">{money(b)}</td><td className={`text-end ${b - a >= 0 ? "lg-yir-up" : "lg-yir-down"}`}>{signed(b - a)}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr className="fw-bold"><td>Total</td><td className="text-end">{money(assets.start.total)}</td><td className="text-end">{money(assets.end.total)}</td><td className={`text-end ${assets.change >= 0 ? "lg-yir-up" : "lg-yir-down"}`}>{signed(assets.change)}</td></tr></tfoot>
              </table>
            </div>
            <div className="small text-secondary mt-2">Asset totals are estimates from the values saved in Ledger, not bank or broker balances. They follow the same rules as the dashboard's Command Center.</div>
          </Panel>

          <div className="lg-yir-grid">
            <Panel title="Investments" subtitle={`${money(report.investing.contributed)} added in ${year} · SIP recorded in ${report.investing.sipMonths} of ${report.investing.monthsElapsed} months`} icon={TrendingUp}>
              {assets.funds.length ? (
                <div className="table-responsive">
                  <table className="lg-dashboard-transactions lg-yir-table">
                    <thead><tr><th>Fund</th><th className="text-end">Invested</th><th className="text-end">Value</th><th className="text-end">{year} gain</th><th className="text-end">Return</th></tr></thead>
                    <tbody>{assets.funds.map((f) => <tr key={f.fund}><td className="fw-semibold">{f.fund}</td><td className="text-end">{money(f.invested)}</td><td className="text-end">{money(f.current)}</td><td className={`text-end ${f.yearGain >= 0 ? "lg-yir-up" : "lg-yir-down"}`}>{signed(f.yearGain)}</td><td className="text-end">{percent(f.absReturn, 1)}</td></tr>)}</tbody>
                  </table>
                </div>
              ) : <div className="text-secondary small">No fund records yet.</div>}
              {assets.allocation.length > 0 && <div className="mt-3"><div className="lg-yir-subhead">Allocation by asset class</div>
                <ShareBar segments={assets.allocation.map((a, i) => ({ label: a.name, value: a.value, color: ["var(--lg-savings)", "var(--lg-income)", "var(--lg-needs)", "var(--lg-spending)", "var(--lg-text-dim)"][i % 5] }))} /></div>}
            </Panel>
            <Panel title="Bonds & savings instruments" subtitle="Latest saved value for each" icon={Landmark}>
              {assets.bonds.length ? assets.bonds.map((b) => (
                <div className="lg-yir-row" key={b.issuer}><span>{b.issuer}{b.maturityDate ? <span className="text-secondary small"> · matures {b.maturityDate}</span> : null}</span><strong>{money(b.currentValue)}</strong></div>
              )) : <div className="text-secondary small">No bonds recorded.</div>}
              <div className="lg-yir-subhead">Savings instruments</div>
              {assets.savingInstruments.length ? assets.savingInstruments.map((s) => (
                <div className="lg-yir-row" key={s.name}><span>{s.name}</span><span><strong>{money(s.end)}</strong> <span className={s.change >= 0 ? "lg-yir-up small" : "lg-yir-down small"}>{signed(s.change)}</span></span></div>
              )) : <div className="text-secondary small">No savings valuations recorded.</div>}
            </Panel>
          </div>

          <Panel title="Budget vs actual" subtitle="How closely the year followed your monthly plan" icon={ShieldCheck}>
            {budget.hasBudgets ? (
              <>
                {budget.limits.monthsWithBudget > 0 && (
                  <>
                    <div className="small mb-2">Spending stayed within budget in <strong>{budget.limits.monthsWithin} of {budget.limits.monthsWithBudget}</strong> budgeted months. Planned {money(budget.limits.planned)}, actual {money(budget.limits.actual)} in budgeted categories.</div>
                    <div className="lg-dashboard-chart" style={{ height: 220 }} role="img" aria-label="Bar chart of planned and actual spending per budgeted month. The overspending list below gives the largest overruns.">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={budget.limits.byMonth} barGap={2} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 5" stroke="var(--lg-rule)" vertical={false} />
                          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} />
                          <YAxis axisLine={false} tickLine={false} tick={axisTick} tickFormatter={compact} />
                          <Tooltip formatter={(v) => money(v)} contentStyle={tooltipStyle} cursor={{ fill: "var(--lg-page-dim)", opacity: 0.45 }} />
                          <Legend iconType="circle" />
                          <Bar dataKey="planned" name="Planned" fill={MODE_COLOR.Savings} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                          <Bar dataKey="actual" name="Actual" fill={MODE_COLOR.Spending} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </>
                )}
                {budget.limits.overruns.length > 0 && (
                  <>
                    <div className="lg-yir-subhead">Biggest overspends</div>
                    {budget.limits.overruns.map((c) => <div className="lg-yir-row" key={`${c.mode}-${c.type}`}><span>{c.type} <span className="text-secondary small">· {c.mode}</span></span><span className="lg-yir-down fw-semibold">{money(c.diff)} over ({money(c.actual)} vs {money(c.planned)})</span></div>)}
                  </>
                )}
                {budget.goals.monthsWithBudget > 0 && <div className="small mt-3">Savings goals were met in <strong>{budget.goals.monthsHit} of {budget.goals.monthsWithBudget}</strong> months with a goal ({money(budget.goals.actual)} saved vs {money(budget.goals.planned)} planned).</div>}
              </>
            ) : <EmptyState text={`No budgets were set for ${year}. Set monthly budgets on the Budget page to see how closely you stayed to plan.`} />}
          </Panel>

          <div className="lg-yir-grid">
            <Panel title="Debts & bills" subtitle="Balances as they stand today" icon={CreditCard}>
              <div className="lg-yir-row"><span>Active debts</span><strong>{obligations.activeCount}</strong></div>
              <div className="lg-yir-row"><span>Outstanding</span><strong>{money(obligations.outstanding)}</strong></div>
              <div className="lg-yir-row"><span>Repaid so far (all debts)</span><strong>{money(obligations.repaid)}</strong></div>
              <div className="lg-yir-row"><span>Minimum payments / month</span><strong>{money(obligations.minimums)}</strong></div>
              <div className="lg-yir-row"><span>Payments vs average income</span><strong>{percent(obligations.debtToIncome)}</strong></div>
              {obligations.debts.map((d) => <div className="lg-yir-row small text-secondary" key={d.name}><span>{d.name} · {d.debtType}</span><span>{money(d.outstanding)}{d.rate !== null ? ` at ${d.rate}%` : ""}</span></div>)}
              <div className="lg-yir-subhead">Bills</div>
              <div className="lg-yir-row"><span>Unpaid bills</span><strong>{obligations.unpaidBillCount}</strong></div>
              <div className="lg-yir-row"><span>Overdue</span><strong className={obligations.overdueCount ? "lg-yir-down" : ""}>{obligations.overdueCount ? `${obligations.overdueCount} · ${money(obligations.overdueTotal)}` : "None"}</strong></div>
              <div className="lg-yir-row"><span>Recurring bills / month</span><strong>{money(obligations.recurringBillsMonthly)}</strong></div>
              {obligations.dueIn30.length > 0 && <div className="small text-secondary mt-2">Due in the next 30 days: {obligations.dueIn30.map((b) => `${b.name} ${money(b.amount)} (${b.dueDate})`).join(", ")}.</div>}
              <div className="small text-secondary mt-2">Ledger stores current balances only, so last year's debt balance isn't available to compare.</div>
            </Panel>

            <Panel title="Financial health scorecard" subtitle="Each measure against a stated target" icon={ShieldCheck}>
              <ul className="lg-yir-score">
                {card.metrics.map((m) => {
                  const rating = RATING[m.rating];
                  const RatingIcon = rating.icon;
                  const display = m.note || (m.value === null || m.value === undefined ? "—" : m.unit === "months" ? `${m.value.toFixed(1)} months` : percent(m.value));
                  return (
                    <li key={m.key} className={`lg-yir-tone-${m.rating}`}>
                      <div><div className="fw-semibold small">{m.label}</div><div className="text-secondary" style={{ fontSize: ".72rem" }}>{m.target}</div></div>
                      <div className="text-end"><div className="fw-bold">{display}</div><span className="lg-yir-chip"><RatingIcon size={12} aria-hidden="true" />{rating.label}</span></div>
                    </li>
                  );
                })}
              </ul>
              {report.emergency.value !== null && <div className="small text-secondary mt-2">Emergency fund: {money(report.emergency.value)}.</div>}
            </Panel>
          </div>

          <div className="lg-yir-grid">
            <Panel title="Highlights" subtitle="What stood out this year" icon={Sparkles}>
              {report.highlights.length ? <ul className="lg-yir-highlights">{report.highlights.map((h) => <li key={h.text} className={`lg-yir-tone-${h.tone}`}>{h.text}</li>)}</ul> : <div className="text-secondary small">Add more entries to unlock highlights.</div>}
            </Panel>
            <Panel title={yoy ? `Compared with ${year - 1}` : "Year over year"} subtitle={yoy ? `Same months only (January to ${yoy.through})` : undefined} icon={TrendingUp}>
              {yoy ? (
                <table className="lg-dashboard-transactions lg-yir-table">
                  <thead><tr><th /><th className="text-end">{year - 1}</th><th className="text-end">{year}</th><th className="text-end">Change</th></tr></thead>
                  <tbody>
                    {[["Income", "income"], ["Expenses", "expenses"], ["Saved", "savings"], ["In hand", "inHand"]].map(([label, key]) => (
                      <tr key={key}><td>{label}</td><td className="text-end">{signed(yoy.previous[key])}</td><td className="text-end">{signed(yoy.current[key])}</td><td className="text-end"><Delta value={yoy.change[key]} lowerIsBetter={key === "expenses"} /></td></tr>
                    ))}
                    <tr><td>Savings rate</td><td className="text-end">{percent(yoy.previous.savingsRate, 1)}</td><td className="text-end">{percent(yoy.current.savingsRate, 1)}</td><td /></tr>
                  </tbody>
                </table>
              ) : <div className="text-secondary small">No entries from {year - 1} to compare with.</div>}
            </Panel>
          </div>

          <p className="small text-secondary lg-yir-foot">
            Every figure comes from records saved in Ledger. Investment and asset values are estimates, not live balances, and nothing here is financial advice.
            {report.quality.undatedEntries ? ` ${report.quality.undatedEntries} entries have no exact date and are counted by month.` : ""}
            {` Generated ${today}.`}
          </p>
        </>
      )}
    </div>
  );
}
