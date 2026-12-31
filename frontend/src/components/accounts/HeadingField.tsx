import React from 'react';
import { AccountEntry, headingChoices } from '../../utils/accounts';
import { Labeled } from '../AssetFields';
import { inputClass } from '../itineraries/CatalogTable';

/** The name a voucher gets in the list and on its print. */
export const HeadingField: React.FC<{ entries?: AccountEntry[]; value: string; onChange: (value: string) => void }> = ({ entries, value, onChange }) => (
  <Labeled label="Voucher heading (optional)" wide>
    <input className={inputClass} maxLength={80} list="voucher-headings" placeholder="What it is for, such as Social Media" value={value} onChange={(e) => onChange(e.target.value)} />
    <datalist id="voucher-headings">{headingChoices(entries).map((heading) => <option key={heading} value={heading} />)}</datalist>
    <span className="mt-1 block font-normal text-slate-500">The type is added by itself. An expense for Social Media is named Office Expense - Vendor Payment for Social Media. You can also leave this empty.</span>
  </Labeled>
);
