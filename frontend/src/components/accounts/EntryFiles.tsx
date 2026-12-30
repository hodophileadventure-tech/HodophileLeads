import React, { useRef, useState } from 'react';
import { AccountEntry, saveFile } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';

/** The receipts of one entry and its voucher to print. */
export const EntryFiles: React.FC<{ entry: AccountEntry; onChanged: () => void }> = ({ entry, onChanged }) => {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); } catch (failure) { setError(errorMessage(failure, 'That did not work. Please try again.')); } finally { setBusy(false); } };
  const add = (file?: File) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setError('The file is larger than 5 MB.'); return; }
    act(async () => { await adminAPI.addReceipt(entry.id, file); onChanged(); });
  };
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      <button type="button" className="underline" disabled={busy} onClick={() => act(async () => saveFile((await adminAPI.getVoucher(entry.id)).data, `voucher-${entry.number}.pdf`))}>Voucher</button>
      {entry.files.map((f, i) => <button key={f.id} type="button" className="underline" title={f.name} disabled={busy} onClick={() => act(async () => saveFile((await adminAPI.getReceipt(f.id)).data, f.name))}>Receipt{entry.files.length > 1 ? ` ${i + 1}` : ''}</button>)}
      {!entry.cancelledAt && <button type="button" className="underline" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Please wait…' : 'Add receipt'}</button>}
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { add(e.target.files?.[0]); e.target.value = ''; }} />
      {error && <span role="alert" className="basis-full text-rose-700">{error}</span>}
    </div>
  );
};
