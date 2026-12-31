import React, { useEffect, useState } from 'react';
import { adminAPI } from '../../utils/api-service';
import { errorMessage } from '../../utils/api';
import { AccountsOverview, AccountBooking, bookingsFor, COMMON_KINDS, ENTRY_KINDS, EntryKind, formatAmount, KIND_GROUPS, SalaryDue, VENDOR_SERVICES } from '../../utils/accounts';
import { formatDay } from '../../utils/assets';
import { Labeled } from '../AssetFields';
import { Button } from '../common';
import { inputClass } from '../itineraries/CatalogTable';
import { HeadingField } from './HeadingField';
import { TEntryForm } from './TEntryForm';

export type EntryStart = { kind?: EntryKind; leadId?: string; assetId?: string; amount?: number; date?: string; category?: string; salaryMonth?: string; employeeId?: string; party?: string; accountId?: string; regularId?: string; regularMonth?: string };
const suggested = (kind: EntryKind, booking?: AccountBooking) => {
  if (!booking) return '';
  const amount = kind === 'supplier_payment' ? booking.owedToSuppliers : kind === 'write_off' ? booking.customerOwes : kind === 'keep_advance' ? -booking.customerOwes : 0;
  return amount > 0 ? String(amount) : '';
};

type Props = { overview: AccountsOverview; start: EntryStart; onSaved: () => void; onCancel: () => void; onSalaries: () => void };
/** First what happened, then only the fields that belong to it. */
export const EntryForm: React.FC<Props> = (props) => {
  const [start, setStart] = useState(props.start);
  if (start.kind === 'journal') return <TEntryForm overview={props.overview} onSaved={props.onSaved} onCancel={props.onCancel} onChange={() => setStart({})} />;
  if (start.kind) return <EntryFields key={start.kind} {...props} start={{ ...start, kind: start.kind }} onChange={() => setStart({})} />;
  const choice = (kind: EntryKind) => (
    <li key={kind}>
      <button type="button" className="h-full w-full rounded-lg border border-slate-300 p-3 text-left hover:border-[#FCC000] dark:border-slate-700" onClick={() => setStart({ kind })}>
        <span className="block font-semibold">{ENTRY_KINDS[kind].label}</span>{ENTRY_KINDS[kind].hint && <span className="text-slate-500">{ENTRY_KINDS[kind].hint}</span>}
      </button>
    </li>
  );
  const group = (common: boolean) => KIND_GROUPS.map(([title, kinds]) => {
    const these = kinds.filter((kind) => COMMON_KINDS.includes(kind) === common);
    return !these.length ? null : <section key={title} className="space-y-2"><h3 className="font-bold">{title}</h3><ul className="grid gap-2 sm:grid-cols-2">{these.map(choice)}</ul></section>;
  });
  return (
    <div className="max-w-4xl space-y-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">Choose the voucher</h2><Button variant="secondary" onClick={props.onCancel}>Cancel</Button></div>
      <p className="text-slate-500">For salaries, open <button type="button" className="underline" onClick={props.onSalaries}>Payroll</button>. Receipts from customers are added on the booking itself.</p>
      {group(true)}
      <details><summary className="cursor-pointer py-2 font-bold">Less common</summary><div className="space-y-5 pt-2">{group(false)}</div></details>
    </div>
  );
};

const EntryFields: React.FC<Omit<Props, 'start'> & { start: EntryStart & { kind: EntryKind }; onChange: () => void }> = ({ overview, start, onSaved, onCancel, onChange }) => {
  const accounts = overview.setup?.accounts || [];
  const [form, setForm] = useState({
    kind: start.kind, date: start.date || overview.today, amount: start.amount ? String(start.amount) : '', category: start.category || '', accountId: start.accountId || accounts[0]?.id || '', toAccountId: accounts[1]?.id || '',
    leadId: start.leadId || '', assetId: start.assetId || '', employeeId: start.employeeId || '', salaryMonth: start.salaryMonth || '', party: start.party || '', regularId: start.regularId || '', regularMonth: start.regularMonth || '', note: '', title: ''
  });
  const [salaries, setSalaries] = useState<SalaryDue[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  const bind = (name: Exclude<keyof typeof form, 'kind'>) => ({ className: inputClass, value: form[name], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set({ [name]: e.target.value }) });
  const info = ENTRY_KINDS[form.kind];
  const isSalary = form.kind === 'expense' && form.category === 'Salaries';
  const bookings = info.booking ? bookingsFor(form.kind, overview.bookings || []) : [];

  const needsName = Boolean(info.party);
  // Names used before, so one person does not end up with two ledgers.
  const forSupplier = ['supplier_payment', 'supplier_bill', 'tax_withheld'].includes(form.kind);
  const names = forSupplier ? overview.suppliers || [] : [...new Set((overview.entries || []).filter((e) => !e.cancelledAt && e.party).map((e) => e.party))].sort();

  useEffect(() => {
    if (!isSalary || !form.salaryMonth) { setSalaries([]); return undefined; }
    let active = true;
    adminAPI.getAccountSalaries(form.salaryMonth).then(({ data }) => { if (active) setSalaries(data); }).catch((failure) => { if (active) setError(errorMessage(failure, 'Could not load the salary slips.')); });
    return () => { active = false; };
  }, [isSalary, form.salaryMonth]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await adminAPI.addAccountEntry({ ...form, date: info.opening ? overview.setup!.startDate : form.date });
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Please try again.'));
      setSaving(false);
    }
  };
  const accountOptions = accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>);
  const employee = salaries.find((s) => s.employeeId === form.employeeId);

  return (
    <form onSubmit={submit} aria-label="New voucher" className="grid max-w-3xl gap-4 text-sm sm:grid-cols-2">
      {error && <p role="alert" className="text-rose-700 sm:col-span-2">{error}</p>}
      <div className="sm:col-span-2">
        <h2 className="text-lg font-bold">{info.label}</h2>
        <p className="text-slate-500">{info.hint} <button type="button" className="underline" onClick={onChange}>Choose another voucher</button></p>
      </div>
      <HeadingField entries={overview.entries} value={form.title} onChange={(title) => set({ title })} />
      {(form.kind === 'expense' || form.kind === 'bill') && <Labeled label="Expense account"><select {...bind('category')} required><option value="">Choose</option>{(overview.categories || []).map((c) => <option key={c}>{c}</option>)}</select></Labeled>}
      {form.kind === 'supplier_payment' && <Labeled label="Payment for" wide><select {...bind('category')} required><option value="">Choose</option>{VENDOR_SERVICES.map((service) => <option key={service}>{service}</option>)}</select></Labeled>}
      {isSalary && (
        <>
          <Labeled label="Salary of month"><input {...bind('salaryMonth')} type="month" max={overview.today.slice(0, 7)} required /></Labeled>
          <Labeled label="Employee">
            <select className={inputClass} value={form.employeeId} onChange={(e) => {
              const chosen = salaries.find((s) => s.employeeId === e.target.value);
              set({ employeeId: e.target.value, party: chosen?.name || '', amount: chosen && (chosen.recorded ?? chosen.netSalary) > chosen.paid ? String(Math.round(((chosen.recorded ?? chosen.netSalary) - chosen.paid) * 100) / 100) : '' });
            }}>
              <option value="">{form.salaryMonth ? 'Someone else, or all together' : 'Choose the month first'}</option>
              {salaries.map((s) => <option key={s.employeeId} value={s.employeeId}>{s.name}</option>)}
            </select>
            {employee && <span className="mt-1 block text-slate-500">Salary slip Rs {formatAmount(employee.netSalary)}{employee.paid > 0 && `, already paid Rs ${formatAmount(employee.paid)}`}</span>}
          </Labeled>
        </>
      )}
      {info.booking && (
        <Labeled label={info.booking === 'optional' ? 'Booking (optional)' : 'Booking'} wide>
          <select className={inputClass} required={info.booking === 'required'} value={form.leadId} onChange={(e) => set({ leadId: e.target.value, amount: suggested(form.kind, bookings.find((b) => b.id === e.target.value)) || form.amount })}>
            <option value="">{info.booking === 'optional' ? 'Not for one booking' : bookings.length ? 'Choose' : 'No booking fits'}</option>
            {bookings.map((b) => <option key={b.id} value={b.id}>{[b.name, b.destination, b.tripDate && formatDay(b.tripDate), b.cancelled && 'cancelled'].filter(Boolean).join(', ')}</option>)}
          </select>
        </Labeled>
      )}
      {form.kind === 'asset_purchase' && (
        <Labeled label="Asset" wide>
          <select className={inputClass} required value={form.assetId} onChange={(e) => {
            const asset = overview.gaps?.equipment.find((a) => a.id === e.target.value);
            set({ assetId: e.target.value, amount: asset?.amount ? String(asset.amount) : '', date: asset?.purchaseDate || form.date });
          }}>
            <option value="">{overview.gaps?.equipment.length ? 'Choose' : 'First add it with its price on the Assets page'}</option>
            {overview.gaps?.equipment.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Labeled>
      )}
      <Labeled label="Amount in Rs"><input {...bind('amount')} type="number" min="0.01" step="0.01" required /></Labeled>
      {!info.opening && <Labeled label="Date"><input {...bind('date')} type="date" required min={overview.setup?.startDate} max={overview.today} /></Labeled>}
      {info.cash && <Labeled label={info.cash === 'to' ? 'Received in' : form.kind === 'transfer' ? 'Transfer from' : 'Paid from'}><select {...bind('accountId')} required>{accountOptions}</select></Labeled>}
      {info.cash === 'both' && <Labeled label="Transfer to"><select {...bind('toAccountId')} required><option value="">Choose</option>{accountOptions}</select></Labeled>}
      {(!info.booking || forSupplier || form.kind === 'open_supplier_prepaid') && form.kind !== 'transfer' && !isSalary && (
        <Labeled label={info.party || (forSupplier || info.booking ? 'Which vendor? (optional)' : 'Party name (optional)')}>
          <input {...bind('party')} maxLength={160} required={needsName} list="account-names" />
          <datalist id="account-names">{names.map((name) => <option key={name} value={name} />)}</datalist>
        </Labeled>
      )}
      <Labeled label="Narration (optional)" wide><textarea {...bind('note')} rows={2} maxLength={1000} /></Labeled>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
};
