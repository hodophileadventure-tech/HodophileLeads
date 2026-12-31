import React, { useState } from 'react';
import logo from '../../assets/voucher-logo.png';
import { formatAmount, saveFile, VoucherPage } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { formatDay } from '../../utils/assets';
import { Button, Modal } from '../common';

/** The voucher as it is printed: logo on the left, heading in the centre. */
const VoucherSheet: React.FC<{ voucher: VoucherPage }> = ({ voucher }) => (
  <div className="bg-white text-sm text-slate-900">
    <div className="grid grid-cols-[5rem_1fr] items-center gap-3 sm:grid-cols-[8rem_1fr_8rem]">
      <img src={logo} alt="Hodophile Adventures" className="w-full" />
      <div className="text-center">
        <h3 className="text-lg font-bold">{voucher.heading}</h3>
        <p>Voucher {voucher.code}, {formatDay(voucher.date)}</p>
        {voucher.cancelled && <p className="font-bold">CANCELLED</p>}
      </div>
    </div>
    {voucher.lines.length > 2 && (
      <div className="mt-6 grid grid-cols-2">
        {(['debit', 'credit'] as const).map((side) => (
          <div key={side} className={side === 'debit' ? 'border-r border-slate-700 pr-3' : 'pl-3'}>
            <p className="border-b border-slate-700 font-bold">{side === 'debit' ? 'Debit' : 'Credit'}</p>
            {voucher.lines.filter((l) => l.side === side).map((l, i) => <p key={i} className="flex justify-between gap-3 py-1"><span>{l.name}</span><span className="tabular-nums">{formatAmount(l.amount)}</span></p>)}
          </div>
        ))}
      </div>
    )}
    <dl className="mt-6">
      {voucher.rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[7rem_1fr] gap-3 border-b border-slate-200 py-2 sm:grid-cols-[10rem_1fr]">
          <dt className="text-slate-600">{label}</dt><dd className={`min-w-0 whitespace-pre-wrap break-words ${label === 'Amount' ? 'font-bold' : ''}`}>{value}</dd>
        </div>
      ))}
    </dl>
    {voucher.by && <p className="mt-4 text-slate-600">Prepared by {voucher.by}</p>}
  </div>
);

/** Look at a voucher on the page, or save it as a PDF. */
export const VoucherButtons: React.FC<{ kind: 'entries' | 'receipts'; id: string; code: string }> = ({ kind, id, code }) => {
  const [voucher, setVoucher] = useState<VoucherPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); } catch (failure) { setError(errorMessage(failure, 'Could not open the voucher. Please try again.')); } finally { setBusy(false); } };
  const download = () => act(async () => saveFile((await adminAPI.getVoucher(kind, id)).data, `voucher-${code}.pdf`));
  return (
    <>
      <button type="button" className="underline" disabled={busy} aria-label={`View voucher ${code}`} onClick={() => act(async () => setVoucher((await adminAPI.viewVoucher(kind, id)).data))}>View</button>
      <button type="button" className="underline" disabled={busy} aria-label={`Download voucher ${code}`} onClick={download}>Download</button>
      {error && <span role="alert" className="basis-full text-rose-700">{error}</span>}
      <Modal isOpen={Boolean(voucher)} onClose={() => setVoucher(null)} title={`Voucher ${code}`}
        footer={<><Button variant="secondary" onClick={() => setVoucher(null)}>Close</Button><Button disabled={busy} onClick={download}>Download PDF</Button></>}>
        {voucher && <VoucherSheet voucher={voucher} />}
      </Modal>
    </>
  );
};
