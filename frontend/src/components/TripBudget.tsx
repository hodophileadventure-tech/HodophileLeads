import React, { useMemo, useState } from 'react';
import { Building2, Car, Plane, Plus, Save, X } from 'lucide-react';
import { errorMessage } from '../utils/api';
import { adminAPI, type TripExpenseRecord } from '../utils/api-service';
import { badRow, BudgetKind, BudgetRow, budgetSummary, CATEGORIES, KINDS, lineAmount, linesFromRows, newRow, rowLine, rowsFromLines, rupees, withCommas } from '../utils/tripBudget';

/** The site sets its own text colour on headings and cells, so index.css reads --ink here. */
const paint = (background: string, ink: string) => ({ background, color: ink, '--ink': ink }) as React.CSSProperties;
const HEAD = paint('#1f1f1f', '#fcc000');
const PALE = paint('#f3f0e7', '#1f1f1f');
const plain = (value: number) => (value ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '-');

/** Where the money goes, as a ring. The table beside it holds every number. */
const Ring: React.FC<{ summary: ReturnType<typeof budgetSummary> }> = ({ summary }) => {
  const [active, setActive] = useState<string | null>(null);
  const radius = 60;
  const around = 2 * Math.PI * radius;
  const parts = summary.categories.filter((c) => c.share > 0);
  const shown = parts.find((c) => c.key === active);
  let before = 0;
  return (
    <svg viewBox="0 0 180 180" className="mx-auto w-44 shrink-0" role="img" aria-label={`Total expenses ${rupees(summary.total)}. ${parts.map((c) => `${c.label} ${Math.round(c.share * 100)}%`).join(', ')}`}>
      {!parts.length && <circle cx="90" cy="90" r={radius} fill="none" stroke="#ddd8ca" strokeWidth="38" />}
      {parts.map((c) => {
        const start = before;
        before += c.share;
        const middle = (start + c.share / 2) * 2 * Math.PI - Math.PI / 2;
        const gap = parts.length > 1 ? 2 : 0;
        return (
          <g key={c.key} onMouseEnter={() => setActive(c.key)} onMouseLeave={() => setActive(null)} opacity={shown && shown.key !== c.key ? 0.45 : 1}>
            <circle cx="90" cy="90" r={radius} fill="none" stroke={c.color} strokeWidth="38" transform="rotate(-90 90 90)"
              strokeDasharray={`${Math.max(c.share * around - gap, 1)} ${around}`} strokeDashoffset={-start * around} />
            {c.share >= 0.07 && <text x={90 + radius * Math.cos(middle)} y={94 + radius * Math.sin(middle)} textAnchor="middle" fontSize="11" fontWeight="700" fill={c.ink} pointerEvents="none">{Math.round(c.share * 100)}%</text>}
          </g>
        );
      })}
      <text x="90" y="87" textAnchor="middle" fontSize="9" fill="#5c574a">{shown ? shown.label : 'Total PKR'}</text>
      <text x="90" y="101" textAnchor="middle" fontSize="12" fontWeight="700" fill="#1f1f1f">{(shown ? shown.amount : summary.total).toLocaleString('en-US', { maximumFractionDigits: 0 })}</text>
    </svg>
  );
};

/** What one booking costs, row by row, against the price the customer pays. */
export const TripBudget: React.FC<{ record: TripExpenseRecord; onBack: () => void; onSaved: (record: TripExpenseRecord) => void }> = ({ record, onBack, onSaved }) => {
  const [rows, setRows] = useState<BudgetRow[]>(() => rowsFromLines(record.lines));
  const [note, setNote] = useState(record.otherExpenseNote);
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ bad: boolean; text: string } | null>(null);
  const summary = useMemo(() => budgetSummary(rows.map(rowLine).filter((line) => lineAmount(line) > 0)), [rows]);
  const profit = record.soldPrice === null ? null : Math.round((record.soldPrice - summary.total) * 100) / 100;

  const change = (next: BudgetRow[]) => { setRows(next); setChanged(true); setMessage(null); };
  const edit = (id: number, part: Partial<BudgetRow>) => change(rows.map((row) => (row.id === id ? { ...row, ...part } : row)));
  const back = () => { if (!changed || window.confirm('Leave without saving your changes?')) onBack(); };
  const save = async () => {
    const wrong = badRow(rows);
    if (wrong) return setMessage({ bad: true, text: `Check the numbers of "${wrong.description || KINDS[wrong.kind].label}".` });
    setSaving(true);
    try {
      const { data } = await adminAPI.saveTripExpenses(record.leadId, { lines: linesFromRows(rows), otherExpenseNote: note });
      onSaved(data);
      setRows(rowsFromLines(data.lines));
      setChanged(false);
      setMessage({ bad: false, text: 'Trip budget saved.' });
    } catch (failure) {
      setMessage({ bad: true, text: errorMessage(failure, 'Could not save the trip budget.') });
    } finally {
      setSaving(false);
    }
  };

  const box = 'mt-1 px-3 py-1.5 text-base font-bold tabular-nums';
  return (
    <section className="trip-budget space-y-5">
      <button type="button" className="text-sm underline" onClick={back}>All bookings</button>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <h1 className="text-3xl font-bold" style={{ '--ink': '#1f1f1f' } as React.CSSProperties}>Trip Budget</h1>
        <span className="flex gap-3" aria-hidden="true"><Plane size={30} color="#1f1f1f" /><Car size={30} color="#fcc000" /><Building2 size={30} color="#cf6a1c" /></span>
        <p className="text-sm text-slate-600"><span className="font-bold text-slate-900">{record.clientName || 'Unnamed client'}</span>{[record.destination, record.phone, record.partyNote].filter(Boolean).map((part) => `, ${part}`).join('')}</p>
      </div>

      <div className="grid md:grid-cols-[15rem_minmax(0,1fr)]">
        <div style={{ background: '#e6e1d2' }}>
          <h2 className="px-4 py-2 text-sm font-semibold" style={paint('#000000', '#fcc000')}>My Budget &amp; Expenses</h2>
          <div className="space-y-3 p-4 text-sm font-bold" style={{ color: '#1f1f1f' }}>
            <div>Total Budget<p className={box} style={{ background: '#ffffff' }}>{record.soldPrice === null ? 'No price yet' : rupees(record.soldPrice)}</p></div>
            <div>Total Expenses<p className={box} style={HEAD}>{rupees(summary.total)}</p></div>
            <div>{profit !== null && profit < 0 ? 'Loss' : 'Profit'}<p className={box} style={{ background: '#f3f0e7', color: profit !== null && profit < 0 ? '#9b1c1c' : '#1f1f1f' }}>{profit === null ? 'No price yet' : rupees(Math.abs(profit))}</p></div>
          </div>
        </div>
        <div style={{ background: '#f3f0e7' }}>
          <h2 className="px-4 py-2 text-sm font-semibold" style={HEAD}>Where are my total expenses going?</h2>
          <div className="flex flex-wrap items-center gap-6 p-4">
            <dl className="mx-auto w-full max-w-sm space-y-1 text-sm" style={{ color: '#1f1f1f' }}>
              {summary.categories.map((c) => (
                <div key={c.key} className="grid grid-cols-[1fr_4rem_7rem] items-stretch">
                  <dt className="py-1 pr-3 text-right">{c.label}</dt>
                  <dd className="py-1 text-center font-bold tabular-nums" style={{ background: c.color, color: c.ink }}>{Math.round(c.share * 100)}%</dd>
                  <dd className="px-2 py-1 text-right tabular-nums" style={{ background: '#e6e1d2' }}>{plain(c.amount)}</dd>
                </div>
              ))}
            </dl>
            <Ring summary={summary} />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[54rem] border-collapse text-sm">
          <caption className="px-4 py-2 text-left font-semibold" style={HEAD}>What are my expenses?</caption>
          <thead style={PALE}>
            <tr>
              <th className="px-3 py-2 text-left">Description</th><th className="w-44 px-3 py-2 text-left">Category</th><th className="w-24 px-3 py-2 text-center">Quantity</th>
              <th className="w-32 px-3 py-2 text-right">Unit Cost</th><th className="w-36 px-3 py-2 text-right">Amount</th><th className="w-10"><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const amount = lineAmount(rowLine(row));
              const { color, ink } = CATEGORIES.find((c) => c.key === KINDS[row.kind].category)!;
              const name = row.description || 'this row';
              return (
                <tr key={row.id} style={amount > 0 ? paint(color, ink) : { boxShadow: `inset 4px 0 0 ${color}` }}>
                  <td className="px-1 py-0.5"><input aria-label="Description" maxLength={160} value={row.description} onChange={(event) => edit(row.id, { description: event.target.value })} placeholder="Description" /></td>
                  <td className="px-1 py-0.5">
                    <select aria-label={`Category of ${name}`} value={row.kind} onChange={(event) => edit(row.id, { kind: event.target.value as BudgetKind })}>
                      {Object.entries(KINDS).map(([kind, { label }]) => <option key={kind} value={kind}>{label}</option>)}
                    </select>
                  </td>
                  {(['quantity', 'unitCost'] as const).map((field) => (
                    <td key={field} className="px-1 py-0.5">
                      <input aria-label={`${field === 'quantity' ? 'Quantity' : 'Unit cost'} of ${name}`} inputMode="decimal" className={`tabular-nums ${field === 'quantity' ? 'text-center' : 'text-right'}`} value={row[field]}
                        onChange={(event) => edit(row.id, { [field]: event.target.value })} onBlur={(event) => { const text = withCommas(event.target.value); if (text !== row[field]) edit(row.id, { [field]: text }); }} />
                    </td>
                  ))}
                  <td className="px-3 py-0.5 text-right font-bold tabular-nums">{plain(amount)}</td>
                  <td className="text-center"><button type="button" className="p-1.5" aria-label={`Remove ${name}`} onClick={() => change(rows.filter((other) => other.id !== row.id))}><X size={15} /></button></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot style={PALE}>
            <tr><td colSpan={4} className="px-3 py-2 font-bold">Total Expenses</td><td className="px-3 py-2 text-right font-bold tabular-nums">{plain(summary.total)}</td><td /></tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => change([...rows, newRow()])} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"><Plus size={16} />Add row</button>
        <p className="text-sm text-slate-600">An empty quantity counts as 1.{record.fromQuotation && ` These costs come from ${record.fromQuotation}. Change what was different and save.`}</p>
      </div>
      <label className="block text-sm font-semibold">Note<input className="input-field mt-1 font-normal" maxLength={500} value={note} onChange={(event) => { setNote(event.target.value); setChanged(true); setMessage(null); }} placeholder="Optional" /></label>
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-bold disabled:opacity-60" style={HEAD}><Save size={16} />{saving ? 'Saving…' : 'Save budget'}</button>
        {message && <p role={message.bad ? 'alert' : 'status'} className={`text-sm font-semibold ${message.bad ? 'text-rose-700' : 'text-green-700'}`}>{message.text}</p>}
      </div>
    </section>
  );
};
