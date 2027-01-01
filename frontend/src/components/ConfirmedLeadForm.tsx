import React, { useEffect, useState } from 'react';
import { Button, Modal } from './common';
import { leadsAPI, paymentsAPI } from '../utils/api-service';
import { PaymentAccountSelect, usePaymentAccounts } from './PaymentAccountSelect';
import type { BookingTransport, BookingVoucherDetails, Lead } from '../types';
import { normalizePakistaniMobileNumber } from '../utils/bookingVoucher';

interface HotelOptionForm {
  city: string;
  hotelName: string;
  roomType: string;
  roomPrice: number;
  checkIn: string;
  checkOut: string;
  rooms: number;
  roomOccupancy: string;
  perHead: boolean;
  persons: number;
}

/** A stay booked per head keeps the persons and no rooms, a stay with rooms the other way round. */
const bookedAs = (option: HotelOptionForm) => (option.perHead
  ? { rooms: 0, perHead: true, persons: option.persons }
  : { rooms: option.rooms });

const groupSize = (lead: Lead) =>
  Number(lead.adults || 0) + Number(lead.kids || 0) + Number(lead.seniors || 0) || Number(lead.persons || 0);

const getHotelOptions = (lead: Lead): HotelOptionForm[] => {
  const options = lead.hotelOptions?.length
    ? lead.hotelOptions
    : lead.hotelInfo
      ? [lead.hotelInfo]
      : [];
  const cityFallback = lead.destinations?.length === 1
    ? lead.destinations[0]
    : !lead.destinations?.length
      ? lead.destination
      : '';
  const optionsToRender = options.length ? options : [null];

  return optionsToRender.map((option) => ({
    city: option?.city || cityFallback || '',
    hotelName: option?.hotelName || '',
    roomType: option?.roomType || '',
    roomPrice: option?.roomPrice || 0,
    checkIn: option?.checkIn || '',
    checkOut: option?.checkOut || '',
    rooms: option?.rooms || 0,
    roomOccupancy: option?.roomOccupancy || '',
    perHead: option?.perHead === true,
    persons: option?.persons || 0
  }));
};

const blankTransport = (transportName = ''): BookingTransport =>
  ({ transportName, vehicleType: '', driverName: '', driverContact: '' });

interface Props {
  lead: Lead;
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (lead: Lead) => void;
}

export const ConfirmedLeadForm: React.FC<Props> = ({ lead, isOpen, onClose, onSaved }) => {
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [hotelOptions, setHotelOptions] = useState<HotelOptionForm[]>(() => getHotelOptions(lead));
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [transports, setTransports] = useState<BookingTransport[]>(() => [blankTransport(lead.transportPreference)]);
  const [departureLocation, setDepartureLocation] = useState('');
  const [guideName, setGuideName] = useState('');
  const [guideWhatsapp, setGuideWhatsapp] = useState('');
  const [isB2b, setIsB2b] = useState(false);
  const [total, setTotal] = useState(0);
  const [advance, setAdvance] = useState(0);
  const [method, setMethod] = useState('cash');
  const accounts = usePaymentAccounts();
  const [accountId, setAccountId] = useState('');

  useEffect(() => {
    let active = true;
    setHotelOptions(getHotelOptions(lead));
    setTransports([blankTransport(lead.transportPreference)]);
    setDepartureLocation('');
    setGuideName('');
    setGuideWhatsapp('');
    setIsB2b(false);
    setValidationError(null);
    if (isOpen) {
      setLoading(true);
      void leadsAPI.getBookingConfirmationDetails(lead.id).then(({ data }) => {
        if (!active) return;
        const currentHotels = getHotelOptions(lead);
        const savedHotels = data.hotelSchedule;
        setHotelOptions(
          currentHotels.some((option) => option.hotelName)
            ? currentHotels.map((option, index) => {
                const saved = savedHotels.find((stay) =>
                  stay.hotelName === option.hotelName &&
                  stay.checkIn === option.checkIn &&
                  stay.checkOut === option.checkOut
                ) || (savedHotels.length === currentHotels.length ? savedHotels[index] : undefined);
                return saved
                  ? {
                      ...option,
                      city: option.city || saved.city,
                      rooms: option.rooms || saved.rooms,
                      roomType: option.roomType || saved.roomCategory,
                      roomOccupancy: option.roomOccupancy || saved.roomOccupancy,
                      perHead: option.perHead || (!option.rooms && saved.perHead === true),
                      persons: option.persons || saved.persons || 0
                    }
                  : option;
              })
            : savedHotels.length
              ? savedHotels.map((stay) => ({
                  city: stay.city,
                  hotelName: stay.hotelName,
                  roomType: stay.roomCategory,
                  roomPrice: 0,
                  checkIn: stay.checkIn,
                  checkOut: stay.checkOut,
                  rooms: stay.rooms,
                  roomOccupancy: stay.roomOccupancy,
                  perHead: stay.perHead === true,
                  persons: stay.persons || 0
                }))
              : currentHotels
        );
        setDepartureLocation(data.departureLocation);
        setTransports([{
          transportName: data.transportName || lead.transportPreference || '',
          vehicleType: data.vehicleType,
          driverName: data.driverName,
          driverContact: data.driverContact
        }, ...(data.extraTransports || [])]);
        setGuideName(data.guideName);
        setGuideWhatsapp(data.guideWhatsapp);
      }).catch((error: any) => {
        if (!active) return;
        const message = error?.response?.data?.message || error?.message || 'Could not load saved booking details.';
        setValidationError(`Saved booking details could not be loaded. Verify the form before confirming. ${message}`);
      }).finally(() => {
        if (active) setLoading(false);
      });
    }

    return () => {
      active = false;
    };
  }, [isOpen, lead]);

  const updateHotelOption = <K extends keyof HotelOptionForm>(
    index: number,
    key: K,
    value: HotelOptionForm[K]
  ) => {
    setHotelOptions((current) => current.map((option, optionIndex) =>
      optionIndex === index ? { ...option, [key]: value } : option
    ));
  };

  const updateTransport = (index: number, key: keyof BookingTransport, value: string) => {
    setTransports((current) => current.map((item, i) => (i === index ? { ...item, [key]: value } : item)));
  };

  const handleSave = async () => {
    setValidationError(null);

    if (isB2b) {
      if (!selectedFile) {
        setValidationError('Please upload the customer invoice before confirming this B2B lead.');
        return;
      }

      setLoading(true);
      try {
        const form = new FormData();
        form.append('file', selectedFile);
        await (leadsAPI as any).uploadConfirmation(lead.id as string, form);

        const updatePayload: Partial<Lead> = {
          leadOutcome: 'confirmed',
          status: 'booked',
          pipelineStage: 'confirmed',
          potential: false,
          ...(isB2b ? ({ isB2b: true } as any) : {})
        };

        const bookedResponse = await leadsAPI.update(lead.id as string, updatePayload);
        const finalLead = bookedResponse.data as Lead;

        let refreshedLead = finalLead;
        try {
          const refreshed = await leadsAPI.getById(lead.id as string);
          refreshedLead = refreshed.data as Lead;
        } catch {
          // ignore refresh errors
        }

        onSaved?.(refreshedLead);
        window.dispatchEvent(new Event('dashboard-refresh'));
        onClose();
      } catch (err: any) {
        console.error(err);
        const message = err?.response?.data?.message || err?.message || 'Failed to confirm B2B lead.';
        setValidationError(message);
      } finally {
        setLoading(false);
      }
      return;
    }

    const hasCompleteHotelSchedule = hotelOptions.length > 0 && hotelOptions.every((option) =>
      option.city.trim() &&
      option.hotelName.trim() &&
      option.checkIn &&
      option.checkOut &&
      new Date(option.checkOut) > new Date(option.checkIn) &&
      (option.perHead
        ? Number.isInteger(option.persons) && option.persons >= 1
        : option.roomType.trim() && Number.isInteger(option.rooms) && option.rooms >= 1 && option.roomOccupancy.trim())
    );
    if (!hasCompleteHotelSchedule) {
      setValidationError('Complete each confirmed hotel stay with its city, name, dates, room count, room category, and occupancy. For a stay booked per head, enter the number of persons instead of the rooms.');
      return;
    }

    if (!departureLocation.trim()) {
      setValidationError('Enter the departure location before confirming this lead.');
      return;
    }

    const incomplete = transports.findIndex((item) => !item.transportName.trim() || !item.vehicleType.trim());
    if (incomplete !== -1) {
      setValidationError(transports.length > 1
        ? `Enter the name and vehicle type of transport ${incomplete + 1}, or remove it.`
        : 'Enter the assigned transport name and vehicle type before confirming this lead.');
      return;
    }

    const normalizedGuideWhatsapp = normalizePakistaniMobileNumber(guideWhatsapp);
    if (!guideName.trim() || !normalizedGuideWhatsapp) {
      setValidationError('Enter the assigned tour guide and a valid Pakistani WhatsApp mobile number before confirming this lead.');
      return;
    }

    if (total > 0 && advance > 0 && accounts.length && !accountId) {
      setValidationError('Choose the bank or cash account the advance went into.');
      return;
    }

    setLoading(true);
    try {
      const validHotelOptions = hotelOptions.map((option) => ({
        city: option.city.trim(),
        hotelName: option.hotelName.trim(),
        roomType: option.roomType.trim(),
        roomPrice: option.roomPrice,
        checkIn: option.checkIn,
        checkOut: option.checkOut,
        roomOccupancy: option.roomOccupancy.trim(),
        ...bookedAs(option)
      }));
      const [mainTransport, ...extraTransports] = transports.map((item) => ({
        transportName: item.transportName.trim(),
        vehicleType: item.vehicleType.trim(),
        driverName: item.driverName.trim(),
        driverContact: item.driverContact.trim()
      }));
      const bookingDetails: BookingVoucherDetails = {
        departureLocation: departureLocation.trim(),
        ...mainTransport,
        extraTransports,
        guideName: guideName.trim(),
        guideWhatsapp: normalizedGuideWhatsapp,
        hotelSchedule: validHotelOptions.map(({ perHead, persons, ...option }) => ({
          city: option.city,
          hotelName: option.hotelName,
          checkIn: option.checkIn,
          checkOut: option.checkOut,
          rooms: option.rooms,
          roomCategory: option.roomType,
          roomOccupancy: option.roomOccupancy,
          ...(perHead ? { perHead, persons } : {})
        }))
      };

      await leadsAPI.saveBookingConfirmationDetails(lead.id, bookingDetails);
      window.dispatchEvent(new Event('booking-details-saved'));

      const updatePayload: Partial<Lead> = {
        hotelInfo: validHotelOptions[0],
        hotelOptions: validHotelOptions,
        transportPreference: [mainTransport, ...extraTransports].map((item) => item.transportName).join(', ').slice(0, 255),
        leadOutcome: 'confirmed',
        status: 'booked',
        pipelineStage: 'confirmed',
        potential: false
      };

      const bookedResponse = await leadsAPI.update(lead.id as string, updatePayload);
      const finalLead = bookedResponse.data as Lead;

      if (selectedFile) {
        try {
          const form = new FormData();
          form.append('file', selectedFile);
          await (leadsAPI as any).uploadConfirmation(lead.id as string, form);
        } catch (e) {
          console.error('File upload failed', e);
        }
      }

      if (total > 0 && advance > 0) {
        const dueDate = hotelOptions[0]?.checkIn || new Date().toISOString();
        await paymentsAPI.create({ leadId: lead.id, amount: advance, method, accountId, status: 'pending', dueDate, notes: 'Advance on confirmation' } as any);
      }

      let refreshedLead = finalLead;
      try {
        const refreshed = await leadsAPI.getById(lead.id as string);
        refreshedLead = refreshed.data as Lead;
      } catch {
        // ignore refresh errors
      }

      onSaved?.(refreshedLead);
      window.dispatchEvent(new Event('dashboard-refresh'));
      onClose();
    } catch (err: any) {
      console.error(err);
      const message = err?.response?.data?.message || err?.message || 'Failed to confirm lead. Please check hotel and transport details.';
      setValidationError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Confirm Lead - ${lead.clientName || ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={loading} onClick={handleSave}>Save & Confirm</Button>
        </>
      }
    >
      {validationError && (
        <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-red-700 dark:text-red-300 text-sm">
          {validationError}
        </div>
      )}
      <div className="space-y-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/60">
          <label className="flex items-start gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={isB2b}
              onChange={(e) => setIsB2b(e.target.checked)}
              className="mt-1 h-4 w-4"
            />
            <span>
              B2B confirmation
              <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                Leave this unchecked to require hotel and transport details. Tick it only to confirm with a customer invoice upload.
              </span>
            </span>
          </label>
        </div>

        {!isB2b && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
            Keep one entry for each confirmed hotel/date range. Remove any unselected overlapping hotel alternatives before confirming.
          </div>
        )}
        {!isB2b && hotelOptions.map((option, index) => (
          <div key={index} className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-3 mb-3">
              <p className="font-medium">Hotel Stay {index + 1}</p>
              {hotelOptions.length > 1 && (
                <button
                  type="button"
                  className="text-sm text-red-600"
                  onClick={() => setHotelOptions((prev) => prev.filter((_, i) => i !== index))}
                >
                  Remove
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div role="group" aria-label={`How hotel stay ${index + 1} is booked`} className="inline-flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600">
                {[false, true].map((perHead) => (
                  <button
                    key={String(perHead)}
                    type="button"
                    aria-pressed={option.perHead === perHead}
                    className={`px-4 py-2 text-sm ${option.perHead === perHead
                      ? 'bg-slate-200 font-semibold text-slate-900 dark:bg-slate-600 dark:text-white'
                      : 'bg-white font-medium text-slate-600 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'}`}
                    onClick={() => setHotelOptions((current) => current.map((stay, i) => (i === index && stay.perHead !== perHead
                      // A room price is not a price for one person, so it is asked again.
                      ? { ...stay, perHead, persons: stay.persons || groupSize(lead), roomPrice: 0 }
                      : stay)))}
                  >
                    {perHead ? 'Per head' : 'By rooms'}
                  </button>
                ))}
              </div>
              {option.perHead && <p className="text-xs text-slate-500 dark:text-slate-400">The hotel is booked for a number of persons, not rooms.</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">Destination / City</label>
                <input
                  className="input-field"
                  value={option.city}
                  onChange={(e) => updateHotelOption(index, 'city', e.target.value)}
                />
              </div>
              <div>
              <label className="block text-sm font-medium mb-1">Hotel Name</label>
              <input
                className="input-field"
                value={option.hotelName}
                onChange={(e) => updateHotelOption(index, 'hotelName', e.target.value)}
              />
              </div>
              <div>
              <label className="block text-sm font-medium mb-1">{option.perHead ? 'Room Type (optional)' : 'Room Type'}</label>
              <input
                className="input-field"
                value={option.roomType}
                onChange={(e) => updateHotelOption(index, 'roomType', e.target.value)}
              />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Check-in</label>
                <input
                  type="date"
                  className="input-field"
                  value={option.checkIn}
                  onChange={(e) => updateHotelOption(index, 'checkIn', e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Check-out</label>
                <input
                  type="date"
                  className="input-field"
                  value={option.checkOut}
                  onChange={(e) => updateHotelOption(index, 'checkOut', e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{option.perHead ? 'Number of Persons' : 'Number of Rooms'}</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  className="input-field"
                  value={(option.perHead ? option.persons : option.rooms) || ''}
                  onChange={(e) => updateHotelOption(index, option.perHead ? 'persons' : 'rooms', Number(e.target.value))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{option.perHead ? 'Room Sharing (optional)' : 'Room Occupancy'}</label>
                <input
                  className="input-field"
                  value={option.roomOccupancy}
                  onChange={(e) => updateHotelOption(index, 'roomOccupancy', e.target.value)}
                  placeholder={option.perHead ? 'e.g. 4 to 5 persons in a room' : 'e.g. 2 adults per room'}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{option.perHead ? 'Price (one person, per night)' : 'Room Price (one room, per night)'}</label>
                <input
                  type="number"
                  className="input-field"
                  min="0"
                  placeholder="Price agreed with the hotel"
                  value={option.roomPrice || ''}
                  onChange={(e) => updateHotelOption(index, 'roomPrice', parseFloat(e.target.value || '0'))}
                />
              </div>
            </div>
          </div>
        ))}
        {!isB2b && (
          <button
            type="button"
            className="text-sm text-slate-700 hover:text-slate-900"
            onClick={() => setHotelOptions((prev) => [...prev, {
              city: '',
              hotelName: '',
              roomType: '',
              roomPrice: 0,
              checkIn: '',
              checkOut: '',
              rooms: 0,
              roomOccupancy: '',
              perHead: false,
              persons: 0
            }])}
          >
            + Add another hotel stay
          </button>
        )}

        <div>
          <label className="block text-sm font-medium mb-1">{isB2b ? 'Customer Invoice' : 'Hotel Confirmation (optional)'}</label>
          <input
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            onChange={(e) => {
              setFileError(null);
              const f = e.target.files && e.target.files[0] ? e.target.files[0] : null;
              if (f && f.size > 5 * 1024 * 1024) {
                setSelectedFile(null);
                setFileError('File must be smaller than 5MB');
                return;
              }
              setSelectedFile(f);
            }}
            className="mt-1"
          />
          {selectedFile && (
            <div className="text-sm mt-1">
              Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(0)} KB)
              <button type="button" className="ml-3 text-red-500" onClick={() => setSelectedFile(null)}>Remove</button>
            </div>
          )}
          {fileError && <div className="text-sm text-red-500 mt-1">{fileError}</div>}
        </div>

        {!isB2b && (
          <div className="space-y-3 rounded-lg border p-3">
            <h3 className="font-medium">Departure and tour guide</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">Departure Location</label>
                <input className="input-field" value={departureLocation} onChange={(e) => setDepartureLocation(e.target.value)} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Assigned Tour Guide</label>
                <input className="input-field" value={guideName} onChange={(e) => setGuideName(e.target.value)} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Guide WhatsApp Mobile</label>
                <input
                  className="input-field"
                  value={guideWhatsapp}
                  onChange={(e) => setGuideWhatsapp(e.target.value)}
                  placeholder="03XXXXXXXXX or +923XXXXXXXXX"
                />
              </div>
            </div>
          </div>
        )}

        {!isB2b && transports.map((item, index) => (
          <div key={index} className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-medium">{transports.length > 1 ? `Transport ${index + 1}` : 'Transport'}</h3>
              {transports.length > 1 && (
                <button
                  type="button"
                  className="text-sm text-red-600"
                  aria-label={`Remove transport ${index + 1}`}
                  onClick={() => setTransports((current) => current.filter((_, i) => i !== index))}
                >
                  Remove
                </button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">Transport / Vehicle Name</label>
                <input className="input-field" value={item.transportName} onChange={(e) => updateTransport(index, 'transportName', e.target.value)} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Vehicle Type</label>
                <input className="input-field" value={item.vehicleType} onChange={(e) => updateTransport(index, 'vehicleType', e.target.value)} placeholder="e.g. 4x4 SUV, coaster" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Driver (optional)</label>
                <input className="input-field" value={item.driverName} onChange={(e) => updateTransport(index, 'driverName', e.target.value)} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Driver Contact (optional)</label>
                <input className="input-field" value={item.driverContact} onChange={(e) => updateTransport(index, 'driverContact', e.target.value)} />
              </div>
            </div>
          </div>
        ))}
        {!isB2b && (
          <button
            type="button"
            className="text-sm text-slate-700 hover:text-slate-900"
            onClick={() => setTransports((current) => [...current, blankTransport()])}
          >
            + Add another transport
          </button>
        )}

        {!isB2b && (
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1">Total</label>
              <input type="number" className="input-field" value={total} onChange={(e) => setTotal(parseFloat(e.target.value || '0'))} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Advance</label>
              <input type="number" className="input-field" value={advance} onChange={(e) => setAdvance(parseFloat(e.target.value || '0'))} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Method</label>
              <select className="input-field" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="card">Card</option>
              </select>
            </div>
            {advance > 0 && <div className="col-span-3"><PaymentAccountSelect accounts={accounts} value={accountId} onChange={setAccountId} /></div>}
          </div>
        )}
      </div>
    </Modal>
  );
};

export default ConfirmedLeadForm;
