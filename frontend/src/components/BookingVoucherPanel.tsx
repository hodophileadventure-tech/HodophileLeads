import React, { useCallback, useEffect, useState } from 'react';
import { leadsAPI } from '../utils/api-service';
import {
  buildGuideWhatsAppUrl,
  collectionText,
  getBookingVoucherShareMessage,
  normalizePakistaniMobileNumber,
  voucherFileName
} from '../utils/bookingVoucher';
import type {
  BookingTransport,
  BookingVoucherDetails,
  BookingVoucherHistoryItem,
  BookingVoucherHotelStay,
  BookingVoucherShareStatus,
  BookingVoucherStatus
} from '../types';

interface BookingVoucherPanelProps {
  leadId: string;
  onSaved?: () => void;
}

const emptyDetails = (): BookingVoucherDetails => ({
  departureLocation: '',
  transportName: '',
  vehicleType: '',
  driverName: '',
  driverContact: '',
  guideName: '',
  guideWhatsapp: '',
  hotelSchedule: []
});

const blankStay = (): BookingVoucherHotelStay => ({
  city: '',
  hotelName: '',
  checkIn: '',
  checkOut: '',
  rooms: 0,
  roomCategory: '',
  roomOccupancy: ''
});

const errorMessage = (error: unknown): string => {
  const response = (error as { response?: { data?: { message?: string } } }).response;
  if (response?.data?.message) return response.data.message;
  if (error instanceof Error) return error.message;
  return 'The booking voucher action failed.';
};

const formatDate = (value: string | null | undefined): string => {
  if (!value) return 'Never';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

const shareStatusLabel: Record<BookingVoucherShareStatus, string> = {
  not_shared: 'Not shared',
  share_sheet_opened: 'Native share sheet opened; manual send required',
  whatsapp_opened: 'WhatsApp opened; manual attachment and send required',
  share_cancelled: 'Share cancelled; no message was sent'
};

const inputClass = 'input-field w-full';

export const BookingVoucherPanel: React.FC<BookingVoucherPanelProps> = ({ leadId, onSaved }) => {
  const [status, setStatus] = useState<BookingVoucherStatus | null>(null);
  const [form, setForm] = useState<BookingVoucherDetails>(emptyDetails);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  /** Something was typed that is not saved yet. */
  const [changed, setChanged] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    setStatus(null);
    setForm(emptyDetails());
    setChanged(false);
    try {
      const response = await leadsAPI.getBookingVouchers(leadId);
      setStatus(response.data);
      setForm(response.data.details || emptyDetails());
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    void loadStatus();
    // The confirmation form changed the same details. Old ones left in this form would overwrite them.
    const reload = () => void loadStatus();
    window.addEventListener('booking-details-saved', reload);
    return () => window.removeEventListener('booking-details-saved', reload);
  }, [loadStatus]);

  // A payment or the lead was changed on the same page: show the new amount, and keep what is typed in the form.
  useEffect(() => {
    let current = true;
    const refresh = () => {
      leadsAPI.getBookingVouchers(leadId).then((response) => { if (current) setStatus(response.data); }).catch(() => undefined);
    };
    window.addEventListener('payments-changed', refresh);
    window.addEventListener('lead-saved', refresh);
    return () => {
      current = false;
      window.removeEventListener('payments-changed', refresh);
      window.removeEventListener('lead-saved', refresh);
    };
  }, [leadId]);

  const updateForm = <K extends keyof BookingVoucherDetails>(key: K, value: BookingVoucherDetails[K]) => {
    setChanged(true);
    setForm((current) => ({ ...current, [key]: value }));
  };

  const updateStay = <K extends keyof BookingVoucherHotelStay>(
    index: number,
    key: K,
    value: BookingVoucherHotelStay[K]
  ) => {
    setChanged(true);
    setForm((current) => ({
      ...current,
      hotelSchedule: current.hotelSchedule.map((stay, stayIndex) =>
        stayIndex === index ? { ...stay, [key]: value } : stay
      )
    }));
  };

  const extraTransports = form.extraTransports || [];
  const updateTransport = (index: number, key: keyof BookingTransport, value: string) =>
    updateForm('extraTransports', extraTransports.map((item, i) => (i === index ? { ...item, [key]: value } : item)));

  const saveForm = async () => {
    const response = await leadsAPI.saveBookingVoucherDetails(leadId, form);
    setStatus(response.data);
    setForm(response.data.details);
    setChanged(false);
    onSaved?.();
  };

  const saveDetails = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await saveForm();
      setNotice('Booking details saved.');
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const downloadBlob = (blob: Blob, fileName: string) => {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  };

  const recordShareStatus = async (
    voucherId: string,
    shareStatus: 'share_sheet_opened' | 'whatsapp_opened' | 'share_cancelled'
  ) => {
    const response = await leadsAPI.updateBookingVoucherShareStatus(leadId, voucherId, shareStatus);
    setStatus(response.data);
  };

  const sharePdf = async (
    bookingStatus: BookingVoucherStatus,
    voucher: BookingVoucherHistoryItem,
    blob: Blob
  ) => {
    const normalizedGuideNumber = normalizePakistaniMobileNumber(
      bookingStatus.details.guideWhatsapp
    );
    if (!normalizedGuideNumber) {
      setError('Enter the assigned tour guide’s valid Pakistani WhatsApp mobile number before sharing.');
      return;
    }

    const fileName = voucherFileName('guide', bookingStatus.clientName);
    const file = new File([blob], fileName, { type: 'application/pdf' });
    const message = [
      getBookingVoucherShareMessage(bookingStatus),
      `Assigned guide: ${bookingStatus.details.guideName} (${normalizedGuideNumber})`,
      `Please attach the downloaded ${fileName} and press Send manually.`
    ].join('\n');

    const openWhatsAppFallback = async () => {
      const fallbackMessage = [
        getBookingVoucherShareMessage(bookingStatus),
        `Assigned guide: ${bookingStatus.details.guideName}`,
        `PDF downloaded. Attach ${fileName} in WhatsApp and press Send.`
      ].join('\n');
      const whatsappUrl = buildGuideWhatsAppUrl(
        bookingStatus.details.guideWhatsapp,
        fallbackMessage
      );
      if (!whatsappUrl) throw new Error('The assigned guide WhatsApp number is invalid.');
      setFallbackUrl(whatsappUrl);
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      await recordShareStatus(voucher.id, 'whatsapp_opened');
      setNotice(`PDF downloaded. Attach ${fileName} in WhatsApp and press Send.`);
    };

    if (
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      try {
        await navigator.share({
          files: [file],
          title: 'Tour Guide Voucher',
          text: message
        });
        await recordShareStatus(voucher.id, 'share_sheet_opened');
        setNotice('Share sheet completed. Confirm the assigned guide as recipient and press Send manually.');
      } catch (shareError) {
        if (shareError instanceof DOMException && shareError.name === 'AbortError') {
          await recordShareStatus(voucher.id, 'share_cancelled');
          setNotice('Sharing cancelled. No message was sent.');
          return;
        }
        if ((shareError as Error)?.name === 'NotAllowedError') {
          await openWhatsAppFallback();
          return;
        }
        throw shareError;
      }
      return;
    }

    await openWhatsAppFallback();
  };

  const fetchVoucherPdf = async (voucher: BookingVoucherHistoryItem, copy: 'guide' | 'client'): Promise<Blob> => {
    const response = await leadsAPI.downloadBookingVoucher(leadId, voucher.id, copy);
    return response.data;
  };

  /** Saves the client's and the guide's PDF, and returns the guide's. */
  const downloadBoth = async (voucher: BookingVoucherHistoryItem, clientName: string): Promise<Blob> => {
    const [client, guide] = await Promise.all([fetchVoucherPdf(voucher, 'client'), fetchVoucherPdf(voucher, 'guide')]);
    downloadBlob(client, voucherFileName('client', clientName));
    // Some browsers drop the first file when two start at the same moment.
    await new Promise((done) => window.setTimeout(done, 400));
    downloadBlob(guide, voucherFileName('guide', clientName));
    setNotice('Two PDFs downloaded: one for the client and one for the guide. If you see only one, allow this site to download several files in your browser.');
    return guide;
  };

  const downloadVoucher = async (voucher: BookingVoucherHistoryItem) => {
    setActionBusy(true);
    setError('');
    setNotice('');
    try {
      await downloadBoth(voucher, status?.clientName || '');
    } catch (downloadError) {
      setError(errorMessage(downloadError));
    } finally {
      setActionBusy(false);
    }
  };

  const generateVoucher = async (shareAfterGeneration: boolean) => {
    setActionBusy(true);
    setError('');
    setNotice('');
    setFallbackUrl('');
    try {
      // The voucher is made from the saved details, so what was typed is saved first.
      if (changed) await saveForm();
      const generated = await leadsAPI.generateBookingVoucher(leadId);
      const refreshed = await leadsAPI.getBookingVouchers(leadId);
      setStatus(refreshed.data);
      setForm(refreshed.data.details);
      const voucher = refreshed.data.history.find((entry) => entry.id === generated.data.id);
      if (!voucher) throw new Error('Generated voucher was not returned in voucher history.');
      const guidePdf = await downloadBoth(voucher, refreshed.data.clientName);
      if (shareAfterGeneration) await sharePdf(refreshed.data, voucher, guidePdf);
    } catch (generateError) {
      const response = (generateError as { response?: { data?: { missing?: string[]; message?: string } } })
        .response?.data;
      if (response?.missing?.length) {
        setError(`${response.message || 'Booking is incomplete.'} ${response.missing.join(' ')}`);
      } else {
        setError(errorMessage(generateError));
      }
    } finally {
      setActionBusy(false);
    }
  };

  const shareExistingVoucher = async (voucher: BookingVoucherHistoryItem) => {
    if (!status) return;
    if (voucher.isOutdated) {
      setError('This voucher is outdated. Regenerate it before sharing.');
      return;
    }
    setActionBusy(true);
    setError('');
    setNotice('');
    setFallbackUrl('');
    try {
      const blob = await fetchVoucherPdf(voucher, 'guide');
      downloadBlob(blob, voucherFileName('guide', status.clientName));
      await sharePdf(status, voucher, blob);
    } catch (shareError) {
      setError(errorMessage(shareError));
    } finally {
      setActionBusy(false);
    }
  };

  const latestVoucher = status?.latestVoucher || null;
  const guideNumber = status ? normalizePakistaniMobileNumber(status.details.guideWhatsapp) : null;
  // With unsaved changes the button saves first, and then says what is still missing.
  const canGenerate = Boolean(status && (status.eligibility.eligible || changed)) && !saving && !actionBusy;
  const needsNewVoucher = Boolean(latestVoucher && (latestVoucher.isOutdated || changed));
  const fieldLabel = 'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300';

  if (loading) {
    return (
      <section className="rounded-2xl border border-slate-200 dark:border-slate-700 p-5">
        <h3 className="text-lg font-bold">BOOKING VOUCHER</h3>
        <p className="mt-2 text-sm text-slate-500">Loading voucher status…</p>
      </section>
    );
  }

  // Shown next to the buttons, because the top of this long form is out of view there.
  const messages = (
    <>
      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800 dark:bg-green-950 dark:text-green-200">
          {notice}
        </div>
      )}
      {fallbackUrl && (
        <a
          href={fallbackUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex text-sm font-semibold text-blue-700 underline dark:text-blue-300"
        >
          WhatsApp did not open? Open the prepared guide message
        </a>
      )}
    </>
  );

  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold tracking-wide">BOOKING VOUCHER</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Makes two PDFs, one for the client and one for the tour guide. WhatsApp sharing sends the guide's PDF.
          </p>
        </div>
        <div className={`rounded-full px-3 py-1 text-sm font-semibold ${
          status?.eligibility.eligible
            ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
            : 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200'
        }`}>
          {status?.eligibility.eligible ? 'Ready to generate' : 'Incomplete booking'}
        </div>
      </div>

      <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800 sm:grid-cols-2">
        <p><span className="font-semibold">Last generated:</span> {formatDate(latestVoucher?.generatedAt)}</p>
        <p><span className="font-semibold">PDFs:</span> {latestVoucher ? 'Client voucher and guide voucher' : 'Not generated'}</p>
        <p><span className="font-semibold">Assigned tour guide:</span> {status?.details.guideName || 'Not assigned'}</p>
        <p>
          <span className="font-semibold">Guide WhatsApp:</span>{' '}
          {status?.details.guideWhatsapp || 'Not provided'}
          {status?.details.guideWhatsapp && !guideNumber && (
            <span className="ml-2 text-rose-700 dark:text-rose-300">(invalid Pakistani mobile number)</span>
          )}
        </p>
        <p>
          <span className="font-semibold">Sharing status:</span>{' '}
          {latestVoucher ? shareStatusLabel[latestVoucher.shareStatus] : 'Not shared'}
        </p>
        <p><span className="font-semibold">Booking reference:</span> {status?.bookingReference || 'Not provided'}</p>
        {status && (
          <div className="border-t border-slate-200 pt-3 dark:border-slate-700 sm:col-span-2">
            <p className="text-base font-semibold">Guide collects from client: {collectionText(status.collection.toCollect)}</p>
            {status.collection.price !== null && (
              <p className="mt-1 text-slate-600 dark:text-slate-400">
                Price PKR {status.collection.price.toLocaleString('en-US')}, less PKR {status.collection.received.toLocaleString('en-US')} in confirmed payments.
              </p>
            )}
            {status.collection.unconfirmed > 0 && (
              <p className="mt-1 font-semibold text-rose-700 dark:text-rose-300">
                PKR {status.collection.unconfirmed.toLocaleString('en-US')} is recorded but not confirmed, so the guide would collect it again. If you have received it, press Confirm on that payment.
              </p>
            )}
          </div>
        )}
      </div>

      {!status?.eligibility.eligible && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
          <h4 className="font-semibold text-amber-900 dark:text-amber-200">Complete these requirements</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900 dark:text-amber-100">
            {status?.eligibility.missing.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        </div>
      )}
      {!guideNumber && (
        <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          WhatsApp sharing is disabled until the assigned tour guide’s valid Pakistani mobile number is saved.
        </p>
      )}

      <form onSubmit={saveDetails} className="space-y-5">
        <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          Hotel names, dates, room categories and transport saved during lead confirmation are prefilled here.
          Complete only details that are not already stored on the lead. Saving complete details also syncs availability and assigns a booking reference.
        </p>
        <div>
          <h4 className="mb-3 font-semibold">Departure, transport and assignment</h4>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label>
              <span className={fieldLabel}>Departure location</span>
              <input className={inputClass} value={form.departureLocation} onChange={(event) => updateForm('departureLocation', event.target.value)} />
            </label>
            <label>
              <span className={fieldLabel}>Transport / vehicle name</span>
              <input className={inputClass} value={form.transportName} onChange={(event) => updateForm('transportName', event.target.value)} />
            </label>
            <label>
              <span className={fieldLabel}>Vehicle type</span>
              <input className={inputClass} value={form.vehicleType} onChange={(event) => updateForm('vehicleType', event.target.value)} />
            </label>
            <label>
              <span className={fieldLabel}>Driver (optional)</span>
              <input className={inputClass} value={form.driverName} onChange={(event) => updateForm('driverName', event.target.value)} />
            </label>
            <label>
              <span className={fieldLabel}>Driver contact (optional)</span>
              <input className={inputClass} value={form.driverContact} onChange={(event) => updateForm('driverContact', event.target.value)} />
            </label>
            <label>
              <span className={fieldLabel}>Assigned tour guide</span>
              <input className={inputClass} value={form.guideName} onChange={(event) => updateForm('guideName', event.target.value)} />
            </label>
            <label>
              <span className={fieldLabel}>Guide WhatsApp mobile</span>
              <input
                className={inputClass}
                value={form.guideWhatsapp}
                onChange={(event) => updateForm('guideWhatsapp', event.target.value)}
                placeholder="03XXXXXXXXX or +923XXXXXXXXX"
              />
            </label>
          </div>
          {extraTransports.map((item, index) => (
            <fieldset key={`transport-${index}`} className="mt-3 grid gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700 sm:grid-cols-2 lg:grid-cols-4">
              <legend className="px-1 text-sm font-semibold">Transport {index + 2}</legend>
                <label>
                  <span className={fieldLabel}>Transport / vehicle name</span>
                  <input className={inputClass} value={item.transportName} onChange={(event) => updateTransport(index, 'transportName', event.target.value)} />
                </label>
                <label>
                  <span className={fieldLabel}>Vehicle type</span>
                  <input className={inputClass} value={item.vehicleType} onChange={(event) => updateTransport(index, 'vehicleType', event.target.value)} />
                </label>
                <label>
                  <span className={fieldLabel}>Driver (optional)</span>
                  <input className={inputClass} value={item.driverName} onChange={(event) => updateTransport(index, 'driverName', event.target.value)} />
                </label>
                <label>
                  <span className={fieldLabel}>Driver contact (optional)</span>
                  <input className={inputClass} value={item.driverContact} onChange={(event) => updateTransport(index, 'driverContact', event.target.value)} />
                </label>
              <div>
                <button
                  type="button"
                  className="rounded-lg border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-700 dark:border-rose-800 dark:text-rose-300"
                  onClick={() => updateForm('extraTransports', extraTransports.filter((_, i) => i !== index))}
                >
                  Remove transport
                </button>
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600"
            onClick={() => updateForm('extraTransports', [...extraTransports, { transportName: '', vehicleType: '', driverName: '', driverContact: '' }])}
          >
            Add another transport
          </button>
        </div>

        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-semibold">Hotel accommodation schedule</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter confirmed stays only. Each stay needs its rooms, category and occupancy, or the number of persons when it is booked per head.
              </p>
            </div>
            <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600" onClick={() => updateForm('hotelSchedule', [...form.hotelSchedule, blankStay()])}>
              Add hotel stay
            </button>
          </div>
          {form.hotelSchedule.length === 0 ? (
            <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              No hotel stays added yet. Hotel options from the lead are not treated as confirmed stays.
            </p>
          ) : (
            <div className="space-y-3">
              {form.hotelSchedule.map((stay, index) => (
                <fieldset key={`hotel-stay-${index}`} className="grid gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700 sm:grid-cols-2 lg:grid-cols-4">
                  <legend className="px-1 text-sm font-semibold">Stay {index + 1}</legend>
                  <label>
                    <span className={fieldLabel}>Destination / city</span>
                    <input className={inputClass} value={stay.city} onChange={(event) => updateStay(index, 'city', event.target.value)} />
                  </label>
                  <label>
                    <span className={fieldLabel}>Hotel name</span>
                    <input className={inputClass} value={stay.hotelName} onChange={(event) => updateStay(index, 'hotelName', event.target.value)} />
                  </label>
                  <label>
                    <span className={fieldLabel}>Check-in</span>
                    <input className={inputClass} type="date" value={stay.checkIn} onChange={(event) => updateStay(index, 'checkIn', event.target.value)} />
                  </label>
                  <label>
                    <span className={fieldLabel}>Check-out</span>
                    <input className={inputClass} type="date" value={stay.checkOut} onChange={(event) => updateStay(index, 'checkOut', event.target.value)} />
                  </label>
                  {stay.perHead ? (
                    <label>
                      <span className={fieldLabel}>Number of persons (per head)</span>
                      <input className={inputClass} type="number" min="1" value={stay.persons || ''} onChange={(event) => updateStay(index, 'persons', Number(event.target.value))} />
                    </label>
                  ) : (
                    <label>
                      <span className={fieldLabel}>Number of rooms</span>
                      <input className={inputClass} type="number" min="1" value={stay.rooms || ''} onChange={(event) => updateStay(index, 'rooms', Number(event.target.value))} />
                    </label>
                  )}
                  <label>
                    <span className={fieldLabel}>Room category</span>
                    <input className={inputClass} value={stay.roomCategory} onChange={(event) => updateStay(index, 'roomCategory', event.target.value)} />
                  </label>
                  <label>
                    <span className={fieldLabel}>Room occupancy</span>
                    <input className={inputClass} value={stay.roomOccupancy} onChange={(event) => updateStay(index, 'roomOccupancy', event.target.value)} placeholder="e.g. 2 adults" />
                  </label>
                  <div className="flex items-end">
                    <button
                      type="button"
                      className="rounded-lg border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-700 dark:border-rose-800 dark:text-rose-300"
                      onClick={() => updateForm('hotelSchedule', form.hotelSchedule.filter((_, stayIndex) => stayIndex !== index))}
                    >
                      Remove stay
                    </button>
                  </div>
                </fieldset>
              ))}
            </div>
          )}
        </div>

        {messages}
        {changed && !saving && !actionBusy && (
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
            You have changes that are not saved yet. Press Save booking details. The Generate buttons save them too.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving || actionBusy} className="rounded-lg border-2 border-slate-700 bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-900 disabled:opacity-50 dark:border-slate-400">
            {saving ? 'Saving…' : 'Save booking details'}
          </button>
          <button type="button" disabled={!canGenerate} onClick={() => void generateVoucher(false)} className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
            Generate Booking Voucher
          </button>
          <button type="button" disabled={!canGenerate || !guideNumber} onClick={() => void generateVoucher(true)} className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
            Generate &amp; Share Booking Voucher
          </button>
          {latestVoucher && (
            <>
              <button
                type="button"
                disabled={actionBusy || (needsNewVoucher && !canGenerate)}
                onClick={() => needsNewVoucher
                  ? void generateVoucher(false)
                  : void downloadVoucher(latestVoucher)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600"
              >
                {needsNewVoucher ? 'Generate updated voucher PDFs' : 'Download client and guide PDFs'}
              </button>
              <button type="button" disabled={actionBusy || !guideNumber || needsNewVoucher} onClick={() => void shareExistingVoucher(latestVoucher)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600">
                Share via WhatsApp
              </button>
              <button type="button" disabled={!canGenerate} onClick={() => void generateVoucher(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600">
                Regenerate Voucher
              </button>
            </>
          )}
          <button type="button" disabled={loading || actionBusy} onClick={() => void loadStatus()} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600">
            Refresh status
          </button>
        </div>
      </form>

      {status && status.history.length > 0 && (
        <div>
          <h4 className="mb-3 font-semibold">Voucher history</h4>
          <div className="space-y-2">
            {status.history.map((voucher) => (
              <div key={voucher.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
                <div>
                  <p className="font-semibold">
                    Version {voucher.version}
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${
                      voucher.isOutdated
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200'
                        : 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                    }`}>
                      {voucher.isOutdated ? 'Outdated' : 'Current data'}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Generated {formatDate(voucher.generatedAt)}
                    {voucher.generatedByName ? ` by ${voucher.generatedByName}` : ''}
                    {' · '}{shareStatusLabel[voucher.shareStatus]}
                    {' · '}Voucher ID: {voucher.id}
                    {' · '}Data version: {voucher.bookingDataVersion.slice(0, 12)}
                  </p>
                </div>
                <button type="button" disabled={actionBusy} onClick={() => void downloadVoucher(voucher)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-50 dark:border-slate-600">
                  Download version
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
