import React, { useState } from 'react';
import { GUIDE, guideForRole, GuideTopic, searchGuide } from '../utils/guide';
import { Button } from './common';
import { inputClass } from './itineraries/CatalogTable';

/** How to use the CRM, by department. The reader's own department opens first. */
export const UserGuide: React.FC<{ role?: string; menu: Array<{ label: string; href: string }>; onOpen: (page: string) => void }> = ({ role, menu, onOpen }) => {
  const own = guideForRole(role);
  const [chosen, setChosen] = useState(own);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState('');
  const shown = search.trim() ? searchGuide(search) : GUIDE.filter((d) => d.id === chosen);

  const print = () => {
    // Only the open part of the guide, on clean paper. A hidden frame, because browsers may block a new window.
    document.getElementById('guide-print')?.remove();
    const frame = document.createElement('iframe');
    frame.id = 'guide-print';
    frame.title = 'User guide to print';
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    const page = frame.contentWindow!;
    const add = (tag: string, text: string, parent: HTMLElement = page.document.body) => { const el = page.document.createElement(tag); el.textContent = text; parent.appendChild(el); return el; };
    page.document.title = 'Hodophile CRM user guide';
    add('style', 'body{font:12pt/1.5 Arial,sans-serif;margin:2cm;color:#1f2328}h1{font-size:20pt;border-bottom:3px solid #FCC000}h2{font-size:15pt;margin-top:1.5em}h3{font-size:12pt;margin-bottom:0}ol,ul{margin-top:.3em}section{break-inside:avoid}', page.document.head);
    add('h1', 'Hodophile CRM user guide');
    shown.forEach((d) => {
      add('h2', d.name);
      add('p', d.about);
      d.topics.forEach((t) => {
        const section = add('section', '');
        add('h3', t.title, section);
        const steps = add('ol', '', section);
        t.steps.forEach((s) => add('li', s, steps));
        if (t.notes) { const notes = add('ul', '', section); t.notes.forEach((n) => add('li', n, notes)); }
      });
    });
    page.focus();
    page.print();
  };

  const topic = (t: GuideTopic) => {
    const target = menu.find((item) => item.label === t.menu);
    const isOpen = openId === t.id;
    return (
      <li key={t.id} className="border-t border-slate-200 dark:border-slate-700">
        <button type="button" aria-expanded={isOpen} className="flex w-full items-center justify-between gap-4 py-4 text-left font-semibold" onClick={() => setOpenId(isOpen ? '' : t.id)}>
          {t.title}<span aria-hidden="true" className="text-slate-400">{isOpen ? '−' : '+'}</span>
        </button>
        {isOpen && (
          <div className="max-w-3xl space-y-4 pb-6">
            <ol className="list-decimal space-y-2 pl-5 marker:font-semibold">{t.steps.map((s) => <li key={s} className="pl-1">{s}</li>)}</ol>
            {t.notes && <div className="border-l-2 border-[#FCC000] pl-4"><p className="font-semibold">Good to know</p>{t.notes.map((n) => <p key={n} className="mt-1 text-slate-600 dark:text-slate-300">{n}</p>)}</div>}
            {target && <Button size="sm" variant="secondary" onClick={() => onOpen(target.href)}>Open {target.label}</Button>}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <input type="search" aria-label="Search the guide" placeholder="Search, for example: voucher" className={`${inputClass} sm:max-w-sm`} value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button variant="secondary" onClick={print} disabled={!shown.length}>Print</Button>
      </div>
      <div className="grid gap-6 lg:grid-cols-[13rem_1fr] lg:gap-10">
        <nav aria-label="Departments" className="flex flex-wrap content-start gap-x-1 gap-y-1 text-sm lg:flex-col">
          {GUIDE.map((d) => {
            const on = !search.trim() && chosen === d.id;
            return (
              <button key={d.id} type="button" aria-current={on ? 'true' : undefined} className={`rounded px-3 py-2 text-left ${on ? 'bg-slate-100 font-semibold dark:bg-slate-800' : 'text-slate-600 hover:underline dark:text-slate-300'}`}
                onClick={() => { setChosen(d.id); setSearch(''); setOpenId(''); }}>
                {d.name}{d.id === own && own !== 'everyone' && <span className="font-normal text-slate-500"> (your part)</span>}
              </button>
            );
          })}
        </nav>
        <div className="min-w-0 space-y-8 text-sm">
          {!shown.length && <p className="text-slate-500">Nothing found. Try one other word.</p>}
          {shown.map((d) => (
            <section key={d.id} aria-label={d.name}>
              <h2 className="text-lg font-bold">{d.name}</h2>
              <p className="mb-4 mt-1 max-w-3xl text-slate-500">{d.about}</p>
              <ul className="border-b border-slate-200 dark:border-slate-700">{d.topics.map(topic)}</ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
