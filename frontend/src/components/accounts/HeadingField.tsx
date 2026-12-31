import React from 'react';
import { AccountEntry, headingChoices } from '../../utils/accounts';
import { Labeled } from '../AssetFields';
import { inputClass } from '../itineraries/CatalogTable';

/** The name a voucher gets in the list and on its print. */
export const HeadingField: React.FC<{ entries?: AccountEntry[]; value: string; onChange: (value: string) => void }> = ({ entries, value, onChange }) => (
  <Labeled label="Voucher heading (optional)" wide>
    <input className={inputClass} maxLength={80} list="voucher-headings" placeholder="For example Travel Expense XYZ" value={value} onChange={(e) => onChange(e.target.value)} />
    <datalist id="voucher-headings">{headingChoices(entries).map((heading) => <option key={heading} value={heading} />)}</datalist>
    <span className="mt-1 block font-normal text-slate-500">If you leave it empty, the voucher gets its heading by itself, such as Rent Expense, with the party name behind it.</span>
  </Labeled>
);
