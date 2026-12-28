import React from 'react';
import type { Lead } from '../types';
import { leadsAPI } from '../utils/api-service';
import { buildLeadLifecycleUpdate, getLeadLifecycleState, getLeadLifecycleStyle, isEditableLeadLifecycleState } from '../utils/helpers';

export interface LeadStatusActions {
  /** Confirming needs the booking details, so it opens that form. */
  onConfirm: (lead: Lead) => void;
  /** Cancelling needs a reason. Without this the choice is not offered. */
  onCancel?: (lead: Lead) => void;
  onChanged: (lead: Lead) => void | Promise<void>;
}

interface Props extends LeadStatusActions {
  lead: Lead;
  pendingFollowUps: number;
  className?: string;
}

const OPTIONS = [
  ['new', 'New'], ['potential', 'Potential'], ['in_progress', 'In Progress'], ['dead', 'Dead'],
  ['confirmed', 'Confirmed'], ['spam', 'Spam'], ['cancelled', 'Cancelled']
];

export const LeadStatusSelect: React.FC<Props> = ({ lead, pendingFollowUps, onConfirm, onCancel, onChanged, className }) => {
  const [saving, setSaving] = React.useState(false);
  const state = getLeadLifecycleState(lead);

  const change = async (value: string) => {
    if (value === state) return;
    if (value === 'cancelled') return onCancel?.(lead);
    if (value === 'confirmed') return onConfirm(lead);
    if (!isEditableLeadLifecycleState(value)) return;
    if (value === 'dead' && pendingFollowUps > 0) {
      const what = pendingFollowUps === 1 ? 'Its pending follow-up' : `Its ${pendingFollowUps} pending follow-ups`;
      if (!window.confirm(`Mark ${lead.clientName || 'this lead'} as dead? ${what} will be removed.`)) return;
    }

    setSaving(true);
    try {
      const response = await leadsAPI.update(String(lead.id), buildLeadLifecycleUpdate(value, lead));
      if (value === 'dead') window.dispatchEvent(new Event('followups-updated'));
      await onChanged(response.data);
    } catch (error: any) {
      console.error('Failed to update lead status', error);
      alert(`Failed to update lead status: ${error?.response?.data?.message || error?.message || 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <select
      aria-label={`Status of ${lead.clientName || 'lead'}`}
      title="Change the status"
      className={className || `cursor-pointer rounded-full border border-black/10 py-1 pl-2.5 pr-8 text-xs font-semibold ${getLeadLifecycleStyle(lead).badge}`}
      value={state}
      disabled={saving}
      onChange={(event) => void change(event.target.value)}
    >
      {OPTIONS.filter(([value]) => value !== 'cancelled' || onCancel || state === 'cancelled').map(([value, label]) => (
        <option key={value} value={value} className="bg-white text-slate-900">{label}</option>
      ))}
    </select>
  );
};
