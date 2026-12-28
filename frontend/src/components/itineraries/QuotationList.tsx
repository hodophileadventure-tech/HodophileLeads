import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../utils/api';
import { itinerariesAPI, quoteRequestsAPI } from '../../utils/api-service';
import { Button } from '../common';
import { inputClass } from './CatalogTable';
import { QuoteBuilder } from './QuoteBuilder';

const statusLabel: Record<string, string> = {
  requested: 'Requested', saved: 'Draft', manager_pending: 'Draft', created: 'Ready', admin_pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected'
};
const when = (value: string) => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

const QuotationRow: React.FC<{ quote: any; onChanged: () => void; onEdit: () => void }> = ({ quote, onChanged, onEdit }) => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<any[]>([]);
  const [links, setLinks] = useState<any[]>([]);
  const [message, setMessage] = useState('');
  const [newLink, setNewLink] = useState('');
  const [busy, setBusy] = useState(false);
  const approved = Boolean(quote.approvedAt) && ['approved', 'created'].includes(quote.status);

  const loadDetails = useCallback(async () => {
    try {
      const [v, l] = await Promise.all([quoteRequestsAPI.versions(quote.id), itinerariesAPI.links.list(quote.leadId)]);
      setVersions(v.data);
      setLinks(l.data.filter((link) => link.quote_request_id === quote.id));
    } catch (e) {
      setMessage(errorMessage(e));
    }
  }, [quote.id, quote.leadId]);
  useEffect(() => { if (open) void loadDetails(); }, [open, loadDetails]);

  const run = async (action: () => Promise<any>, done: string, refreshList = false) => {
    setBusy(true);
    setMessage('');
    try {
      const response = await action();
      setMessage(response?.data?.message || done);
      if (refreshList) onChanged();
      await loadDetails();
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async () => {
    const { data } = await itinerariesAPI.generateQuotationPDF(quote.id);
    const url = URL.createObjectURL(data);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${quote.requestType}-${quote.quotationNumber || quote.id}.pdf`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <li className="border-b border-slate-200 py-3 dark:border-slate-700">
      <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><strong>{quote.quotationNumber || 'No number'}</strong> {quote.leadClientName || quote.leadPhone} <span className="text-slate-500">{quote.documentData?.destination || quote.leadDestination}</span></span>
        <span className="text-sm">{statusLabel[quote.status] || quote.status}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-3 text-sm">
          {quote.documentData?.generatorInput?.costs && <p>Costs were typed for this trip, with {quote.documentData.generatorInput.costs.markupPercent}% markup. Open Edit trip to check them.</p>}
          <div className="flex flex-wrap gap-2">
            {quote.documentData && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(downloadPdf, 'PDF downloaded.')}>PDF</Button>}
            {quote.documentData?.generatorInput && !quote.acceptedAt && <Button size="sm" variant="secondary" onClick={onEdit}>Edit trip</Button>}
            {user?.role !== 'admin' && ['saved', 'manager_pending', 'rejected'].includes(quote.status) && quote.documentData && (
              <Button size="sm" disabled={busy} onClick={() => void run(() => quoteRequestsAPI.sendForApproval(quote.id), 'Sent for approval.', true)}>Send for approval</Button>
            )}
            {user?.role === 'admin' && !approved && ['saved', 'created', 'admin_pending'].includes(quote.status) && (
              <Button size="sm" disabled={busy} onClick={() => void run(() => quote.status === 'admin_pending' ? quoteRequestsAPI.approveQuotation(quote.id) : quoteRequestsAPI.approve(quote.id), 'Approved.', true)}>Approve</Button>
            )}
            {user?.role === 'admin' && quote.status === 'admin_pending' && (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => { const reason = window.prompt('Why is it rejected?'); if (reason) void run(() => quoteRequestsAPI.reject(quote.id, reason), 'Rejected.', true); }}>Reject</Button>
            )}
            {approved && (
              <>
                <Button size="sm" disabled={busy} onClick={() => { if (window.confirm('Email this quotation to the customer?')) void run(() => quoteRequestsAPI.send(quote.id, 'email'), 'Emailed to the customer.'); }}>Email</Button>
                <Button size="sm" disabled={busy} onClick={() => { if (window.confirm('Has the customer agreed to receive this on WhatsApp?')) void run(() => quoteRequestsAPI.send(quote.id, 'whatsapp', true), 'Sent on WhatsApp.'); }}>WhatsApp</Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(async () => {
                  const { data } = await itinerariesAPI.links.create(quote.leadId, quote.id);
                  setNewLink(data.url.startsWith('http') ? data.url : `${window.location.origin}${data.url}`);
                }, 'Link created. Copy it now; it is shown only once.')}>Create customer link</Button>
              </>
            )}
          </div>
          {message && <p role="status">{message}</p>}
          {newLink && <input readOnly aria-label="Customer link" className={inputClass} value={newLink} onFocus={(e) => e.target.select()} />}
          {links.map((link) => {
            const ended = link.disabled_at || new Date(link.expires_at) < new Date();
            return (
              <p key={link.id}>
                Link from {when(link.created_at)}: {link.disabled_at ? 'disabled' : ended ? 'expired' : `works until ${when(link.expires_at)}`}.
                {link.response && ` Customer ${link.response === 'approved' ? 'approved' : `asked for a change: ${link.response_notes}`}.`}
                {!ended && <button type="button" className="ml-2 underline" onClick={() => void run(() => itinerariesAPI.links.disable(link.id), 'Link disabled.')}>Disable</button>}
              </p>
            );
          })}
          {versions.length > 0 && (
            <div>
              <p className="font-semibold">History</p>
              {versions.map((v) => (
                <p key={v.id}>Version {v.version_number}, {v.status}, by {v.created_by_name || 'unknown'} on {when(v.created_at)}
                  {v.approved_by_name ? `, approved by ${v.approved_by_name}` : ''}{v.sent_at ? `, sent by ${v.sent_channel} on ${when(v.sent_at)}` : ''}{v.change_notes ? `. ${v.change_notes}` : ''}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
};

export const QuotationList: React.FC = () => {
  const [quotes, setQuotes] = useState<any[] | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<any | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(() => {
    quoteRequestsAPI.list().then(({ data }) => setQuotes(data)).catch((e) => setMessage(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  if (editing) {
    return (
      <div className="space-y-4">
        <button type="button" className="text-sm underline" onClick={() => setEditing(null)}>Back to quotations</button>
        <QuoteBuilder quote={editing} onSaved={() => { setEditing(null); load(); }} />
      </div>
    );
  }
  const term = search.trim().toLowerCase();
  const found = (quotes || []).filter((q) => !term || [q.quotationNumber, q.leadClientName, q.leadPhone].some((v) => String(v || '').toLowerCase().includes(term)));
  return (
    <div className="space-y-3">
      <input type="search" aria-label="Search quotations" placeholder="Search by number, name or phone" className={`${inputClass} max-w-md`} value={search} onChange={(e) => setSearch(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
      {!quotes && !message && <p className="text-sm">Loading...</p>}
      {quotes && !found.length && <p className="text-sm text-slate-500">No quotations found.</p>}
      <ul>{found.slice(0, 50).map((q) => <QuotationRow key={q.id} quote={q} onChanged={load} onEdit={() => setEditing(q)} />)}</ul>
      {found.length > 50 && <p className="text-sm text-slate-500">Showing the newest 50 of {found.length}. Search to find older ones.</p>}
    </div>
  );
};
