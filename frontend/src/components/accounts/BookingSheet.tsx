import React, { useEffect, useState } from 'react';
import { BookingSheetData, saveFile } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { Button, Spinner } from '../common';
import { StatementTable } from './StatementTable';

/** The money of one booking on one sheet, to read or download. */
export const BookingSheet: React.FC<{ id: string; onBack: () => void; onOpenLead: (id: string) => void }> = ({ id, onBack, onOpenLead }) => {
  const [sheet, setSheet] = useState<BookingSheetData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    adminAPI.getBookingSheet(id).then(({ data }) => { if (active) setSheet(data); }).catch((failure) => { if (active) setError(errorMessage(failure, 'Could not load this booking.')); });
    return () => { active = false; };
  }, [id]);
  const download = async (format: 'xlsx' | 'pdf') => {
    try {
      const { data } = await adminAPI.downloadBookingSheet(id, format);
      saveFile(data, `booking-${sheet!.title.replace(/[^\p{L}\p{N}]+/gu, '-')}.${format}`);
      setError('');
    } catch {
      setError('Could not download the file. Please try again.');
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button type="button" className="underline" onClick={onBack}>All bookings</button>
        <button type="button" className="underline" onClick={() => onOpenLead(id)}>Open booking</button>
        {sheet && <><Button variant="secondary" onClick={() => download('pdf')}>PDF</Button><Button variant="secondary" onClick={() => download('xlsx')}>Excel</Button></>}
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {sheet ? <StatementTable {...sheet} /> : !error && <Spinner />}
    </div>
  );
};
