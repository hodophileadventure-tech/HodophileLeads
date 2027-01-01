import fs from 'fs';
import path from 'path';
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import { leadsModel } from '../models/Lead';
import { availabilityModel } from '../models/Availability';
import { query } from '../utils/database';
import { loadCustomerQuote } from './customer-quote';
import { buildQuotationBooklet } from './quotation-document';
import { loadPaymentAccounts } from './payment-accounts';

const LICENCE = 'Govt. License: 5436';
const MARGIN = 50;
const WIDTH = 595;
const HEIGHT = 842;
const INK = rgb(0.12, 0.15, 0.18);
const MUTED = rgb(0.4, 0.43, 0.47);

const logoPath = ['../../assets', '../../../assets']
  .map((dir) => path.join(__dirname, dir, 'hodophile-logo.png'))
  .find((file) => fs.existsSync(file));

class PdfWriter {
  private page!: PDFPage;
  private y = 0;
  private constructor(private doc: PDFDocument, private font: PDFFont, private bold: PDFFont) {
    this.newPage();
  }

  static async create() {
    const doc = await PDFDocument.create();
    return new PdfWriter(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  }

  private newPage() {
    this.page = this.doc.addPage([WIDTH, HEIGHT]);
    this.y = HEIGHT - MARGIN;
  }

  // The built-in PDF fonts only hold Latin letters; anything else would stop the PDF being made.
  private clean(text: unknown) {
    return [...String(text ?? '').replace(/\t/g, ' ').normalize('NFC')]
      .map((char) => {
        if (char === '\n') return char;
        try {
          this.font.encodeText(char);
          return char;
        } catch {
          return '';
        }
      })
      .join('');
  }

  private wrap(text: string, font: PDFFont, size: number, width: number) {
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (let word of paragraph.split(/\s+/).filter(Boolean)) {
        while (font.widthOfTextAtSize(word, size) > width) {
          let cut = word.length;
          while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > width) cut -= 1;
          if (line) lines.push(line);
          line = '';
          lines.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) > width) {
          lines.push(line);
          line = word;
        } else {
          line = next;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  text(value: unknown, options: { size?: number; bold?: boolean; muted?: boolean; indent?: number } = {}) {
    const size = options.size ?? 10;
    const font = options.bold ? this.bold : this.font;
    const x = MARGIN + (options.indent ?? 0);
    for (const line of this.wrap(this.clean(value), font, size, WIDTH - MARGIN - x)) {
      if (this.y < MARGIN + 30) this.newPage();
      this.y -= size;
      this.page.drawText(line, { x, y: this.y, size, font, color: options.muted ? MUTED : INK });
      this.y -= size * 0.45;
    }
  }

  heading(value: string) {
    if (this.y < MARGIN + 80) this.newPage();
    this.y -= 12;
    this.text(value, { size: 13, bold: true });
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: WIDTH - MARGIN, y: this.y }, thickness: 0.7, color: rgb(0.8, 0.82, 0.84) });
    this.y -= 6;
  }

  gap(points: number) {
    this.y -= points;
  }

  async letterhead(title: string) {
    if (logoPath) {
      const logo = await this.doc.embedPng(fs.readFileSync(logoPath));
      const size = logo.scaleToFit(190, 60);
      this.page.drawImage(logo, { x: MARGIN, y: this.y - size.height, ...size });
      this.y -= size.height + 6;
    }
    this.text('Hodophile Adventure', { size: 15, bold: true });
    this.text(LICENCE, { muted: true, size: 9 });
    this.gap(10);
    this.text(title, { size: 18, bold: true });
  }

  async finish(footer: string) {
    const pages = this.doc.getPages();
    pages.forEach((page, index) => {
      page.drawText(this.clean(`${footer}  |  Page ${index + 1} of ${pages.length}`), {
        x: MARGIN, y: 28, size: 8, font: this.font, color: MUTED
      });
    });
    return Buffer.from(await this.doc.save());
  }
}

const money = (value: number) => `PKR ${value.toLocaleString('en-PK')}`;

export async function generateItineraryPdfBuffer(leadId: string) {
  const lead: any = await leadsModel.findById(leadId);
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  const availability: any = await availabilityModel.getByLeadId(leadId);
  const payments = (await query('SELECT * FROM payments WHERE lead_id = $1', [leadId])).rows;
  const dates = lead.travelDates || lead.travel_dates || {};
  const hotelRaw = lead.hotelInfo || lead.hotel_info;
  const hotel = typeof hotelRaw === 'string' ? JSON.parse(hotelRaw) : hotelRaw;

  const pdf = await PdfWriter.create();
  await pdf.letterhead('Itinerary');
  pdf.text(`Client: ${lead.clientName || lead.client_name || 'Unknown'}`);
  pdf.text(`Destination: ${lead.destination || 'N/A'}`);
  pdf.text(`Travel dates: ${dates.from || 'To be confirmed'}${dates.to ? ` to ${dates.to}` : ''}`);
  if (hotel) {
    pdf.heading('Hotel');
    pdf.text(`Name: ${hotel.hotelName || hotel.name || 'N/A'}`);
    pdf.text(`Room type: ${hotel.roomType || (hotel.perHead ? 'Per head' : 'N/A')}`);
    pdf.text(`${hotel.perHead ? 'Price per person' : 'Room price'}: ${hotel.roomPrice ?? hotel.price ?? 'N/A'}`);
  }
  pdf.heading('Availability');
  for (const service of ['hotel', 'transport', 'guide']) {
    pdf.text(`${service[0].toUpperCase()}${service.slice(1)}: ${String(availability?.[`${service}_status`] || 'not checked').replace(/_/g, ' ')}`);
  }
  pdf.heading('Payments');
  if (!payments.length) pdf.text('No payments recorded');
  for (const payment of payments) {
    const date = new Date(payment.payment_date || payment.created_at).toISOString().slice(0, 10);
    pdf.text(`${money(Number(payment.amount))} (${payment.status}) on ${date}`);
  }
  pdf.heading('Notes');
  pdf.text(lead.specialRequests || lead.special_requests || 'None');
  return pdf.finish(`Hodophile Adventure  |  ${LICENCE}`);
}

export async function generateQuotationPdfBuffer(quoteRequestId: string) {
  const quote = await loadCustomerQuote(quoteRequestId);
  if (!quote) throw Object.assign(new Error('Quotation not found'), { status: 404 });
  // An invoice, or a quotation without a day plan, keeps the short plain layout.
  if (quote.requestType === 'quotation' && quote.days.length) {
    return buildQuotationBooklet(quote, await loadPaymentAccounts());
  }

  const pdf = await PdfWriter.create();
  await pdf.letterhead(quote.requestType === 'invoice' ? 'Invoice' : 'Quotation');
  if (!quote.approved) pdf.text('DRAFT - not approved. Do not send to the customer.', { bold: true });
  pdf.text(`Number: ${quote.quoteNumber}`, { bold: true });
  pdf.text(quote.validity, { muted: true });
  pdf.gap(6);
  pdf.text(`Prepared for: ${quote.clientName}`);
  pdf.text(`Destination: ${quote.destination || 'To be confirmed'}`);
  pdf.text(`Travel date: ${quote.travelDate || 'To be confirmed'}`);
  pdf.text(`Travellers: ${quote.persons}`);

  pdf.heading('Day by day');
  if (!quote.days.length) pdf.text('Your agent will share the detailed day plan.');
  for (const day of quote.days) {
    pdf.text(`Day ${day.day}${day.date ? ` (${day.date})` : ''}: ${day.title}`, { bold: true });
    if (day.description) pdf.text(day.description, { indent: 12 });
    if (day.activities.length) pdf.text(`Activities: ${day.activities.join(', ')}`, { indent: 12, muted: true });
    pdf.gap(4);
  }

  pdf.heading('Hotel and transport');
  pdf.text(`Hotel: ${quote.hotel}`);
  pdf.text(`Vehicle: ${quote.vehicle}`);
  pdf.text(`Jeep: ${quote.jeep}`);

  pdf.heading('Price');
  if (quote.discount > 0) {
    pdf.text(`Package price: ${money(quote.subtotal)}`);
    pdf.text(`Discount: ${money(quote.discount)}`);
  }
  pdf.text(`Total: ${money(quote.total)}`, { size: 13, bold: true });
  pdf.text(`Per person: ${money(quote.perPerson)}`);

  pdf.heading('Included');
  quote.inclusions.forEach((item) => pdf.text(`- ${item}`));
  pdf.heading('Not included');
  quote.exclusions.forEach((item) => pdf.text(`- ${item}`));
  pdf.heading('Payment');
  pdf.text(quote.paymentTerms);
  pdf.heading('Cancellation');
  pdf.text(quote.cancellationTerms);
  if (quote.agentName) {
    pdf.heading('Your travel agent');
    pdf.text(`${quote.agentName}${quote.agentPhone ? `, ${quote.agentPhone}` : ''}`);
  }
  return pdf.finish(`Hodophile Adventure  |  ${LICENCE}  |  ${quote.quoteNumber}`);
}
