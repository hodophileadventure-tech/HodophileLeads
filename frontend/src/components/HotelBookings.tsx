import React, { useEffect, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import type { Lead } from '../types';
import { formatAmount, saveFile } from '../utils/accounts';
import { formatDay } from '../utils/assets';
import { errorMessage } from '../utils/api';
import { leadsAPI, type HotelBooking } from '../utils/api-service';
import { Button } from './common';

const canSend = () => typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
  && navigator.canShare({ files: [new File([''], 'booking.pdf', { type: 'application/pdf' })] });
const day = (value: string) => (value ? formatDay(value) : 'No date');

/** The hotels of a confirmed lead, each with its own PDF to send to that hotel. */
export const HotelBookings: React.FC<{ lead: Lead }> = ({ lead }) => {
  const [bookings, setBookings] = useState<HotelBooking[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    leadsAPI.getHotelBookings(lead.id)
      .then(({ data }) => { if (active) setBookings(data); })
      .catch((failure) => { if (active) setError(errorMessage(failure, 'Could not load the hotels of this booking.')); });
    return () => { active = false; };
  }, [lead]);

  const getPdf = async (booking: HotelBooking, send: boolean) => {
    setBusy(booking.key);
    setError('');
    try {
      const { data } = await leadsAPI.downloadHotelBooking(lead.id, booking.key);
      const clean = (value?: string) => (value || '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
      const name = `${['Hotel-Booking', clean(booking.hotel), clean(lead.clientName)].filter(Boolean).join('-')}.pdf`;
      if (!send) return saveFile(data, name);
      try {
        await navigator.share({ files: [new File([data], name, { type: 'application/pdf' })], title: `Hotel booking, ${booking.hotel}` });
      } catch (failure) {
        // Closing the share window is not a mistake. If the phone refuses to share, the file is saved instead.
        if ((failure as Error)?.name !== 'AbortError') saveFile(data, name);
      }
    } catch {
      setError('Could not make the PDF. Refresh the page and try again.');
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="text-lg font-bold">Hotel bookings</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Each hotel has its own PDF to send to it. The customer's phone number and the prices are not in it.</p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      {bookings?.length === 0 && <p className="mt-3 text-sm">No hotels on this booking yet. Add them with Edit Confirmation.</p>}
      <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-700">
        {(bookings || []).map((booking) => (
          <li key={booking.key} className="flex flex-wrap items-start justify-between gap-3 py-4">
            <div className="min-w-0 text-sm">
              <p className="font-semibold">{[booking.hotel, booking.city].filter(Boolean).join(', ')}</p>
              {booking.lines.map((line, index) => (
                <p key={index} className="mt-1 text-slate-600 dark:text-slate-300">
                  {day(line.checkIn)} to {day(line.checkOut)}: {line.perHead
                    ? `${line.persons || '?'} persons, per head${line.roomType ? `, ${line.roomType}` : ''}`
                    : `${line.rooms || '?'} × ${line.roomType || 'room'}`}, {line.price === null ? 'no price yet' : `PKR ${formatAmount(line.price)} ${line.perHead ? 'per person, ' : ''}per night`}
                </p>
              ))}
              <p className="mt-1">{booking.total === null ? 'Add the price with Edit Confirmation to show a total here.' : `Total PKR ${formatAmount(booking.total)}`}</p>
            </div>
            <div className="flex gap-2">
              {canSend() && <Button variant="secondary" disabled={Boolean(busy)} onClick={() => getPdf(booking, true)}><Share2 size={16} className="mr-1 inline" aria-hidden="true" />Send</Button>}
              <Button variant="primary" disabled={Boolean(busy)} onClick={() => getPdf(booking, false)}><Download size={16} className="mr-1 inline" aria-hidden="true" />{busy === booking.key ? 'Making PDF…' : 'Download PDF'}</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
