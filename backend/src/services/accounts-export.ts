import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import type { ColumnKind, Table } from './accounts-books';
import type { Voucher } from './accounts-finance';
import { dayText as day, Sheet } from './accounts-sheets';
import type { Row } from './ledger';

export type Statements = { from: string; to: string; income: Row[]; balance: Row[]; cash: Row[]; money: Row[] };

const period = (s: Statements) => (s.from === s.to ? `On ${day(s.to)}` : `${day(s.from)} to ${day(s.to)}`);
export const statementPages = (s: Statements): Sheet[] => [
  { title: 'Income statement', when: period(s), rows: s.income },
  { title: 'Balance sheet', when: `On ${day(s.to)}`, rows: s.balance },
  { title: 'Cash flow statement', when: period(s), rows: s.cash },
  { title: 'Cash and bank book', when: period(s), rows: s.money }
];

export const sheetsWorkbook = async (sheets: Sheet[]): Promise<Buffer> => {
  const workbook = new ExcelJS.Workbook();
  sheets.forEach(({ title, when, rows }) => {
    // Excel refuses some characters in a tab name, and more than 31 of them.
    const sheet = workbook.addWorksheet(title.replace(/[*?:\\/[\]']/g, ' ').trim().slice(0, 31) || 'Sheet');
    sheet.columns = [{ width: 60 }, { width: 20 }];
    sheet.addRow(['Hodophile Adventures']).font = { bold: true, size: 14 };
    sheet.addRow([title]).font = { bold: true };
    sheet.addRow([`${when}, in rupees`]);
    rows.forEach((row) => {
      if (row.type === 'heading' || row.type === 'grand') sheet.addRow([]);
      const line = sheet.addRow([row.label, row.amount]);
      line.getCell(2).numFmt = '#,##0.00;(#,##0.00);0.00';
      if (row.type !== 'row') line.font = { bold: true };
      if (row.type === 'total' || row.type === 'grand') line.getCell(2).border = { top: { style: 'thin' }, ...(row.type === 'grand' ? { bottom: { style: 'double' } } : {}) };
    });
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

const logo = ['../../assets/pdf/logo.png', '../../../assets/pdf/logo.png'].map((file) => path.join(__dirname, file)).find((file) => fs.existsSync(file));
const amountText = (amount: number) => {
  const text = Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });
  return amount < 0 ? `(${text})` : text;
};

export const sheetsPdf = (sheets: Sheet[]): Buffer => {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const left = 56; const right = 539;
  // The built-in font only holds Latin letters.
  const latin = (text: string) => text.replace(/[^\x20-\x7e\xa0-\xff]/g, '').trim();
  sheets.forEach(({ title, when, rows }, index) => {
    if (index) pdf.addPage();
    let y = 60;
    if (logo) {
      const data = fs.readFileSync(logo).toString('base64');
      const size = pdf.getImageProperties(data);
      const width = Math.min(150, (52 * size.width) / size.height);
      pdf.addImage(data, 'PNG', right - width, 40, width, (width * size.height) / size.width, 'logo');
    }
    pdf.setFont('helvetica', 'bold').setFontSize(18).text((pdf.splitTextToSize(latin(title), 320)[0] as string) || 'Booking', left, y);
    pdf.setFont('helvetica', 'normal').setFontSize(10).text(`Hodophile Adventures`, left, (y += 18)).text(latin(`${when}, in rupees`), left, (y += 14));
    y += 14;
    rows.forEach((row) => {
      y += row.type === 'heading' || row.type === 'grand' ? 28 : 18;
      if (y > 790) { pdf.addPage(); y = 60; }
      pdf.setFont('helvetica', row.type === 'row' ? 'normal' : 'bold').setFontSize(row.type === 'heading' || row.type === 'grand' ? 11 : 10);
      const label: string[] = pdf.splitTextToSize(latin(row.label), 370);
      pdf.text(label, left + (row.type === 'row' ? 12 : 0), y);
      if (row.amount !== undefined) pdf.text(amountText(row.amount), right, y, { align: 'right' });
      if (row.type === 'total' || row.type === 'grand') pdf.setLineWidth(0.6).line(right - 110, y - 12, right, y - 12);
      if (row.type === 'grand') pdf.line(right - 110, y + 5, right, y + 5).line(right - 110, y + 7, right, y + 7);
      y += (label.length - 1) * 12;
    });
  });
  return Buffer.from(pdf.output('arraybuffer'));
};

const isNumber = (kind: ColumnKind) => kind === 'amount' || kind === 'balance';
/** Short text that does not need a wide column. */
const NARROW = ['No.', 'Voucher', 'Trips', 'Margin'];
const cellText = (value: string | number | null, kind: ColumnKind) => {
  if (value === null) return '';
  if (typeof value === 'string') return kind === 'date' ? day(value) : value;
  if (kind !== 'balance' || value === 0) return amountText(value);
  return `${amountText(Math.abs(value))} ${value > 0 ? 'Dr' : 'Cr'}`;
};

export const tableWorkbook = async ({ title, when, note, columns, rows }: Table): Promise<Buffer> => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(title.replace(/[*?:\\/[\]']/g, ' ').trim().slice(0, 31) || 'Ledger');
  sheet.columns = columns.map(({ label, kind }) => ({ width: isNumber(kind) ? 18 : kind === 'date' ? 14 : label === 'Particulars' ? 60 : NARROW.includes(label) ? 12 : 42 }));
  sheet.addRow(['Hodophile Adventures']).font = { bold: true, size: 14 };
  sheet.addRow([title]).font = { bold: true };
  sheet.addRow([`${when}, in rupees`]);
  if (note) sheet.addRow([note]);
  sheet.addRow([]);
  const heading = sheet.addRow(columns.map((c) => c.label));
  heading.font = { bold: true };
  heading.eachCell((cell, i) => { cell.border = { bottom: { style: 'thin' } }; if (isNumber(columns[i - 1].kind)) cell.alignment = { horizontal: 'right' }; });
  sheet.views = [{ state: 'frozen', ySplit: heading.number }];
  rows.forEach((row) => {
    const line = sheet.addRow(row.cells.map((value, i) => (columns[i].kind === 'date' && value ? new Date(`${value}T00:00:00Z`) : value)));
    columns.forEach(({ kind }, i) => {
      const cell = line.getCell(i + 1);
      if (kind === 'date') cell.numFmt = 'd mmm yyyy';
      if (isNumber(kind)) cell.numFmt = kind === 'balance' ? '#,##0.00" Dr";#,##0.00" Cr";0.00' : '#,##0.00;(#,##0.00);0.00';
      if (row.type === 'total' && row.cells[i] !== null) cell.border = { top: { style: 'thin' }, bottom: { style: 'double' } };
    });
    if (row.type) line.font = { bold: true };
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

export const tablePdf = ({ title, when, note, columns, rows }: Table): Buffer => {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape', compress: true });
  const left = 40; const right = 802; const bottom = 555; const gap = 8;
  const latin = (value: string) => value.replace(/[^\x20-\x7e\xa0-\xff]/g, '').trim();
  // Twelve months side by side need smaller columns and letters.
  const numbers = columns.filter((c) => isNumber(c.kind)).length;
  const small = numbers > 7;
  const size = small ? 7 : 9;
  const fixed: number[] = columns.map(({ label, kind }) => (isNumber(kind) ? Math.min(88, (right - left - 110) / numbers) : kind === 'date' ? 66 : NARROW.includes(label) ? 56 : label === 'Phone' ? 90 : 0));
  const wide = (right - left - fixed.reduce((sum, width) => sum + width, 0)) / Math.max(1, fixed.filter((width) => !width).length);
  const widths = fixed.map((width) => width || wide);
  const starts = widths.map((_, i) => left + widths.slice(0, i).reduce((sum, width) => sum + width, 0));
  let y = 52;
  const cells = (values: string[], bold: boolean) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
    const parts = values.map((value, i): string[] => pdf.splitTextToSize(latin(value), widths[i] - (small ? 3 : gap)));
    const height = Math.max(...parts.map((lines) => lines.length)) * 11;
    if (y + height > bottom) { pdf.addPage(); y = 44; head(); pdf.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size); }
    parts.forEach((lines, i) => (isNumber(columns[i].kind) ? pdf.text(lines, starts[i] + widths[i] - (small ? 0 : gap), y, { align: 'right' }) : pdf.text(lines, starts[i], y)));
    y += height + 5;
  };
  const head = () => {
    cells(columns.map((c) => c.label), true);
    pdf.setLineWidth(0.8).setDrawColor(40).line(left, y - 11, right, y - 11);
    y += 4;
  };
  if (logo) {
    const data = fs.readFileSync(logo).toString('base64');
    const size = pdf.getImageProperties(data);
    const width = Math.min(140, (46 * size.width) / size.height);
    pdf.addImage(data, 'PNG', right - width, 32, width, (width * size.height) / size.width, 'logo');
  }
  pdf.setFont('helvetica', 'bold').setFontSize(17).text((pdf.splitTextToSize(latin(title), 560)[0] as string) || 'Ledger', left, y);
  pdf.setFont('helvetica', 'normal').setFontSize(10).text('Hodophile Adventures', left, (y += 17)).text(latin(`${when}, in rupees`), left, (y += 13));
  if (note) pdf.setFontSize(9).text(pdf.splitTextToSize(latin(note), 600), left, (y += 13));
  y += note ? 34 : 24;
  head();
  rows.forEach((row) => {
    if (row.type === 'total') {
      // The line must not be left behind at the foot of a page.
      if (y + 24 > bottom) { pdf.addPage(); y = 44; head(); }
      pdf.setLineWidth(0.8).setDrawColor(40).line(left, y - 9, right, y - 9);
      y += 4;
    }
    cells(row.cells.map((value, i) => cellText(value, columns[i].kind)), Boolean(row.type));
    if (!row.type) pdf.setLineWidth(0.3).setDrawColor(215).line(left, y - 11.5, right, y - 11.5);
  });
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) pdf.setPage(page).setFont('helvetica', 'normal').setFontSize(8).text(`Page ${page} of ${pages}`, right, 578, { align: 'right' });
  return Buffer.from(pdf.output('arraybuffer'));
};

const UNITS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const below100 = (n: number) => (n < 20 ? UNITS[n] : [TENS[Math.floor(n / 10)], UNITS[n % 10]].filter(Boolean).join('-'));
const inWords = (n: number): string => [
  n >= 1e7 && `${inWords(Math.floor(n / 1e7))} crore`, Math.floor(n / 1e5) % 100 && `${below100(Math.floor(n / 1e5) % 100)} lakh`, Math.floor(n / 1000) % 100 && `${below100(Math.floor(n / 1000) % 100)} thousand`,
  Math.floor(n / 100) % 10 && `${UNITS[Math.floor(n / 100) % 10]} hundred`, below100(n % 100)
].filter(Boolean).join(' ');
/** An amount in words, counted in thousand, lakh and crore. */
export const rupeesInWords = (amount: number) => {
  const total = Math.round(amount * 100);
  const text = [`${inWords(Math.floor(total / 100)) || 'zero'} rupees`, total % 100 && `${below100(total % 100)} paisa`].filter(Boolean).join(' and ');
  return `${text[0].toUpperCase()}${text.slice(1)} only`;
};

/** The lines of a voucher, the same on the page and in print. */
export const voucherRows = (voucher: Voucher): Array<[string, string]> => {
  const account = (side: 'debit' | 'credit', name: string) => voucher.lines.find((l) => l.side === side)?.name || name;
  const rows: Array<[string, string]> = [
    [voucher.code.startsWith('R-') ? 'Received from' : 'Party', voucher.party], ['Particulars', voucher.about],
    ...(voucher.lines.length > 2 ? [] : [['Debit account', account('debit', voucher.debit)], ['Credit account', account('credit', voucher.credit)]] as Array<[string, string]>),
    ['Amount', `Rs ${amountText(voucher.amount)}`], ['In words', rupeesInWords(voucher.amount)], ['Note', voucher.note]
  ];
  return rows.filter(([, value]) => value);
};

/** One entry on half a page, to print, sign and keep with the receipt. */
export const voucherPdf = (voucher: Voucher): Buffer => {
  const pdf = new jsPDF({ unit: 'pt', format: 'a5', orientation: 'landscape', compress: true });
  const left = 36; const right = 559;
  const latin = (value: string) => value.replace(/[^\x20-\x7e\xa0-\xff]/g, ' ').replace(/\s+/g, ' ').trim();
  if (logo) {
    const data = fs.readFileSync(logo).toString('base64');
    const size = pdf.getImageProperties(data);
    const width = Math.min(130, (44 * size.width) / size.height);
    pdf.addImage(data, 'PNG', left, 26, width, (width * size.height) / size.width, 'logo');
  }
  // The heading is in the centre. A long one goes on two lines or gets smaller, so it stays clear of the logo.
  const centre = (left + right) / 2;
  const heading = latin(voucher.heading) || 'Voucher';
  pdf.setFont('helvetica', 'bold');
  let size = 17;
  let title: string[];
  do { size -= 1; title = pdf.setFontSize(size).splitTextToSize(heading, 250); } while (title.length > 2 && size > 9);
  title = title.slice(0, 2);
  const under = 40 + title.length * 18;
  title.forEach((text, i) => pdf.text(text, centre, 40 + i * 18, { align: 'center' }));
  pdf.setFont('helvetica', 'normal').setFontSize(10).text(`Voucher ${voucher.code}, ${day(voucher.date)}`, centre, under, { align: 'center' });
  if (voucher.cancelled) pdf.setFont('helvetica', 'bold').setFontSize(12).text('CANCELLED', centre, under + 15, { align: 'center' });
  let y = 112;
  if (voucher.lines.length > 2) {
    // Debit on the left and credit on the right, like a T.
    const middle = (left + right) / 2;
    const sides = (['debit', 'credit'] as const).map((side) => voucher.lines.filter((l) => l.side === side));
    const rows = Math.max(sides[0].length, sides[1].length);
    pdf.setFont('helvetica', 'bold').setFontSize(10).text('Debit', left, y).text('Credit', middle + 12, y);
    pdf.setLineWidth(0.8).setDrawColor(40).line(left, y + 6, right, y + 6).line(middle, y + 6, middle, y + 12 + rows * 12);
    pdf.setFont('helvetica', 'normal').setFontSize(9);
    sides.forEach((side, s) => side.forEach((l, i) => {
      const x = s ? middle + 12 : left;
      const [first, ...rest]: string[] = pdf.splitTextToSize(latin(l.name), 165);
      pdf.text(rest.length ? `${first}...` : first, x, y + 19 + i * 12).text(amountText(l.amount), s ? right : middle - 10, y + 19 + i * 12, { align: 'right' });
    }));
    y += 34 + rows * 12;
  }
  voucherRows(voucher).forEach(([label, value]) => {
    const parts: string[] = pdf.setFont('helvetica', label === 'Amount' ? 'bold' : 'normal').setFontSize(10).splitTextToSize(latin(value), 400).slice(0, 5);
    pdf.text(parts, left + 110, y);
    pdf.setFont('helvetica', 'normal').setTextColor(90).text(label, left, y).setTextColor(0);
    y += parts.length * 12 + 6;
    pdf.setLineWidth(0.3).setDrawColor(215).line(left, y - 9, right, y - 9);
    y += 5;
  });
  ['Prepared by', 'Approved by', 'Received by'].forEach((label, i) => {
    const x = left + i * 180;
    pdf.setDrawColor(60).setLineWidth(0.6).line(x, 374, x + 150, 374);
    pdf.setFontSize(9).text(i === 0 ? latin(`${label} ${voucher.by}`) : label, x, 386);
  });
  return Buffer.from(pdf.output('arraybuffer'));
};
