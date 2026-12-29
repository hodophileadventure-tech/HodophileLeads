import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import { dayText as day, Sheet } from './accounts-sheets';
import type { Row } from './ledger';

export type Statements = { from: string; to: string; income: Row[]; balance: Row[]; cash: Row[]; money: Row[] };

const period = (s: Statements) => (s.from === s.to ? `On ${day(s.to)}` : `${day(s.from)} to ${day(s.to)}`);
export const statementPages = (s: Statements): Sheet[] => [
  { title: 'Income statement', when: period(s), rows: s.income },
  { title: 'Balance sheet', when: `On ${day(s.to)}`, rows: s.balance },
  { title: 'Cash flow', when: period(s), rows: s.cash },
  { title: 'Money in and out', when: period(s), rows: s.money }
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
