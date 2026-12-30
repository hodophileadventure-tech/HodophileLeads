import fs from 'fs';
import path from 'path';
import { jsPDF } from 'jspdf';
import {
  ADDRESS, BOOKING, BREAKFAST_MENU, CHILD_POLICY, DINNER_MENU, GEAR, PHONES, PICK_AND_DROP, REFUND_POLICY, TICKETS
} from '../config/package-policies';
import { TERMS } from '../config/terms-and-conditions';
import type { CustomerQuote } from './customer-quote';

export type PaymentAccount = { bank: string; branch: string; title: string; number: string };

const W = 595;
const H = 745;
const INK = '#23262a';
const YELLOW = '#f6b70c';
const RED = '#e0201b';
const PAPER = '#f1f1f1';
const NAVY = '#14224a';
const THEME_YELLOW = '#fcc000';
const THEME_BLACK = '#000000';
const COVER_PHOTO_HEIGHT = 412;

type Face = 'body' | 'bold' | 'title' | 'script';
type Style = { size?: number; line?: number; face?: Face; color?: string };
type Point = [number, number];

const assets = ['../../assets/pdf', '../../../assets/pdf'].map((dir) => path.join(__dirname, dir)).find((dir) => fs.existsSync(dir)) || '';
const files = new Map<string, string | null>();
const asset = (name: string): string | null => {
  if (!files.has(name)) {
    const file = path.join(assets, name);
    files.set(name, assets && fs.existsSync(file) ? fs.readFileSync(file).toString('base64') : null);
  }
  return files.get(name)!;
};

// Used only if a font file is missing, so that a quotation can always be made.
const BUILT_IN: Record<Face, [string, string]> = {
  body: ['helvetica', 'normal'], bold: ['helvetica', 'bold'], title: ['helvetica', 'bold'], script: ['times', 'bolditalic']
};

const words = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** The first chosen place with its own photo gives the cover: assets/pdf/covers/<place>.jpg, or <place>_<place>.jpg for several. */
const coverPhoto = (destination: string): string | null => {
  const dir = path.join(assets, 'covers');
  const names = assets && fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort() : [];
  for (const place of destination.split(',')) {
    const match = names.find((f) => f.replace(/\.jpe?g$/i, '').split('_').some((name) => words(place).includes(words(name))));
    if (match) return asset(`covers/${match}`);
  }
  return asset('covers/default.jpg');
};

const accountLogo = (bank: string) =>
  /habib|hbl/i.test(bank) ? 'hbl.png' : /askari/i.test(bank) ? 'askari.png' : /easypaisa/i.test(bank) ? 'easypaisa.png' : null;

const two = (value: number) => String(value).padStart(2, '0');
const joinPlaces = (places: string[]) =>
  places.length < 2 ? places.join('') : `${places.slice(0, -1).join(', ')} and ${places[places.length - 1]}`;

/** The itinerary booklet the customer receives, in the company's own design. */
/** The cover shows a title in two parts: capitals first, then the end in handwriting. */
export const splitTitle = (title: string): [string, string] => {
  const text = title.trim().replace(/\s+/g, ' ');
  const at = text.lastIndexOf('& ') >= 0 ? text.lastIndexOf('& ') + 1 : text.lastIndexOf(' ');
  return [text.slice(0, Math.max(0, at)).trim().toUpperCase(), text.slice(at + 1).trim()];
};

export const buildQuotationBooklet = (quote: CustomerQuote, accounts: PaymentAccount[]): Buffer => {
  const doc = new jsPDF({ unit: 'pt', format: [W, H], compress: true });
  doc.setProperties({ title: `${quote.pdfTitle || quote.destination} ${quote.quoteNumber}`, author: 'Hodophile Adventures' });

  const embedded = {} as Record<Face, boolean>;
  for (const face of Object.keys(BUILT_IN) as Face[]) {
    const data = asset(`fonts/${face}.ttf`);
    embedded[face] = Boolean(data);
    if (data) {
      doc.addFileToVFS(`${face}.ttf`, data);
      doc.addFont(`${face}.ttf`, face, 'normal');
    }
  }

  // ---- Text ----
  const useFace = (face: Face, size: number) => {
    if (embedded[face]) doc.setFont(face, 'normal');
    else doc.setFont(...BUILT_IN[face]);
    doc.setFontSize(size);
  };
  // A letter the font does not hold would print as a box or as garbage, so it is left out.
  const clean = (text: string, face: Face) => {
    const glyphs = embedded[face] ? (doc.getFont() as any).metadata?.cmap?.unicode?.codeMap : null;
    return [...text.normalize('NFC')].filter((c) => (glyphs ? glyphs[c.codePointAt(0)!] : c.codePointAt(0)! < 256)).join('');
  };
  const width = (text: string, face: Face, size: number) => {
    useFace(face, size);
    return doc.getStringUnitWidth(clean(text, face)) * size;
  };
  const put = (text: string, x: number, at: number, face: Face = 'body', size = 11.5, color = INK) => {
    useFace(face, size);
    doc.setTextColor(color);
    const shown = clean(text, face);
    if (shown) doc.text(shown, x, at);
    return x + width(text, face, size);
  };
  const center = (text: string, at: number, face: Face, size: number, color?: string) =>
    put(text, (W - width(text, face, size)) / 2, at, face, size, color);
  const wrap = (text: string, face: Face, size: number, max: number) => {
    const lines: string[] = [];
    let line = '';
    for (let word of text.split(/\s+/).filter(Boolean)) {
      while (width(word, face, size) > max && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && width(word.slice(0, cut), face, size) > max) cut -= 1;
        if (line) lines.push(line);
        line = '';
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const next = line ? `${line} ${word}` : word;
      if (line && width(next, face, size) > max) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };
  const fit = (text: string, face: Face, size: number, max: number) => {
    let result = size;
    while (result > 7 && width(text, face, result) > max) result -= 1;
    return result;
  };

  // ---- Page furniture ----
  let y = 0;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const shape = (points: Point[], color: string) => {
    doc.setFillColor(color);
    doc.lines(points.slice(1).map((p, i) => [p[0] - points[i][0], p[1] - points[i][1]]), points[0][0], points[0][1], [1, 1], 'F', true);
  };
  // A rough brush stroke, thinning towards its end.
  const brush = (x: number, top: number, length: number, vertical: boolean, direction: number, thickness: number, color: string) => {
    const near: Point[] = [];
    const far: Point[] = [];
    for (let i = 0; i <= 26; i += 1) {
      const part = i / 26;
      const half = (thickness * (1 - part * 0.75) * (0.75 + random() * 0.4)) / 2;
      const along = part * length * direction;
      const drift = Math.sin(part * 5) * 0.7;
      near.push(vertical ? [x + drift - half, top + along] : [x + along, top + drift - half]);
      far.unshift(vertical ? [x + drift + half, top + along] : [x + along, top + drift + half]);
    }
    shape([...near, ...far], color);
  };
  const frame = (background: string | null, corner = YELLOW) => {
    seed = 7;
    if (background) {
      doc.setFillColor(background);
      doc.rect(0, 0, W, H, 'F');
    }
    doc.setDrawColor('#c9c9c9');
    doc.setLineWidth(0.6);
    doc.rect(11, 11, W - 22, H - 22);
    brush(W - 9, 12, 150, false, -1, 4.5, corner);
    brush(W - 22, 17, 105, false, -1, 2, corner);
    brush(W - 12, 9, 195, true, 1, 4.5, corner);
    brush(W - 17, 22, 120, true, 1, 1.6, corner);
    brush(9, H - 12, 150, false, 1, 4.5, YELLOW);
    brush(22, H - 17, 105, false, 1, 2, YELLOW);
    brush(12, H - 9, 195, true, -1, 4.5, YELLOW);
    brush(17, H - 22, 120, true, -1, 1.6, YELLOW);
    if (quote.agentName) {
      const by = `Generated by ${quote.agentName}`.slice(0, 60);
      put(by, W - 20 - width(by, 'body', 7.5), H - 16, 'body', 7.5, '#666666');
    }
    if (!quote.approved) center('DRAFT - not approved. Do not send to the customer.', H - 16, 'bold', 9, RED);
  };
  const picture = (name: string, x: number, at: number, size: { w?: number; h?: number }) => {
    const data = asset(name);
    if (!data) return false;
    const { width: pw, height: ph } = doc.getImageProperties(data);
    const w = size.w ?? (size.h! * pw) / ph;
    doc.addImage(data, 'PNG', x, at, w, size.h ?? (w * ph) / pw, name);
    return true;
  };
  const page = (background = PAPER) => {
    doc.addPage([W, H]);
    frame(background);
    picture('logo.png', (W - 132) / 2, 30, { w: 132 });
    y = 150;
  };
  const room = (needed: number, onNewPage?: () => void) => {
    if (y + needed <= H - 48) return;
    page();
    onNewPage?.();
  };
  const heading = (first: string, second: string, size = 25, yellowFirst = false) => {
    room(size * 2.5);
    const gap = second ? ' ' : '';
    const x = put(first + gap, (W - width(first + gap, 'bold', size) - width(second, 'bold', size)) / 2, y, 'bold', size, yellowFirst ? YELLOW : INK);
    if (second) put(second, x, y, 'bold', size, yellowFirst ? INK : YELLOW);
    y += size * 1.25;
  };
  const paragraph = (text: string, x = 52, { size = 11.5, line = size * 1.42, face = 'body', color = INK }: Style = {}) => {
    for (const part of wrap(text, face, size, W - 48 - x)) {
      room(line);
      put(part, x, y, face, size, color);
      y += line;
    }
  };
  const bullet = (text: string, x = 52, style: Style = {}) => {
    const size = style.size ?? 11.5;
    room(style.line ?? size * 1.42);
    doc.setFillColor(INK);
    doc.circle(x + 2.5, y - size * 0.32, 1.5, 'F');
    paragraph(text, x + 12, style);
  };

  // ---- Cover ----
  const places = quote.destination.split(',').map((p) => p.trim()).filter(Boolean);
  frame(PAPER);
  const photo = coverPhoto(quote.destination);
  doc.saveGraphicsState();
  doc.rect(0, 0, W, COVER_PHOTO_HEIGHT, null as any);
  (doc as any).clip();
  (doc as any).discardPath();
  if (photo) {
    const size = doc.getImageProperties(photo);
    const height = Math.max(COVER_PHOTO_HEIGHT, (W * size.height) / size.width);
    const w = Math.max(W, (height * size.width) / size.height);
    doc.addImage(photo, 'JPEG', (W - w) / 2, (COVER_PHOTO_HEIGHT - height) * 0.55, w, height, 'cover');
  } else {
    doc.setFillColor(NAVY);
    doc.rect(0, 0, W, COVER_PHOTO_HEIGHT, 'F');
  }
  doc.setGState(new (doc as any).GState({ opacity: 0.26 }));
  doc.setFillColor('#000000');
  doc.rect(0, 0, W, COVER_PHOTO_HEIGHT, 'F');
  doc.restoreGraphicsState();
  doc.setGState(new (doc as any).GState({ opacity: 1 }));
  const edge: Point[] = [[0, COVER_PHOTO_HEIGHT + 4]];
  for (let x = 0; x <= W; x += 5) edge.push([x, COVER_PHOTO_HEIGHT - 8 - random() * 6 - (random() > 0.9 ? 5 : 0)]);
  shape([...edge, [W, COVER_PHOTO_HEIGHT + 4]], PAPER);
  for (let i = 0; i < 70; i += 1) {
    doc.setFillColor(PAPER);
    doc.circle(random() * W, COVER_PHOTO_HEIGHT - 20 - random() * 17, 0.4 + random() * 1.1, 'F');
  }
  frame(null, '#ffffff');
  picture('logo-white.png', (W - 156) / 2, 30, { w: 156 });
  const numbered = `Quotation No. ${quote.quoteNumber}`;
  put(numbered, 26, 36, 'bold', fit(numbered, 'bold', 11, (W - 156) / 2 - 36), '#ffffff');

  const nights = quote.days.length - 1;
  const length = `${two(quote.days.length)} DAY${nights ? 'S' : ''}${nights ? ` & ${two(nights)} NIGHT${nights > 1 ? 'S' : ''}` : ''}`;
  const half = width(length, 'bold', 16) / 2;
  shape([[W / 2 - half - 16, 186], [W / 2 + half + 26, 186], [W / 2 + half + 16, 212], [W / 2 - half - 26, 212]], '#ffffff');
  center(length, 204.5, 'bold', 16, NAVY);
  const [title, last] = quote.pdfTitle ? splitTitle(quote.pdfTitle)
    : [places.length > 1 ? `EXPLORE ${places.slice(0, -1).join(', ').toUpperCase()} &` : 'EXPLORE', places[places.length - 1] || 'Pakistan'];
  if (title) center(title, 282, 'title', fit(title, 'title', 58, W - 70), '#ffffff');
  center(last, title ? 340 : 310, 'script', fit(last, 'script', 62, W - 120), YELLOW);
  const packageClass = quote.packageClass ? quote.packageClass[0].toUpperCase() + quote.packageClass.slice(1) : '';
  const kind = quote.packageType === 'group' ? 'Group' : quote.packageType ? 'Private' : '';
  const packageName = packageClass ? `${packageClass} ${kind.toLowerCase()}`.trim() : kind;
  // Who the trip is for, as a small table where the photo ends.
  const details = [
    ['PREPARED FOR', quote.clientName], ['PERSONS', two(quote.persons)], ...(packageName ? [['PACKAGE', packageName]] : [])
  ];
  const shares = details.length === 3 ? [0.45, 0.2, 0.35] : [0.7, 0.3];
  const tableWidth = W - 92;
  const tableTop = COVER_PHOTO_HEIGHT - 26;
  doc.setFillColor(THEME_BLACK);
  doc.rect(46, tableTop, tableWidth, 22, 'F');
  doc.setFillColor('#ffffff');
  doc.rect(46, tableTop + 22, tableWidth, 32, 'F');
  let cell = 46;
  details.forEach(([label, value], i) => {
    const w = tableWidth * shares[i];
    put(label, cell + (w - width(label, 'bold', 9.5)) / 2, tableTop + 14.5, 'bold', 9.5, THEME_YELLOW);
    const size = Math.max(10, fit(value, 'bold', 14, w - 16));
    const lines = wrap(value, 'bold', size, w - 16).slice(0, 2);
    lines.forEach((line, k) => put(line, cell + (w - width(line, 'bold', size)) / 2, tableTop + 38 + size * 0.35 + (k - (lines.length - 1) / 2) * 12.5, 'bold', size, THEME_BLACK));
    if (i) {
      doc.setDrawColor(THEME_YELLOW);
      doc.setLineWidth(1.2);
      doc.line(cell, tableTop + 28, cell, tableTop + 48);
    }
    cell += w;
  });
  doc.setDrawColor(THEME_BLACK);
  doc.setLineWidth(1);
  doc.rect(46, tableTop, tableWidth, 54);
  doc.setFillColor(THEME_YELLOW);
  doc.rect(45.5, tableTop + 54, tableWidth + 1, 3, 'F');

  y = tableTop + 88;
  heading('INTRODUCTION', '', 19);
  y -= 2;
  paragraph(
    `Embark on an unforgettable ${quote.days.length}-day journey to ${joinPlaces(places) || 'Northern Pakistan'}, where breathtaking landscapes and thrilling adventures await. ` +
    'Take scenic drives alongside crystal-clear rivers, majestic mountains and charming villages. Perfect for families, friends and couples, this journey offers adventure, relaxation, natural wonders and unforgettable memories in Pakistan.',
    46, { size: 11, line: 14.6 }
  );
  const seen = new Set<string>();
  const perDay = quote.days.map((d) => d.activities.filter((a) => !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase())));
  const attractions = perDay.flat();
  if (attractions.length) {
    y += 14;
    heading('TOURIST', 'ATTRACTION', 19);
    y -= 2;
    const top = y;
    const place = (names: string[], size: number) => {
      const spots: Array<{ name: string; x: number; y: number }> = [];
      let [x, line] = [46, top];
      for (const name of names) {
        const w = width(name, 'body', size) + 10;
        if (x > 46 && x + w > W - 42) {
          x = 46;
          line += size + 5;
        }
        spots.push({ name, x, y: line });
        x += w + size + 2;
      }
      return line > H - 76 ? null : spots;
    };
    // A long trip gets smaller letters. If that is still too much, the first places of every day go in first, so no city is missing.
    let size = 11;
    let spots = place(attractions, size);
    while (!spots && size > 9) {
      size -= 0.5;
      spots = place(attractions, size);
    }
    if (!spots) {
      const kept = new Set<string>();
      const richest = [...perDay].sort((a, b) => b.length - a.length);
      for (let rank = 0; rank < richest[0].length; rank += 1) {
        for (const names of richest) {
          if (!names[rank]) continue;
          kept.add(names[rank]);
          const fits = place(attractions.filter((name) => kept.has(name)), size);
          if (fits) spots = fits;
          else kept.delete(names[rank]);
        }
      }
    }
    for (const spot of spots || []) {
      doc.setFillColor(INK);
      doc.circle(spot.x + 2.5, spot.y - size * 0.32, 1.5, 'F');
      put(spot.name, spot.x + 10, spot.y, 'body', size);
      y = spot.y;
    }
  }
  y += 26;
  const noteX = put('Note: ', 46, y, 'bold', 10.5, RED);
  const note = 'Some places are seasonal and may not be reachable in winter. Sightseeing and activities depend on weather, road conditions and the final itinerary.';
  const [firstLine] = wrap(note, 'body', 10.5, W - 46 - noteX);
  put(firstLine, noteX, y, 'body', 10.5);
  wrap(note.slice(firstLine.length), 'body', 10.5, W - 92).forEach((line, i) => put(line, 46, y + 14 * (i + 1), 'body', 10.5));

  // ---- Day by day ----
  const dayHeading = () => {
    heading('ITINERARY', 'DETAILS', 26, true);
    y += 2;
  };
  page();
  dayHeading();
  quote.days.forEach((day, index) => {
    const lines = day.description.split('\n').map((l) => l.replace(/^[\s\-\u2022]+/, '').trim()).filter(Boolean);
    const items = lines.length ? lines : day.activities;
    room(Math.min(40 + items.length * 17, H - 260), dayHeading);
    const x = put(`DAY ${two(day.day)}: `, 52, y, 'bold', 13.5, YELLOW);
    for (const line of wrap(`(${day.title.toUpperCase()})`, 'bold', 13.5, W - 48 - x)) {
      put(line, x, y, 'bold', 13.5);
      y += 18;
    }
    if (day.date) {
      put(day.date, 52, y, 'body', 10.5, '#666666');
      y += 16;
    }
    if (index === 0) {
      put('(TOUR STARTS FROM HERE)', 52, y, 'bold', 11.5, RED);
      y += 17;
    }
    items.forEach((item) => bullet(item, 52, { size: 12, line: 17 }));
    y += 15;
  });
  room(20);
  put('(END OF THE SERVICES)', 52, y - 4, 'bold', 11.5, RED);

  // ---- Price ----
  page();
  heading('PACKAGE', 'PRICE', 28);
  y += 2;
  const fromIslamabad = /islamabad|rawalpindi|\bisb\b/i.test(quote.departureCity || '') && quote.travelMode !== 'air';
  const islamabad = quote.islamabadNights;
  const staySaid = Boolean(fromIslamabad || islamabad);
  const left = packageClass ? put(`package${staySaid ? '  |  ' : ''}`, put(`${packageClass} `, 42, y, 'bold', 12.5, YELLOW), y, 'bold', 12.5) : 42;
  if (staySaid) {
    const x = put(`${islamabad ? 'With' : 'Without'} Islamabad `, left, y, 'bold', 12.5);
    put(islamabad ? `stay (${islamabad} night${islamabad === 1 ? '' : 's'})` : 'stay', x, y, 'bold', 12.5, YELLOW);
  }
  y += 9;
  const columns = [['Vehicle'], ['No. of', 'person(s)'], ['No. of', 'jeep(s)'], ['No. of', 'room(s)'], ['Package', 'price']];
  const widths = [130, 95, 72, 92, 122];
  const row = (cells: string[][], header: boolean) => {
    const wrapped = cells.map((cell, i) => (header || i === 4 ? cell : cell.flatMap((text, k) => wrap(text, i === 0 ? 'bold' : 'body', k ? 10 : 12.5, widths[i] - 10))));
    const height = Math.max(header ? 42 : 56, ...wrapped.map((lines) => lines.length * 15 + 14));
    let x = 42;
    wrapped.forEach((lines, i) => {
      doc.setDrawColor(INK);
      doc.setLineWidth(1.3);
      doc.setFillColor(header ? YELLOW : '#ffffff');
      doc.rect(x, y, widths[i], height, 'FD');
      lines.forEach((text, k) => {
        const price = !header && i === 4;
        const face: Face = header || i === 0 || (price && k === 0) ? 'bold' : 'body';
        const size = price && k === 0 ? fit(text, 'bold', 19, widths[i] - 10) : header ? 12 : k && i !== 0 ? 10 : 12.5;
        put(text, x + (widths[i] - width(text, face, size)) / 2, y + height / 2 + 4 + (k - (lines.length - 1) / 2) * (price ? 18 : 15), face, size);
      });
      x += widths[i];
    });
    y += height;
  };
  const rupees = (value: number) => value.toLocaleString('en-US');
  row(columns, true);
  row([
    [quote.vehicle],
    [two(quote.persons), quote.persons === 1 ? 'Person' : 'Persons'],
    [quote.jeeps === null ? (quote.jeep === 'Included' ? 'Included' : '-') : two(quote.jeeps)],
    [quote.rooms === null ? '-' : two(quote.rooms), quote.roomLabel],
    [`${rupees(quote.total)}/-`, 'per package']
  ], false);
  y += 24;
  if (quote.discount > 0) paragraph(`Price before discount: Rs. ${rupees(quote.subtotal)}. Your discount: Rs. ${rupees(quote.discount)}.`, 42, { face: 'bold' });
  if (quote.dinnerIncluded === true) paragraph('Breakfast and dinner are included.', 42, { face: 'bold' });
  if (quote.dinnerIncluded === false) paragraph('Breakfast is included. Dinner is not included, but we can add it if you wish.', 42, { face: 'bold' });
  paragraph(`Quotation No. ${quote.quoteNumber}. ${quote.validity}.`, 42);
  if (fromIslamabad) {
    y += 8;
    put('(from the airport or train station)', put('PICK & DROP COST: ', 42, y, 'bold', 13, RED), y, 'bold', 12);
    y += 19;
    PICK_AND_DROP.forEach((item) => bullet(item, 46));
    y += 14;
    room(200); // keep the ticket prices together
    heading('ADD-ONS /', 'TICKETS COST', 22);
    paragraph('Travel from Karachi to Islamabad and back, with return tickets:', 42, { face: 'bold', size: 12 });
    paragraph('Choose the option you like and we will add it to your package.', 42);
    y += 4;
    TICKETS.forEach(([name, items]) => {
      room(20 + items.length * 17);
      paragraph(name, 42, { face: 'bold', size: 12 });
      items.forEach((item) => bullet(item, 46));
      y += 3;
    });
  }

  // ---- Services ----
  page();
  heading('SERVICES', 'INCLUDED');
  y += 4;
  quote.inclusions.forEach((item) => bullet(item, 62, { size: 12.5, line: 20 }));
  y += 34;
  heading('SERVICES', 'NOT INCLUDED');
  y += 4;
  quote.exclusions.forEach((item) => bullet(item, 62, { size: 12.5, line: 20 }));

  // ---- Gear and meals ----
  page();
  heading('RECOMMENDED', 'GEAR');
  y += 6;
  const perColumn = Math.ceil(GEAR.length / 2);
  GEAR.forEach((item, i) => {
    const x = i < perColumn ? 66 : 318;
    const at = y + (i % perColumn) * 24;
    doc.setFillColor(YELLOW);
    doc.circle(x, at - 4, 5.2, 'F');
    doc.setDrawColor('#ffffff');
    doc.setLineWidth(1.3);
    doc.lines([[2, 2.2], [3.4, -4.4]], x - 2.7, at - 3.9);
    put(item, x + 14, at, 'body', 12);
  });
  y += perColumn * 24 + 30;
  if (quote.dinnerIncluded !== null) {
    heading('MEALS', 'MENU');
    y += 4;
    const dinner = quote.dinnerIncluded ? DINNER_MENU : 'Not included in this package. Ask us if you would like to add it.';
    for (const [meal, menu] of [['BREAKFAST: ', BREAKFAST_MENU], ['DINNER: ', dinner]]) {
      const x = put(meal, 52, y, 'bold', 12);
      wrap(menu, 'body', 12, W - 52 - x).forEach((line) => {
        put(line, x, y, 'body', 12);
        y += 18;
      });
      y += 5;
    }
  }

  // ---- Booking ----
  page();
  heading('BOOKING', 'PROCEDURE');
  y += 4;
  BOOKING.forEach(([name, text]) => {
    paragraph(name, 52, { face: 'bold', size: 12.5 });
    paragraph(text, 52, { size: 12.5 });
    y += 9;
  });
  if (quote.customPaymentTerms) {
    paragraph('Payment terms for this quotation', 52, { face: 'bold', size: 12.5 });
    paragraph(quote.customPaymentTerms, 52, { size: 12.5 });
    y += 9;
  }
  y += 8;
  paragraph('CHILD POLICY & SEATING ARRANGEMENTS', 52, { face: 'bold', size: 12.5 });
  y += 3;
  CHILD_POLICY.forEach(([age, rule]) => {
    put(rule, 170, y, 'body', 12.5);
    bullet(age, 52, { size: 12.5, line: 20 });
  });
  y += 36;
  heading('REFUND &', 'CANCELLATION POLICY');
  y += 4;
  (quote.customCancellationTerms ? [quote.customCancellationTerms] : REFUND_POLICY).forEach((item) => bullet(item, 52, { size: 12.5, line: 20 }));

  // ---- Terms ----
  page();
  heading('TERMS &', 'CONDITIONS', 26, true);
  y += 2;
  center('Client Travel, Booking & Service Agreement', y - 4, 'bold', 11.5);
  y += 18;
  const small = { size: 9.2, line: 12 };
  // Spreads the words so that the line ends exactly at the right edge.
  const justified = (line: string, from: number, to: number) => {
    const words = line.split(' ');
    const widths = words.map((word) => width(word, 'body', small.size));
    const gap = words.length > 1 ? (to - from - widths.reduce((sum, w) => sum + w, 0)) / (words.length - 1) : 0;
    let x = from;
    words.forEach((word, i) => {
      put(word, x, y, 'body', small.size);
      x += widths[i] + gap;
    });
  };
  // Text beside its clause number, kept together when it would leave one line behind.
  const clause = (label: string, text: string, x: number) => {
    const lines = wrap(text, 'body', small.size, W - 46 - x);
    room(Math.min(lines.length, 3) * small.line, () => { y -= 20; });
    if (label) put(label, 46, y, 'bold', small.size);
    lines.forEach((line, i) => {
      room(small.line, () => { y -= 20; });
      if (i === lines.length - 1) put(line, x, y, 'body', small.size);
      else justified(line, x, W - 46);
      y += small.line;
    });
    y += 1.5;
  };
  TERMS.forEach(([name, items], i) => {
    room(52, () => { y -= 20; });
    put(name, put(`${two(i + 1)}. `, 46, y, 'bold', 11), y, 'bold', 11, YELLOW);
    y += 15;
    items.forEach((item) => {
      const [, number, text] = item.match(/^(\d+\.\d+|-)? ?(.*)$/) as RegExpMatchArray;
      if (number === '-') {
        room(small.line, () => { y -= 20; });
        doc.setFillColor(INK);
        doc.circle(82, y - 3, 1.2, 'F');
        clause('', text, 88);
      } else clause(number || '', text, number ? 74 : 46);
    });
    y += 7;
  });

  // ---- Payment accounts and contact. White, so that the bank logos sit cleanly. ----
  page('#ffffff');
  if (accounts.length) {
    heading('PAYMENT', 'DETAILS', 26);
    let top = 180;
    for (let i = 0; i < accounts.length; i += 2) {
      const pair = accounts.slice(i, i + 2);
      let bottom = top;
      pair.forEach((account, k) => {
        const x = k ? 322 : 62;
        const logo = accountLogo(account.bank);
        if (!logo || !picture(logo, x - 4, top + 3, { h: logo === 'askari.png' ? 42 : 32 })) put(account.bank.toUpperCase(), x, top + 26, 'bold', fit(account.bank.toUpperCase(), 'bold', 19, 210));
        let at = top + 54;
        for (const [label, value] of [['Bank name', account.branch && account.bank], ['Branch', account.branch], ['Account title', account.title], ['Account number', account.number]]) {
          if (!value) continue;
          put(label, x, at, 'body', 9.5, '#666666');
          put(value, x, at + 14, 'bold', fit(value, 'bold', 12.5, 225));
          at += 33;
        }
        bottom = Math.max(bottom, at);
      });
      top = bottom + 6;
    }
    if (top > 520) page('#ffffff');
    y = top > 520 ? 180 : 508;
  } else y = 180;
  picture('affiliations.png', (W - 440) / 2, y, { w: 440 });
  y += 120;
  heading('FOR BOOKING', '& DETAILS', 22);
  PHONES.forEach((phone, i) => put(phone, 58, y + 4 + i * 20, 'bold', 14));
  ADDRESS.forEach((line, i) => put(line, 205, y + i * 16, 'body', 12));
  picture('website.png', 428, y + 4, { h: 22 });

  return Buffer.from(doc.output('arraybuffer'));
};
