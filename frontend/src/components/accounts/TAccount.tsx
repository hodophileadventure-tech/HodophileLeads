import React, { useState } from 'react';
import { formatAmount, TLine } from '../../utils/accounts';
import { formatDay } from '../../utils/assets';

const PAGE = 100;
/** One ledger in the shape of a T: debit on the left, credit on the right. */
export const TAccount: React.FC<{ debit: TLine[]; credit: TLine[]; total: number }> = ({ debit, credit, total }) => {
  const [shown, setShown] = useState(PAGE);
  const longest = Math.max(debit.length, credit.length);
  const side = (title: string, lines: TLine[], right: boolean) => (
    <section aria-label={title} className={`flex min-w-0 flex-col ${right ? 'mt-6 md:mt-0 md:border-l-2 md:border-slate-800 md:pl-4 md:dark:border-slate-300' : 'md:pr-4'}`}>
      <h3 className="border-b-2 border-slate-800 pb-1 font-bold dark:border-slate-300">{title}</h3>
      <ul className="flex-1 divide-y divide-slate-100 dark:divide-slate-800">
        {lines.slice(0, shown).map((line, i) => (
          <li key={i} className={`flex justify-between gap-4 py-2 ${line.date ? '' : 'font-medium'}`}>
            <span className="min-w-0 break-words">{line.date && <span className="block text-xs text-slate-500">{formatDay(line.date)}</span>}{line.text}</span>
            <span className="whitespace-nowrap tabular-nums">{formatAmount(line.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between border-y-2 border-slate-800 py-2 font-bold dark:border-slate-300"><span>Total</span><span className="tabular-nums">{formatAmount(total)}</span></p>
    </section>
  );
  return (
    <div className="space-y-3">
      <div className="grid md:grid-cols-2">{side('Debit', debit, false)}{side('Credit', credit, true)}</div>
      {longest > shown && <button type="button" className="underline" onClick={() => setShown(shown + PAGE)}>Show more ({longest - shown} left)</button>}
    </div>
  );
};
