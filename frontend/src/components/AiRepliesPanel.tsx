import React, { useCallback, useEffect, useState } from 'react';
import { aiAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { AiChat, AiChatRow, chatName, INTEREST, showAmount, uncheckedPrices } from '../utils/aiReplies';
import { whatsAppChatUrl } from '../utils/itineraryImages';
import { KnowledgeView } from './ai/KnowledgeView';
import { AiSettingsView } from './ai/AiSettingsView';
import { Labeled } from './AssetFields';
import { Button } from './common';
import { inputClass } from './itineraries/CatalogTable';

/** Staff paste what a customer wrote, the AI writes a reply, and staff check it and send it from their phone. */
export const AiRepliesPanel: React.FC<{ role: string }> = ({ role }) => {
  const [view, setView] = useState('replies');
  const views = [['replies', 'Replies'], ['knowledge', 'Checked information'], ...(role === 'admin' ? [['settings', 'AI settings']] : [])];
  return (
    <div className="space-y-6 text-sm">
      <div role="tablist" aria-label="AI Replies" className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-700">
        {views.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
            className={`-mb-px border-b-2 px-3 py-2 font-medium ${view === id ? 'border-[#FCC000]' : 'border-transparent text-slate-500 dark:text-slate-400'}`}>{label}</button>
        ))}
      </div>
      {view === 'replies' && <Replies />}
      {view === 'knowledge' && <KnowledgeView canEdit={['admin', 'manager'].includes(role)} />}
      {view === 'settings' && <AiSettingsView />}
    </div>
  );
};

const Replies: React.FC = () => {
  const [notReady, setNotReady] = useState('');
  const [chats, setChats] = useState<AiChatRow[]>([]);
  const [chat, setChat] = useState<AiChat | null>(null);
  const [start, setStart] = useState({ phone: '', customerName: '' });
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('');
  const [pricesOk, setPricesOk] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const loadChats = useCallback(async () => {
    try {
      const [list, status] = await Promise.all([aiAPI.chats(), aiAPI.status()]);
      setChats(list.data);
      setNotReady(status.data.notReady);
    } catch (failure) {
      setError(errorMessage(failure, 'Could not load the chats.'));
    }
  }, []);
  useEffect(() => { loadChats(); }, [loadChats]);

  const show = (next: AiChat) => {
    setChat(next);
    setReply(next.draft?.reply || '');
    setPricesOk(false);
  };
  const run = async (name: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(name);
    setError('');
    setDone('');
    try {
      await work();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy('');
    }
  };
  const open = (id: string) => run('open', async () => { show((await aiAPI.chat(id)).data); setMessage(''); setNote(''); });
  const begin = (event: React.FormEvent) => {
    event.preventDefault();
    run('start', async () => {
      const { id } = (await aiAPI.startChat(start)).data;
      show((await aiAPI.chat(id)).data);
      setStart({ phone: '', customerName: '' });
      loadChats();
    });
  };
  const write = (again: boolean) => run('write', async () => {
    const id = chat!.id;
    try {
      show((await aiAPI.reply(id, { message: again ? '' : message, note })).data);
      setMessage('');
      setNote('');
    } catch (failure) {
      // The customer's message can be saved even when the AI failed, so it must not be pasted twice.
      const now = (await aiAPI.chat(id)).data;
      if (now.messages.length > chat!.messages.length) setMessage('');
      show(now);
      throw failure;
    } finally {
      loadChats();
    }
  });
  const send = (how: 'copy' | 'whatsapp') => {
    // The window must open during the click, or the browser blocks it.
    if (how === 'whatsapp') window.open(`${whatsAppChatUrl(chat!.phone)}?text=${encodeURIComponent(reply)}`, '_blank', 'noopener,noreferrer');
    run('send', async () => {
      if (how === 'copy') {
        try { await navigator.clipboard.writeText(reply); } catch { setError('Could not copy. Select the text and copy it yourself.'); return; }
      }
      show((await aiAPI.sent(chat!.id, reply)).data);
      setDone(how === 'copy' ? 'Copied. Paste it in WhatsApp and send it.' : 'WhatsApp is open with your reply. Press send there.');
      loadChats();
    });
  };
  const remove = () => {
    if (!window.confirm(`Delete the chat with ${chatName(chat!)}? This cannot be undone.`)) return;
    run('delete', async () => { await aiAPI.deleteChat(chat!.id); setChat(null); setReply(''); loadChats(); });
  };

  const unchecked = uncheckedPrices(chat?.draft || null);
  const checked = (chat?.draft?.prices || []).filter((price) => price.from.length);
  const waiting = chat?.messages.length && chat.messages[chat.messages.length - 1].sender === 'customer';
  const canSend = reply.trim() && !busy && (!unchecked.length || pricesOk);

  return (
    <div className="space-y-4">
      {notReady && <p role="status" className="border-l-4 border-amber-500 pl-3">{notReady}</p>}
      {error && <p role="alert" className="text-rose-700 dark:text-rose-400">{error}</p>}
      {done && <p role="status" className="font-medium text-emerald-800 dark:text-emerald-300">{done}</p>}
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <aside className={`space-y-4 ${chat ? 'hidden lg:block' : ''}`}>
          <form onSubmit={begin} className="space-y-3">
            <Labeled label="Customer number"><input className={inputClass} type="tel" maxLength={30} value={start.phone} onChange={(e) => setStart({ ...start, phone: e.target.value })} placeholder="0300 1234567" /></Labeled>
            <Labeled label="Name (optional)"><input className={inputClass} maxLength={255} value={start.customerName} onChange={(e) => setStart({ ...start, customerName: e.target.value })} /></Labeled>
            <Button type="submit" className="disabled:!opacity-50" disabled={Boolean(busy) || !(start.phone.trim() || start.customerName.trim())}>Open chat</Button>
          </form>
          <ul className="max-h-[32rem] divide-y divide-slate-200 overflow-y-auto border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {chats.map((row) => (
              <li key={row.id}>
                <button type="button" aria-current={chat?.id === row.id ? 'true' : undefined} onClick={() => open(row.id)}
                  className={`w-full px-2 py-3 text-left ${chat?.id === row.id ? 'bg-slate-100 dark:bg-slate-800' : ''}`}>
                  <span className="block font-semibold">{chatName(row)}</span>
                  <span dir="auto" className="block truncate text-slate-500 dark:text-slate-400">{row.lastMessage || 'No messages yet'}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {!chat ? <p className="hidden text-slate-500 dark:text-slate-400 lg:block">Write the customer's number to start, or choose a chat.</p> : (
          <section aria-label={`Chat with ${chatName(chat)}`} className="min-w-0 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{chatName(chat)}</h2>
                <p className="text-slate-500 dark:text-slate-400">{[chat.customerName && chat.phone, chat.leadId ? 'Saved as a lead. The AI knows the trip details.' : 'Not a lead yet'].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="flex gap-2">
                <span className="lg:hidden"><Button size="sm" variant="secondary" onClick={() => setChat(null)}>All chats</Button></span>
                <Button size="sm" variant="secondary" disabled={Boolean(busy)} onClick={remove}>Delete chat</Button>
              </div>
            </div>

            {chat.messages.length > 0 && (
              <ol className="max-h-96 space-y-3 overflow-y-auto">
                {chat.messages.map((item) => (
                  <li key={item.id} className={`max-w-[85%] ${item.sender === 'staff' ? 'ml-auto' : ''}`}>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{item.sender === 'staff' ? 'Your team' : 'Customer'}</span>
                    <p dir="auto" className={`whitespace-pre-wrap break-words rounded-lg px-3 py-2 ${item.sender === 'staff' ? 'bg-slate-200 dark:bg-slate-700' : 'border border-slate-200 dark:border-slate-700'}`}>{item.body}</p>
                  </li>
                ))}
              </ol>
            )}

            {chat.draft && (
              <div className="space-y-3 rounded-lg border border-slate-300 p-4 dark:border-slate-600">
                {chat.draft.needsHuman && <p className="border-l-4 border-rose-600 pl-3"><strong>A person should handle this.</strong> {chat.draft.humanReason}</p>}
                <Labeled label="Reply for the customer. Read it and change what you want.">
                  <textarea dir="auto" className={inputClass} rows={7} maxLength={6000} value={reply} onChange={(e) => setReply(e.target.value)} />
                </Labeled>
                {checked.map((price) => <p key={price.amount}>{showAmount(price.amount)} is from: {price.from.join(', ')}</p>)}
                {unchecked.length > 0 && (
                  <div className="border-l-4 border-amber-500 pl-3">
                    <p><strong>Check before you send:</strong> {unchecked.map((price) => showAmount(price.amount)).join(', ')} {unchecked.length > 1 ? 'are' : 'is'} not in the checked information.</p>
                    <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={pricesOk} onChange={(e) => setPricesOk(e.target.checked)} /> I checked or corrected this</label>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button className="disabled:!opacity-50" disabled={!canSend} onClick={() => send('copy')}>Copy reply</Button>
                  {whatsAppChatUrl(chat.phone) && <Button variant="secondary" disabled={!canSend} onClick={() => send('whatsapp')}>Open in WhatsApp</Button>}
                </div>
                <dl className="grid gap-x-4 gap-y-1 border-t border-slate-200 pt-3 dark:border-slate-700 sm:grid-cols-[8rem_1fr]">
                  <dt className="font-medium">Interest</dt><dd>{INTEREST[chat.draft.interest] || INTEREST.unknown}. {chat.draft.interestReason}</dd>
                  {chat.draft.stillToAsk.length > 0 && <><dt className="font-medium">Still to ask</dt><dd>{chat.draft.stillToAsk.join(', ')}</dd></>}
                </dl>
              </div>
            )}

            <form onSubmit={(e) => { e.preventDefault(); write(!message.trim()); }} className="space-y-3">
              <Labeled label={waiting ? 'Did the customer write more? Paste it here.' : "Paste the customer's message"}>
                <textarea dir="auto" className={inputClass} rows={4} maxLength={6000} value={message} onChange={(e) => setMessage(e.target.value)} />
              </Labeled>
              <Labeled label="Tell the AI something (optional)"><input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Make it shorter, or: offer the group trip" /></Labeled>
              <Button type="submit" className="disabled:!opacity-50" variant={chat.draft ? 'secondary' : 'primary'} disabled={Boolean(busy) || Boolean(notReady) || !(message.trim() || waiting)}>
                {busy === 'write' ? 'Writing…' : waiting && !message.trim() ? 'Write again' : 'Write a reply'}
              </Button>
            </form>
          </section>
        )}
      </div>
    </div>
  );
};
