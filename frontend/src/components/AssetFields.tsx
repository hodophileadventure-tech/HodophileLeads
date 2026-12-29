import React from 'react';
import { ASSET_TYPES, CONDITION_LABELS } from '../utils/assets';

export const conditionOptions = Object.entries(CONDITION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>);

export const Labeled: React.FC<{ label: string; wide?: boolean; children: React.ReactNode }> = ({ label, wide, children }) => (
  <label className={`block text-sm ${wide ? 'sm:col-span-2' : ''}`}><span className="mb-1 block font-medium">{label}</span>{children}</label>
);

/** Suggests the usual types, and lets any other be typed. */
export const AssetTypeInput: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { more?: string[] }> = ({ more = [], ...input }) => (
  <>
    <input {...input} required maxLength={60} list="asset-types" placeholder="Laptop" />
    <datalist id="asset-types">{[...new Set([...ASSET_TYPES, ...more])].map((type) => <option key={type} value={type} />)}</datalist>
  </>
);
