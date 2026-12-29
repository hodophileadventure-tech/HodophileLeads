import React, { useState } from 'react';
import { adminAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { AssetClaim, CompanyAsset, CONDITION_LABELS, formatDay, sameSerial } from '../utils/assets';
import { Button } from './common';
import { inputClass } from './itineraries/CatalogTable';

/** Assets that employees say they have. Approving puts one in the list with its own number. */
export const AssetClaims: React.FC<{ claims: AssetClaim[]; assets: CompanyAsset[]; onDone: (message: string) => void }> = ({ claims, assets, onDone }) => {
  const [rejecting, setRejecting] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!claims.length) return null;

  const run = async (work: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const message = await work();
      setRejecting('');
      setReason('');
      onDone(message);
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  const approve = (claim: AssetClaim) => run(async () => {
    const { data } = await adminAPI.approveAssetClaim(claim.id);
    return `${claim.name} is approved for ${claim.employeeName}. Its number is ${data.assetNumber}.`;
  });
  const reject = (claim: AssetClaim) => run(async () => {
    await adminAPI.rejectAssetClaim(claim.id, reason);
    return `${claim.name} is rejected. ${claim.employeeName} can see your reason.`;
  });

  return (
    <section aria-label="Filled in by employees" className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
      <h2 className="font-bold">Filled in by employees, to check ({claims.length})</h2>
      {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {claims.map((claim) => {
          const twin = sameSerial(claim, assets);
          return (
            <li key={claim.id} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{claim.employeeName}: {claim.name}</p>
                  <p className="text-slate-500">{[claim.assetType, claim.serialNumber && `serial number ${claim.serialNumber}`, `${CONDITION_LABELS[claim.condition].toLowerCase()} condition`, `since ${formatDay(claim.givenOn)}`].filter(Boolean).join(', ')}</p>
                  {claim.note && <p className="whitespace-pre-wrap text-slate-500">{claim.note}</p>}
                  {twin && <p className="font-medium text-rose-700">{twin.assetNumber} ({twin.name}) in your list has the same serial number. If it is the same item, reject this and use Give on {twin.assetNumber}.</p>}
                </div>
                {rejecting !== claim.id && (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy} onClick={() => approve(claim)}>Approve</Button>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setRejecting(claim.id); setReason(''); }}>Reject</Button>
                  </div>
                )}
              </div>
              {rejecting === claim.id && (
                <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); reject(claim); }}>
                  <input autoFocus required maxLength={500} aria-label="Reason" placeholder="Reason, shown to the employee" className={`${inputClass} sm:max-w-md`} value={reason} onChange={(e) => setReason(e.target.value)} />
                  <Button size="sm" variant="danger" type="submit" disabled={busy}>Reject</Button>
                  <Button size="sm" variant="secondary" type="button" onClick={() => setRejecting('')}>Cancel</Button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
