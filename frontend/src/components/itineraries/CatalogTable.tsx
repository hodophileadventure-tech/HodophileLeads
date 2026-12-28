import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../common';
import { errorMessage } from '../../utils/api';

export const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800';

export type Option = { value: string; label: string };
export type Field = {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'select' | 'checkbox' | 'textarea' | 'list';
  options?: Option[];
  required?: boolean;
  initial?: unknown;
  hint?: string;
  hideInTable?: boolean;
  blankInTable?: boolean;
  showIf?: (row: any) => boolean;
};

type Api = { list: () => Promise<{ data: any[] }>; save: (data: any) => Promise<any>; remove?: (id: string) => Promise<any> };

export const FieldInput: React.FC<{ field: Field; value: any; onChange: (value: any) => void }> = ({ field, value, onChange }) => {
  if (field.type === 'checkbox') {
    return (
      <label className="flex items-center gap-2 pt-6 text-sm">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /> {field.label}
      </label>
    );
  }
  const common = { className: inputClass, required: field.required, 'aria-label': field.label };
  return (
    <label className={`block text-sm ${field.type === 'textarea' || field.type === 'list' ? 'sm:col-span-2 lg:col-span-3' : ''}`}>
      <span className="mb-1 block font-medium">{field.label}</span>
      {field.type === 'select' ? (
        <select {...common} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">{field.required ? 'Choose' : 'Any'}</option>
          {field.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : field.type === 'textarea' ? (
        <textarea {...common} rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
      ) : field.type === 'list' ? (
        <textarea {...common} rows={3} value={(value || []).join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} />
      ) : (
        <input {...common} type={field.type || 'text'} min={field.type === 'number' ? 0 : undefined} step={field.type === 'number' ? 'any' : undefined} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
      )}
      {(field.hint || field.type === 'list') && <span className="mt-1 block text-xs text-slate-500">{field.hint || 'One per line'}</span>}
    </label>
  );
};

const display = (field: Field, value: any) => {
  if (value === null || value === undefined || value === '') return field.type === 'select' && !field.blankInTable ? 'Any' : '';
  if (field.type === 'checkbox') return value ? 'Yes' : 'No';
  if (field.type === 'select') return field.options?.find((o) => o.value === value)?.label || String(value);
  if (field.type === 'list') return value.join(', ');
  return field.type === 'number' ? Number(value).toLocaleString('en-PK') : String(value);
};

export const CatalogTable: React.FC<{ noun: string; intro?: string; fields: Field[]; api: Api; onChanged?: () => void }> = ({ noun, intro, fields, api, onChanged }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [draft, setDraft] = useState<any | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setRows((await api.list()).data);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setDraft(null);
      await load();
      onChanged?.();
    } catch (error) {
      setMessage(errorMessage(error));
      setBusy(false);
    }
  };

  const startNew = () => setDraft(Object.fromEntries(fields.map((f) => [f.name, f.initial ?? (f.type === 'checkbox' ? false : f.type === 'list' ? [] : '')])));
  const columns = fields.filter((f) => !f.hideInTable);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-300">{intro}</p>
        {!draft && <Button size="sm" onClick={startNew}>Add {noun}</Button>}
      </div>
      {message && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{message}</p>}
      {draft && (
        <form className="card" onSubmit={(e) => { e.preventDefault(); void run(() => api.save(draft)); }}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {fields.filter((f) => !f.showIf || f.showIf(draft)).map((field) => (
              <FieldInput key={field.name} field={field} value={draft[field.name]} onChange={(value) => setDraft((d: any) => ({ ...d, [field.name]: value }))} />
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <Button size="sm" type="submit" loading={busy}>Save</Button>
            <Button size="sm" type="button" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b">{columns.map((f) => <th key={f.name} className="px-2 py-2 font-semibold">{f.label}</th>)}<th /></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-slate-200 dark:border-slate-700">
                {columns.map((f) => <td key={f.name} className="px-2 py-2">{display(f, row[f.name])}</td>)}
                <td className="whitespace-nowrap px-2 py-2 text-right">
                  <button type="button" className="mr-3 underline" onClick={() => { setMessage(''); setDraft(row); }}>Edit</button>
                  {api.remove && <button type="button" className="text-red-700 underline" onClick={() => { if (window.confirm(`Delete this ${noun}?`)) void run(() => api.remove!(row.id)); }}>Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!busy && rows.length === 0 && <p className="p-4 text-sm text-slate-500">Nothing here yet.</p>}
      </div>
    </div>
  );
};
