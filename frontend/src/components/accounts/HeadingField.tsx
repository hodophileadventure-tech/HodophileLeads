import React from 'react';
import { AccountEntry, usedHeadings } from '../../utils/accounts';
import { Labeled } from '../AssetFields';
import { inputClass } from '../itineraries/CatalogTable';

/** The name a voucher gets in the list and on its print. */
export const HeadingField: React.FC<{ entries?: AccountEntry[]; value: string; onChange: (value: string) => void }> = ({ entries, value, onChange }) => (
  <Labeled label="Voucher heading (optional)" wide>
    <input className={inputClass} maxLength={80} list="voucher-headings" placeholder="For example Office expense" value={value} onChange={(e) => onChange(e.target.value)} />
    <datalist id="voucher-headings">{usedHeadings(entries).map((heading) => <option key={heading} value={heading} />)}</datalist>
    <span className="mt-1 block font-normal text-slate-500">If you leave it empty, the voucher is named by its type, such as Operating expense: Rent.</span>
  </Labeled>
);
