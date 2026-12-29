import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { ASSET_TYPES, AssetHandover, AssetRecords, AssetStatus, byEmployee, CompanyAsset, CONDITION_LABELS, findAssets, formatDay, holderOf, STATUS_LABELS, todayInKarachi } from '../utils/assets';
import { Button, Modal, Spinner } from './common';
import { inputClass } from './itineraries/CatalogTable';

type Dialog = { kind: 'details'; asset?: CompanyAsset } | { kind: 'give' | 'back' | 'status' | 'history'; asset: CompanyAsset };

const STATUS_COLORS: Record<AssetStatus, string> = {
  available: 'bg-emerald-50 text-emerald-800', given: 'bg-sky-50 text-sky-800', repair: 'bg-orange-50 text-orange-800', lost: 'bg-rose-50 text-rose-800', retired: 'bg-slate-100 text-slate-700'
};
const StatusTag: React.FC<{ status: AssetStatus }> = ({ status }) => <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[status]}`}>{STATUS_LABELS[status]}</span>;
const FREE: AssetStatus[] = ['available', 'repair', 'lost', 'retired'];
const conditions = Object.entries(CONDITION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>);

const Labeled: React.FC<{ label: string; wide?: boolean; children: React.ReactNode }> = ({ label, wide, children }) => (
  <label className={`block text-sm ${wide ? 'sm:col-span-2' : ''}`}><span className="mb-1 block font-medium">{label}</span>{children}</label>
);

const History: React.FC<{ handovers: AssetHandover[]; title: (h: AssetHandover) => React.ReactNode }> = ({ handovers, title }) => (
  <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
    {handovers.map((h) => (
      <li key={h.id} className="py-3">
        <p className="font-medium">{title(h)}</p>
        <p>Given {formatDay(h.givenOn)}, {CONDITION_LABELS[h.givenCondition].toLowerCase()} condition{h.givenByName && `, by ${h.givenByName}`}</p>
        {h.givenNote && <p className="whitespace-pre-wrap text-slate-500">{h.givenNote}</p>}
        {h.closedOn && h.closedAs ? (
          <p>{h.closedAs === 'lost' ? 'Lost' : 'Returned'} {formatDay(h.closedOn)}{h.closedCondition && `, ${CONDITION_LABELS[h.closedCondition].toLowerCase()} condition`}
            {h.closedAs === 'repair' && ', sent for repair'}{h.closedAs === 'retired' && ', no longer used'}{h.closedByName && `, recorded by ${h.closedByName}`}</p>
        ) : <p className="text-sky-800">Still has it</p>}
        {h.closedNote && <p className="whitespace-pre-wrap text-slate-500">{h.closedNote}</p>}
      </li>
    ))}
  </ul>
);

const AssetDialog: React.FC<{ dialog: Dialog; records: AssetRecords; onClose: () => void; onSaved: (message: string) => void }> = ({ dialog, records, onClose, onSaved }) => {
  const { kind, asset } = dialog;
  const [form, setForm] = useState<Record<string, string>>((): Record<string, string> => (kind === 'details'
    ? { name: asset?.name || '', assetType: asset?.assetType || '', serialNumber: asset?.serialNumber || '', purchaseDate: asset?.purchaseDate || '', price: asset?.price == null ? '' : String(asset.price), condition: asset?.condition || 'good', notes: asset?.notes || '' }
    : { employeeId: '', date: todayInKarachi(), condition: asset?.condition || 'good', note: '', status: kind === 'status' && asset ? asset.status : 'available' }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const bind = (name: string) => ({ className: inputClass, value: form[name], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [name]: e.target.value }) });
  const holder = asset && holderOf(asset.id, records.handovers);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      if (kind === 'details' && !asset) {
        const { data } = await adminAPI.createAsset(form);
        onSaved(`${data.name} is saved. Its number is ${data.assetNumber}.`);
      } else if (kind === 'details' && asset) {
        await adminAPI.updateAsset(asset.id, form);
        onSaved(`${asset.assetNumber} is updated.`);
      } else if (kind === 'give' && asset) {
        await adminAPI.giveAsset(asset.id, form);
        onSaved(`${asset.assetNumber} is given to ${records.employees.find((e) => e.id === form.employeeId)?.name || 'the employee'}.`);
      } else if (kind === 'back' && asset) {
        await adminAPI.takeBackAsset(asset.id, form);
        onSaved(form.status === 'lost' ? `${asset.assetNumber} is marked as lost.` : `${asset.assetNumber} is returned.`);
      } else if (asset) {
        await adminAPI.setAssetStatus(asset.id, form.status);
        onSaved(`${asset.assetNumber} is updated.`);
      }
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Please try again.'));
      setSaving(false);
    }
  };

  const name = asset ? `${asset.name} (${asset.assetNumber})` : '';
  if (kind === 'history' && asset) {
    const past = records.handovers.filter((h) => h.assetId === asset.id);
    return (
      <Modal isOpen onClose={onClose} title={name} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
        {(asset.purchaseDate || asset.price !== null || asset.notes) && (
          <div className="mb-3 text-sm text-slate-600">
            {asset.purchaseDate && <p>Bought {formatDay(asset.purchaseDate)}</p>}
            {asset.price !== null && <p>Price Rs {asset.price.toLocaleString('en-PK')}</p>}
            {asset.notes && <p className="whitespace-pre-wrap">{asset.notes}</p>}
          </div>
        )}
        {past.length ? <History handovers={past} title={(h) => h.employeeName} /> : <p className="text-sm text-slate-500">Nobody has had this asset yet.</p>}
      </Modal>
    );
  }

  const titles = { details: asset ? `Edit ${name}` : 'Add an asset', give: `Give ${name}`, back: `Take back ${name}`, status: `Change status of ${name}`, history: '' };
  return (
    <Modal isOpen onClose={onClose} title={titles[kind]} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <button type="submit" form="asset-form" disabled={saving} className="btn-primary px-4 py-2 disabled:opacity-60">{saving ? 'Saving…' : 'Save'}</button>
      </>
    )}>
      <form id="asset-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {error && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{error}</p>}
        {kind === 'details' && (
          <>
            {!asset && <p className="text-sm text-slate-500 sm:col-span-2">The system gives the asset its number when you save.</p>}
            <Labeled label="Name"><input {...bind('name')} required maxLength={160} placeholder="Dell Latitude 5420" /></Labeled>
            <Labeled label="Type">
              <input {...bind('assetType')} required maxLength={60} list="asset-types" placeholder="Laptop" />
              <datalist id="asset-types">{[...new Set([...ASSET_TYPES, ...records.assets.map((a) => a.assetType)])].map((type) => <option key={type} value={type} />)}</datalist>
            </Labeled>
            <Labeled label="Serial number (optional)"><input {...bind('serialNumber')} maxLength={120} /></Labeled>
            <Labeled label="Condition"><select {...bind('condition')}>{conditions}</select></Labeled>
            <Labeled label="Purchase date (optional)"><input {...bind('purchaseDate')} type="date" max={todayInKarachi()} /></Labeled>
            <Labeled label="Price in Rs (optional)"><input {...bind('price')} type="number" min={0} step="any" /></Labeled>
            <Labeled label="Notes (optional)" wide><textarea {...bind('notes')} rows={3} maxLength={2000} /></Labeled>
          </>
        )}
        {kind === 'give' && (
          <Labeled label="Employee" wide>
            <select {...bind('employeeId')} required>
              <option value="">Choose</option>
              {records.employees.map((e) => <option key={e.id} value={e.id}>{e.name || e.email} ({e.email})</option>)}
            </select>
          </Labeled>
        )}
        {kind === 'back' && holder && <p className="text-sm sm:col-span-2">{holder.employeeName} has had it since {formatDay(holder.givenOn)}.</p>}
        {(kind === 'back' || kind === 'status') && (
          <Labeled label={kind === 'back' ? 'What happened' : 'Status'} wide={kind === 'status'}>
            <select {...bind('status')}>
              {FREE.map((status) => <option key={status} value={status}>{kind === 'back'
                ? { available: 'Returned, ready for someone else', repair: 'Returned, needs repair', retired: 'Returned, no longer used', lost: 'Lost by the employee', given: '' }[status] : STATUS_LABELS[status]}</option>)}
            </select>
          </Labeled>
        )}
        {(kind === 'give' || kind === 'back') && (
          <>
            <Labeled label="Date"><input {...bind('date')} type="date" required max={todayInKarachi()} min={kind === 'back' ? holder?.givenOn : undefined} /></Labeled>
            {!(kind === 'back' && form.status === 'lost') && <Labeled label="Condition"><select {...bind('condition')}>{conditions}</select></Labeled>}
            <Labeled label="Note (optional)" wide><textarea {...bind('note')} rows={2} maxLength={1000} placeholder={kind === 'give' ? 'With charger and bag' : ''} /></Labeled>
          </>
        )}
      </form>
    </Modal>
  );
};

/** The company's assets, who has each one, and who had it before. Admins only. */
export const AssetsPanel: React.FC = () => {
  const [records, setRecords] = useState<AssetRecords | null>(null);
  const [view, setView] = useState<'assets' | 'people'>('assets');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setRecords((await adminAPI.getAssets()).data);
      setError('');
    } catch (failure) {
      setError(errorMessage(failure, 'Could not load the assets.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const assetsById = useMemo(() => new Map((records?.assets || []).map((asset) => [asset.id, asset])), [records]);
  if (!records) return error ? <p role="alert" className="text-sm text-rose-700">{error} <button type="button" className="underline" onClick={load}>Try again</button></p> : <Spinner />;

  const found = findAssets(records, search, status);
  const term = search.trim().toLowerCase();
  const people = byEmployee(records).filter((person) => !term || person.name.toLowerCase().includes(term));
  const assetName = (h: AssetHandover) => { const asset = assetsById.get(h.assetId); return asset ? `${asset.name} (${asset.assetNumber})` : ''; };
  const link = (label: string, onClick: () => void) => <button type="button" className="mr-3 whitespace-nowrap underline" onClick={onClick}>{label}</button>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {([['assets', 'All assets'], ['people', 'By employee']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => { setView(key); setSearch(''); }}
              className={`rounded-lg border px-3 py-2 text-sm font-medium ${view === key ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-200 dark:bg-slate-200 dark:text-slate-900' : 'border-slate-300 dark:border-slate-700'}`}>{label}</button>
          ))}
        </div>
        <Button onClick={() => setDialog({ kind: 'details' })}>Add asset</Button>
      </div>
      {message && <p role="status" className="text-sm font-medium text-emerald-800 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <input type="search" aria-label="Search" className={`${inputClass} sm:max-w-sm`} value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder={view === 'assets' ? 'Search by number, name or employee' : 'Search by employee'} />
        {view === 'assets' && (
          <select aria-label="Status" className={`${inputClass} sm:max-w-xs`} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All ({records.assets.length})</option>
            {(Object.keys(STATUS_LABELS) as AssetStatus[]).map((key) => <option key={key} value={key}>{STATUS_LABELS[key]} ({records.assets.filter((a) => a.status === key).length})</option>)}
          </select>
        )}
      </div>

      {view === 'assets' && (!found.length ? <p className="text-sm text-slate-500">{records.assets.length ? 'No assets found.' : 'No assets yet. Add the first one.'}</p> : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200 dark:border-slate-700">{['Number', 'Asset', 'Condition', 'Status', 'With', ''].map((title) => <th key={title} className="py-2 pr-4">{title}</th>)}</tr></thead>
            <tbody>
              {found.map((asset) => {
                const holder = holderOf(asset.id, records.handovers);
                return (
                  <tr key={asset.id} className="border-b border-slate-100 align-top dark:border-slate-800">
                    <td className="whitespace-nowrap py-3 pr-4 font-medium">{asset.assetNumber}</td>
                    <td className="py-3 pr-4"><p className="font-medium">{asset.name}</p><p className="text-slate-500">{[asset.assetType, asset.serialNumber].filter(Boolean).join(', ')}</p></td>
                    <td className="py-3 pr-4">{CONDITION_LABELS[asset.condition]}</td>
                    <td className="py-3 pr-4"><StatusTag status={asset.status} /></td>
                    <td className="py-3 pr-4">{holder ? <><p>{holder.employeeName}</p><p className="whitespace-nowrap text-slate-500">since {formatDay(holder.givenOn)}</p></> : '—'}</td>
                    <td className="py-3">
                      {asset.status === 'available' && link('Give', () => setDialog({ kind: 'give', asset }))}
                      {asset.status === 'given' ? link('Return', () => setDialog({ kind: 'back', asset })) : link('Status', () => setDialog({ kind: 'status', asset }))}
                      {link('History', () => setDialog({ kind: 'history', asset }))}
                      {link('Edit', () => setDialog({ kind: 'details', asset }))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}

      {view === 'people' && (!people.length ? <p className="text-sm text-slate-500">No employees found.</p> : (
        <ul className="divide-y divide-slate-200 dark:divide-slate-700">
          {people.map((person) => (
            <li key={person.key} className="py-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p><span className="font-medium">{person.name}</span> <span className="text-slate-500">{person.role.replace(/_/g, ' ')}</span></p>
                {(person.now.length + person.before.length) > 0 && link(open === person.key ? 'Hide history' : 'History', () => setOpen(open === person.key ? '' : person.key))}
              </div>
              <p className={person.now.length ? '' : 'text-slate-500'}>{person.now.length ? person.now.map(assetName).join(', ') : 'Nothing now'}{person.before.length > 0 && <span className="text-slate-500">, {person.before.length} before</span>}</p>
              {open === person.key && <History handovers={[...person.now, ...person.before]} title={assetName} />}
            </li>
          ))}
        </ul>
      ))}

      {dialog && <AssetDialog key={`${dialog.kind}-${dialog.asset?.id}`} dialog={dialog} records={records} onClose={() => setDialog(null)}
        onSaved={(text) => { setDialog(null); setMessage(text); load(); }} />}
    </div>
  );
};
