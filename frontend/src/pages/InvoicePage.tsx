import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { quoteRequestsAPI } from '../utils/api-service';
import type { QuoteRequest } from '../types';
import { invoiceRows, partyLabel, partySize, payingPersons, rowAmount, type InvoiceRow as Row } from '../utils/invoiceForm';
import watermarkImage from '../assets/invoice-watermark.jpg';
// Prefer a bundled asset inside the project so the logo works in all environments.
// Place your image at `frontend/src/assets/hodophile-logo.jpeg` (or .png) and it'll be used.
// Prefer loading the logo from the public `assets/` folder so builds don't fail
// if a project-local image wasn't added. Place the image at `frontend/public/assets/hodophile-logo.jpeg`.
// Prefer the PNG (removebg) if present; fallback to JPEG is handled by the browser cache/fetch.
const hodophileLogoPath = '/assets/hodophile-logo.png';
import invoiceLogoImage from '../assets/invoice-logo.png';
import invoiceHeadingImage from '../assets/INVOICE.png';
import govtLogo from '../assets/logos/pakistan-govt-logo-png_seeklogo-190628-removebg-preview.png';
import nadraLogo from '../assets/logos/NADRA_logo-removebg-preview.png';
import patoLogo from '../assets/logos/images__1_-removebg-preview.png';
import fbrLogo from '../assets/logos/images-removebg-preview.png';
import './InvoicePage.css';

const defaultFooterNotes = [
  'Detailed Itinerary already shared with you via provided WhatsApp number. ONLY ONE JEEP ride includes in package.',
  'NOTE: ONLY ONE JEEP ride includes in package, other than pay yourself.',
  'You are requested to read and follow our TERMS & CONDITIONS as mentioned in detailed trip itinerary.',
  'Please cooperate with your Driver cum Guide.',
];

type InvoicePageProps = {
  /** The agent's request this invoice is for. Without one it can be downloaded, but not saved. */
  request?: QuoteRequest;
  onSaved?: () => void;
};

const A4_WIDTH = 794;
// The sample number that older invoices were saved with.
const SAMPLE_NUMBER = 'INV-000142';

export const InvoicePage: React.FC<InvoicePageProps> = ({ request, onSaved }) => {
  // A saved invoice opens as it was saved; a new one starts from the lead.
  const saved = request?.documentData || {};
  const today = new Date().toISOString().split('T')[0];
  const [date, setDate] = useState<string>(saved.date || today);
  const [travelDate, setTravelDate] = useState<string>(String(saved.travelDate || request?.leadTravelDates?.from || today).slice(0, 10));
  // Everyone who travels. The invoice shows only those who pay; those who go free (FOC) stay in our records.
  const savedFree = Number(saved.focPersons) || 0;
  const [travelling, setTravelling] = useState<string>(String(savedFree ? Number(saved.persons || 0) + savedFree : saved.persons || partySize(request) || ''));
  const [free, setFree] = useState<string>(savedFree ? String(savedFree) : '');
  const persons = payingPersons(travelling, free);
  const [destination, setDestination] = useState<string>(saved.destination || request?.leadDestinations?.join(', ') || request?.leadDestination || '');
  const savedNumber: string = saved.invoiceNumber && saved.invoiceNumber !== SAMPLE_NUMBER ? saved.invoiceNumber : '';
  const defaultInvoiceNumber = (value: string) => {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '0000001101';
    const yy = String(parsed.getFullYear()).slice(-2);
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    return `${yy}${mm}${dd}1101`;
  };

  const fetchNextInvoiceNumber = async (dateString: string): Promise<string> => {
    try {
      const response = await quoteRequestsAPI.getNextQuotationNumber(dateString);
      // Invoices keep their own style: the date, then the running number.
      return defaultInvoiceNumber(dateString).slice(0, 6) + response.data.quotationNumber.replace(/\D/g, '');
    } catch (error) {
      console.error('Failed to fetch next invoice number:', error);
      return defaultInvoiceNumber(dateString);
    }
  };

  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => savedNumber || defaultInvoiceNumber(date));

  const [customerName, setCustomerName] = useState<string>(saved.customerName || request?.leadClientName || '');
  const [number, setNumber] = useState<string>(saved.phone || request?.leadPhone || '');
  const [city, setCity] = useState<string>(saved.city || '');
  const [rows, setRows] = useState<Row[]>(() => invoiceRows(saved.tableRows, saved.persons));
  const [discount, setDiscount] = useState<string>(saved.discount || '');
  const [advance, setAdvance] = useState<string>(saved.advanceAmount || '');
  const [notes, setNotes] = useState<string>((Array.isArray(saved.footerNotes) ? saved.footerNotes : defaultFooterNotes).join('\n'));
  const footerNotes = useMemo(() => notes.split('\n').map((note) => note.trim()).filter(Boolean), [notes]);
  const [message, setMessage] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const previewDocRef = useRef<HTMLDivElement | null>(null);
  const [previewSize, setPreviewSize] = useState({ scale: 0.5, height: 560 });

  // The preview is the real A4 page, made smaller to fit its column.
  useLayoutEffect(() => {
    const box = previewBoxRef.current;
    const page = previewDocRef.current;
    if (!box || !page) return;
    const fit = () => {
      const scale = Math.min(1, box.clientWidth / A4_WIDTH);
      setPreviewSize({ scale, height: page.offsetHeight * scale });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    observer.observe(page);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (savedNumber) return;
    let active = true;
    const loadInvoiceNumber = async () => {
      const nextNumber = await fetchNextInvoiceNumber(date);
      if (active) {
        setInvoiceNumber(nextNumber);
      }
    };
    loadInvoiceNumber();
    return () => {
      active = false;
    };
  }, [date, savedNumber]);

  const parseNumber = (v: string) => {
    const n = Number(String(v).replace(/[^0-9.]/g, ''));
    return Number.isNaN(n) ? 0 : n;
  };

  const updateRow = (id: string, field: keyof Omit<Row, 'id'>, value: string) => {
    setRows((current) => current.map((r) => {
      if (r.id !== id) return r;
      const next = { ...r, [field]: value };
      return field === 'price' || field === 'persons' ? { ...next, amount: rowAmount(next, persons) } : next;
    }));
  };

  const updateParty = (everyone: string, freeOfCharge: string) => {
    setTravelling(everyone);
    setFree(freeOfCharge);
    setRows((current) => current.map((r) => ({ ...r, amount: rowAmount(r, payingPersons(everyone, freeOfCharge)) })));
  };

  const addRow = () =>
    setRows((c) => [...c, { id: crypto.randomUUID(), particulars: '', persons: '', price: '', amount: '' }]);
  const removeRow = (id: string) => setRows((c) => c.filter((r) => r.id !== id));

  const subtotal = useMemo(() => rows.reduce((s, r) => s + parseNumber(r.amount), 0), [rows]);
  const discountValue = useMemo(() => Math.round((subtotal * parseNumber(discount)) / 100), [subtotal, discount]);
  const totalDue = useMemo(() => subtotal - discountValue, [subtotal, discountValue]);
  const balance = useMemo(() => Math.max(totalDue - parseNumber(advance), 0), [totalDue, advance]);

  const previewRows = useMemo(() => {
    const filled = [...rows];
    while (filled.length < 6) {
      filled.push({ id: crypto.randomUUID(), particulars: '', persons: '', price: '', amount: '' });
    }
    return filled;
  }, [rows]);

  const formattedDate = useMemo(() => {
    const parsed = new Date(date);
    return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString('en-GB');
  }, [date]);

  const formattedTravelDate = useMemo(() => {
    const parsed = new Date(travelDate);
    return Number.isNaN(parsed.getTime())
      ? travelDate
      : parsed.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  }, [travelDate]);

  const downloadJPEG = async () => {
    const target = previewDocRef.current;
    if (!target) return;
    try {
      // Clone the preview into an off-screen wrapper and capture the clone.
      // This prevents @media print rules or mm-based widths from changing layout during capture.
      const previousStyle = target.getAttribute('style') || '';
      const el = target as HTMLElement;
      const pixelWidth = el.offsetWidth || A4_WIDTH;

      const wrapper = document.createElement('div');
      wrapper.style.position = 'fixed';
      wrapper.style.left = '-10000px';
      wrapper.style.top = '0';
      wrapper.style.width = `${pixelWidth}px`;
      wrapper.style.height = 'auto';
      wrapper.style.overflow = 'visible';
      wrapper.style.pointerEvents = 'none';
      wrapper.style.display = 'block';
      wrapper.style.opacity = '0';
      wrapper.style.zIndex = '-1';
      document.body.appendChild(wrapper);

      const clone = el.cloneNode(true) as HTMLElement;
      // enforce pixel width and key overrides before appending so layout is stable
      clone.style.boxSizing = 'border-box';
      clone.style.width = '100%';
      clone.style.minWidth = `${pixelWidth}px`;
      clone.style.maxWidth = `${pixelWidth}px`;
      clone.style.height = 'auto';
      clone.style.minHeight = '297mm';
      clone.style.maxHeight = 'none';
      clone.style.overflow = 'visible';
      clone.style.padding = getComputedStyle(el).padding || '0mm 14mm 6mm';
      clone.style.transform = 'none';
      clone.style.boxShadow = 'none';
      clone.style.background = '#ffffff';
      clone.style.display = 'block';
      wrapper.appendChild(clone);

      // Wait for images in the clone to load
      const imgs = Array.from(clone.querySelectorAll('img')) as HTMLImageElement[];
      await Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete) return resolve();
              img.onload = img.onerror = () => resolve();
            })
        )
      );

      // allow layout to settle
      await new Promise((r) => setTimeout(r, 150));

      // Wait for webfonts to be ready to avoid font-driven reflow differences
      try {
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
      } catch (e) {
        // ignore if fonts API not available
      }

      // Inline basic font properties from the source so text metrics match preview
      try {
        const srcStyle = window.getComputedStyle(el);
        clone.style.fontFamily = srcStyle.fontFamily || '';
        clone.style.fontSize = srcStyle.fontSize || '';
        clone.style.lineHeight = srcStyle.lineHeight || '';
        clone.style.letterSpacing = srcStyle.letterSpacing || '';
      } catch (e) {
        // ignore
      }

      const width = clone.scrollWidth;
      const height = clone.scrollHeight;
      const canvas = await html2canvas(clone, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        allowTaint: true,
        width,
        height,
        windowWidth: width,
        windowHeight: height,
      });

      try {
        document.body.removeChild(wrapper);
      } catch (e) {
        // ignore
      }

      // restore inline style if any
      try {
        target.setAttribute('style', previousStyle);
      } catch (e) {
        // ignore
      }

      const data = canvas.toDataURL('image/jpeg', 0.95);
      const link = document.createElement('a');
      link.href = data;
      link.download = `Invoice-${customerName || 'Invoice'}.jpeg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Failed to generate JPEG', err);
      setMessage('The picture could not be made. Please try again.');
    }
  };

  const saveInvoice = async () => {
    if (!request) return;
    if (!customerName.trim()) return setMessage('Write the customer name first.');
    if (parseNumber(free) && !parseNumber(persons)) return setMessage('The free persons must be fewer than the persons travelling.');
    if (!subtotal) return setMessage('Add at least one item with a price first.');

    setMessage('');
    setSaving(true);
    try {
      const invoiceData = {
        invoiceNumber,
        date,
        travelDate,
        destination,
        persons,
        focPersons: parseNumber(free),
        // Without this, other pages would show the size of the whole group on the invoice.
        personsLabel: parseNumber(free) ? `${persons} persons` : '',
        customerName,
        phone: number,
        city,
        discount,
        advanceAmount: advance,
        subtotal: String(subtotal),
        discountValue: String(discountValue),
        totalDue: String(totalDue),
        balanceDue: String(balance),
        tableRows: rows.map((row) => ({ ...row, persons: row.persons || (row.price ? persons : '') })),
        packageIncludes: rows.map((row) => row.particulars).filter(Boolean),
        packageName: destination,
        packageDescription: destination,
        footerNotes,
        amount: String(totalDue),
      };

      const response = await quoteRequestsAPI.save(request.id, { ...request.documentData, ...invoiceData, requestType: request.requestType });
      if (response.data?.lead) {
        window.dispatchEvent(new CustomEvent('lead-payment-pricing-updated', {
          detail: { leadId: request.leadId || response.data.lead.id || null, lead: response.data.lead }
        }));
      }
      window.dispatchEvent(new CustomEvent('quote-request-saved', { detail: { leadId: request.leadId || null, lead: response.data?.lead || null } }));
      onSaved?.();
      alert('Invoice saved successfully.');
    } catch (error: any) {
      console.error('Failed to save invoice:', error);
      setMessage(error?.response?.data?.message || 'The invoice was not saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const money = (value: number) => value.toLocaleString('en-US');
  const agentNotes = [
    ['Special requests', request?.leadSpecialRequests],
    ['Agent remarks', request?.leadAgentRemarks],
    ['Lead notes', request?.leadRemarks],
  ].filter(([, text]) => text);
  const leadFacts = [
    request?.requestedByName && `Requested by ${request.requestedByName}`,
    partyLabel(request),
    request?.leadTravelDates?.to && `Returns ${new Date(request.leadTravelDates.to).toLocaleDateString('en-GB')}`,
    Number(request?.leadBudget) > 0 && `Budget Rs. ${money(Number(request?.leadBudget))}`,
    request?.leadTourType,
    request?.leadIslamabadStay && `Islamabad stay: ${request.leadIslamabadStay}`,
  ].filter(Boolean);

  return (
    <div className="invoice-editor">
      <section className="invoice-form">
        {request && (leadFacts.length > 0 || agentNotes.length > 0) && (
          <div className="invoice-lead">
            <p>{leadFacts.join('  ·  ')}</p>
            {agentNotes.map(([label, text]) => <p key={label}><strong>{label}:</strong> {text}</p>)}
          </div>
        )}

        <fieldset>
          <legend>Customer</legend>
          <div className="invoice-fields">
            <label className="wide">Name<input value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></label>
            <label>Phone<input value={number} onChange={(e) => setNumber(e.target.value)} /></label>
            <label>City<input value={city} onChange={(e) => setCity(e.target.value)} /></label>
          </div>
        </fieldset>

        <fieldset>
          <legend>Trip</legend>
          <div className="invoice-fields">
            <label className="wide">Destination<input value={destination} onChange={(e) => setDestination(e.target.value)} /></label>
            <label>Travel date<input type="date" value={travelDate} onChange={(e) => setTravelDate(e.target.value)} /></label>
            <label>Persons travelling<input inputMode="numeric" value={travelling} onChange={(e) => updateParty(e.target.value, free)} /></label>
            <label>Free of charge (FOC)<input inputMode="numeric" placeholder="0" value={free} onChange={(e) => updateParty(travelling, e.target.value)} /></label>
            {parseNumber(free) > 0 && <p className="invoice-foc">The invoice shows <strong>{persons} persons</strong>. The {parseNumber(free)} free of charge are kept in our records only and are not printed.</p>}
          </div>
        </fieldset>

        <fieldset>
          <legend>Items</legend>
          <table className="invoice-lines">
            <thead>
              <tr><th>Item</th><th>Persons</th><th>Price each</th><th>Amount</th><th aria-label="Remove" /></tr>
            </thead>
            <tbody>
              {rows.map((r, index) => (
                <tr key={r.id}>
                  <td data-label="Item"><input aria-label={`Item ${index + 1}`} placeholder="e.g. 5 days Hunza tour" value={r.particulars} onChange={(e) => updateRow(r.id, 'particulars', e.target.value)} /></td>
                  <td data-label="Persons"><input aria-label={`Persons for item ${index + 1}`} inputMode="numeric" placeholder={persons || '1'} value={r.persons} onChange={(e) => updateRow(r.id, 'persons', e.target.value)} /></td>
                  <td data-label="Price each"><input aria-label={`Price for item ${index + 1}`} inputMode="numeric" placeholder="0" value={r.price} onChange={(e) => updateRow(r.id, 'price', e.target.value)} /></td>
                  <td data-label="Amount"><input aria-label={`Amount for item ${index + 1}`} inputMode="numeric" placeholder="0" value={r.amount} onChange={(e) => updateRow(r.id, 'amount', e.target.value)} /></td>
                  <td>{rows.length > 1 && <button type="button" className="invoice-remove" aria-label={`Remove item ${index + 1}`} title="Remove" onClick={() => removeRow(r.id)}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="invoice-add" onClick={addRow}>+ Add item</button>
        </fieldset>

        <fieldset>
          <legend>Payment</legend>
          <div className="invoice-payment">
            <div className="invoice-fields">
              <label>Discount %<input inputMode="decimal" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
              <label>Advance paid<input inputMode="numeric" placeholder="0" value={advance} onChange={(e) => setAdvance(e.target.value)} /></label>
            </div>
            <dl className="invoice-totals">
              <div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div>
              {discountValue > 0 && <div><dt>Discount</dt><dd>- {money(discountValue)}</dd></div>}
              <div><dt>Total</dt><dd>{money(totalDue)}</dd></div>
              {parseNumber(advance) > 0 && <div><dt>Advance</dt><dd>- {money(parseNumber(advance))}</dd></div>}
              <div className="due"><dt>Balance due</dt><dd>PKR {money(balance)}</dd></div>
            </dl>
          </div>
        </fieldset>

        <details>
          <summary>Invoice date and notes</summary>
          <div className="invoice-fields">
            <label>Invoice date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="full">Notes at the bottom, one on each line<textarea rows={7} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          </div>
        </details>

        <div className="invoice-actions">
          {request && <button type="button" className="main" onClick={saveInvoice} disabled={saving}>{saving ? 'Saving…' : 'Save invoice'}</button>}
          <button type="button" onClick={downloadJPEG}>Download JPEG</button>
          {!request && <p>To save an invoice in the system, open it from Pending Invoices.</p>}
          {message && <p role="alert" className="problem">{message}</p>}
        </div>
      </section>

      <section className="invoice-side">
        <p className="invoice-side-title">Preview <span>No. {invoiceNumber}</span></p>
        <div ref={previewBoxRef} className="invoice-side-page" style={{ height: previewSize.height }}>
          <div style={{ width: A4_WIDTH, transform: `scale(${previewSize.scale})`, transformOrigin: 'top left' }}>
          <div ref={previewDocRef} className="invoice-preview-doc" style={rows.length > 6 ? { aspectRatio: 'auto' } : undefined}>
            <section className="invoice-header">
              <div className="invoice-header-left">
                <div className="invoice-branding">
                  <div className="invoice-brand-logo">
                    <img
                      src={hodophileLogoPath}
                      alt="Hodophile logo"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = invoiceLogoImage; }}
                    />
                  </div>
                  <div className="invoice-brand-details">
                    <div className="invoice-brand-name">HODOPHILE ADVENTURES</div>
                    <div className="invoice-brand-address">Suite# M2, Mazzanine floor, Plot#111-113-C, Block-2, P.E.C.H.S, Tariq Road, Karachi, Pakistan.</div>
                    <div className="invoice-brand-contact">Contact: 0337-7777460</div>
                    <div className="invoice-brand-license">Govt. License: 5436</div>
                  </div>
                </div>
              </div>

              <div className="invoice-header-right">
                <div className="invoice-label">
                  <img src={invoiceHeadingImage} alt="INVOICE" className="invoice-heading-image" />
                </div>
                <div className="invoice-meta-list">
                  <div className="invoice-meta-row">
                    <span>Invoice #</span>
                    <span>:</span>
                    <strong>{invoiceNumber}</strong>
                  </div>
                  <div className="invoice-meta-row">
                    <span>Date</span>
                    <span>:</span>
                    <strong>{formattedDate}</strong>
                  </div>
                  <div className="invoice-meta-row">
                    <span>Destination</span>
                    <span>:</span>
                    <strong>{destination || '—'}</strong>
                  </div>
                  <div className="invoice-meta-row">
                    <span>Travel Date</span>
                    <span>:</span>
                    <strong>{formattedTravelDate}</strong>
                  </div>
                  <div className="invoice-meta-row">
                    <span>Persons</span>
                    <span>:</span>
                    <strong>{persons || '—'}</strong>
                  </div>
                </div>
              </div>
            </section>

            <div className="invoice-divider" />

            <section className="invoice-client-section">
              <div className="invoice-client-title">Bill To</div>
              <div className="invoice-client-details">
                <div className="invoice-client-name">{customerName || 'Client Name'}</div>
                <div className="invoice-client-phone">{number}</div>
                <div className="invoice-client-city">{city}</div>
              </div>
            </section>

            <section className="invoice-table-section">
              <div className="invoice-table-watermark">
                <img src={watermarkImage} alt="Invoice watermark" />
              </div>
              <table className="invoice-items-table">
                <thead>
                  <tr>
                    <th className="desc-col" style={{ fontSize: '14px' }}>Particulars</th>
                    <th className="qty-col text-center" style={{ fontSize: '14px' }}>Number of Person(s)</th>
                    <th className="price-col text-center" style={{ fontSize: '14px' }}>Price</th>
                    <th className="amount-col text-center" style={{ fontSize: '14px' }}>Amount in PKR</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((r) => (
                    <tr key={r.id}>
                      <td className="desc-col" style={{ fontSize: '14px' }}>{r.particulars || ''}</td>
                      <td className="qty-col text-center" style={{ fontSize: '14px' }}>{r.persons || (r.price ? persons : '')}</td>
                      <td className="price-col text-center" style={{ fontSize: '14px' }}>{r.price ? parseNumber(r.price).toLocaleString('en-US') : ''}</td>
                      <td className="amount-col text-center" style={{ fontSize: '14px' }}>{r.amount ? parseNumber(r.amount).toLocaleString('en-US') : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="invoice-summary-section">
              <div className="summary-row">
                <span className="summary-label">Subtotal</span>
                <span className="summary-value">{subtotal.toLocaleString('en-US')}</span>
              </div>
              <div className="summary-row">
                <span className="summary-label">Discount</span>
                <span className="summary-value">{discountValue.toLocaleString('en-US')}</span>
              </div>
              <div className="summary-divider" />
              <div className="summary-row summary-total-row">
                <span className="summary-label">Total Due</span>
                <span className="summary-value summary-total-value">{totalDue.toLocaleString('en-US')}</span>
              </div>
              <div className="summary-row">
                <span className="summary-label">Advance Amount</span>
                <span className="summary-value">{parseNumber(advance).toLocaleString('en-US')}</span>
              </div>
              <div className="summary-divider" />
              <div className="summary-row summary-balance-row">
                <span className="summary-label">Balance Due</span>
                <strong className="summary-value summary-balance-value">{balance.toLocaleString('en-US')}</strong>
              </div>
            </section>

            <section className="invoice-footer-notes">
              <ul>
                {footerNotes.map((note, index) => (
                  <li key={index}>{note}</li>
                ))}
              </ul>
            </section>

            <section className="invoice-footer-logos">
              <div className="footer-logo">
                <img src={govtLogo} alt="Government of Pakistan" />
              </div>
              <div className="footer-logo">
                <img src={nadraLogo} alt="NADRA" />
              </div>
              <div className="footer-logo">
                <img src={patoLogo} alt="PATO" />
              </div>
              <div className="footer-logo">
                <img src={fbrLogo} alt="FBR" />
              </div>
            </section>
          </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default InvoicePage;
