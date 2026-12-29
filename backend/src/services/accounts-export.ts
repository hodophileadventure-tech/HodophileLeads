import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import type { Row } from './ledger';

export type Statements = { from: string; to: string; income: Row[]; balance: Row[]; cash: Row[] };
const day = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const pages = (s: Statements): Array<{ title: string; when: string; rows: Row[] }> => [
  { title: 'Income statement', when: `${day(s.from)} to ${day(s.to)}`, rows: s.income },
  { title: 'Balance sheet', when: `On ${day(s.to)}`, rows: s.balance },
  { title: 'Cash flow', when: `${day(s.from)} to ${day(s.to)}`, rows: s.cash }
];

export const statementsWorkbook = async (statements: Statements): Promise<Buffer> => {
  const workbook = new ExcelJS.Workbook();
  pages(statements).forEach(({ title, when, rows }) => {
    const sheet = workbook.addWorksheet(title);
    sheet.columns = [{ width: 52 }, { width: 20 }];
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

export const statementsPdf = (statements: Statements): Buffer => {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const left = 56; const right = 539;
  pages(statements).forEach(({ title, when, rows }, index) => {
    if (index) pdf.addPage();
    let y = 60;
    if (logo) {
      const data = fs.readFileSync(logo).toString('base64');
      const size = pdf.getImageProperties(data);
      const width = Math.min(150, (52 * size.width) / size.height);
      pdf.addImage(data, 'PNG', right - width, 40, width, (width * size.height) / size.width, 'logo');
    }
    pdf.setFont('helvetica', 'bold').setFontSize(18).text(title, left, y);
    pdf.setFont('helvetica', 'normal').setFontSize(10).text(`Hodophile Adventures`, left, (y += 18)).text(`${when}, in rupees`, left, (y += 14));
    y += 14;
    rows.forEach((row) => {
      y += row.type === 'heading' || row.type === 'grand' ? 28 : 18;
      if (y > 790) { pdf.addPage(); y = 60; }
      pdf.setFont('helvetica', row.type === 'row' ? 'normal' : 'bold').setFontSize(row.type === 'heading' || row.type === 'grand' ? 11 : 10);
      // The built-in font only holds Latin letters.
      pdf.text(row.label.replace(/[^\x20-\x7e\xa0-\xff]/g, ''), left + (row.type === 'row' ? 12 : 0), y);
      if (row.amount === undefined) return;
      pdf.text(amountText(row.amount), right, y, { align: 'right' });
      if (row.type === 'total' || row.type === 'grand') pdf.setLineWidth(0.6).line(right - 110, y - 12, right, y - 12);
      if (row.type === 'grand') pdf.line(right - 110, y + 5, right, y + 5).line(right - 110, y + 7, right, y + 7);
    });
  });
  return Buffer.from(pdf.output('arraybuffer'));
};
