import { readFileSync } from 'fs';
import path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';

const WIDTH = 595.28;
const HEIGHT = 841.89;
export const LEFT = 36;
export const CONTENT = WIDTH - 2 * LEFT;
const BLACK = rgb(0.06, 0.07, 0.08);
const GOLD = rgb(0.988, 0.753, 0);
const INK = rgb(0.12, 0.14, 0.16);
const MUTED = rgb(0.3, 0.33, 0.36);
const LINE = rgb(0.68, 0.7, 0.72);
/** The letterhead picture is 1162 points wide and 1600 high. Its parts keep that scale on A4. */
const SCALE = WIDTH / 1162;
const START = HEIGHT - 138;
const END = 134;

/** The built-in PDF fonts cannot write other scripts. */
export const latin = (value: string) => value.replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '').replace(/\s+/g, ' ').trim();

/** Splits a text into lines. A word wider than the line is cut. */
export const wrapText = (text: string, font: PDFFont, size: number, width: number): string[] => {
  const fits = (part: string) => font.widthOfTextAtSize(part, size) <= width;
  const lines: string[] = [];
  let line = '';
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (line && fits(`${line} ${word}`)) {
      line += ` ${word}`;
      continue;
    }
    if (line) lines.push(line);
    while (!fits(word) && word.length > 1) {
      let cut = word.length - 1;
      while (cut > 1 && !fits(word.slice(0, cut))) cut -= 1;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : ['-'];
};

export type Column = { label: string; width: number; right?: boolean };

/** A document on the company letterhead. Everything is written from top to bottom and goes on to a new page when one is full. */
export const openLetterhead = async (title: string) => {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin(title));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const picture = (name: string) => pdf.embedPng(readFileSync(path.join(__dirname, '..', '..', 'assets', 'pdf', `letterhead-${name}.png`)));
  const [top, map, bottom] = await Promise.all([picture('top'), picture('map'), picture('bottom')]);
  let page: PDFPage;
  let y = 0;

  const newPage = () => {
    page = pdf.addPage([WIDTH, HEIGHT]);
    page.drawImage(map, { x: 0, y: HEIGHT * (1 - 778 / 1600) - (map.height * SCALE) / 2, width: WIDTH, height: map.height * SCALE });
    page.drawImage(top, { x: 0, y: HEIGHT - 12 - top.height * SCALE, width: WIDTH, height: top.height * SCALE });
    page.drawImage(bottom, { x: 0, y: 0, width: WIDTH, height: bottom.height * SCALE });
    y = START;
  };
  /** Starts a new page when the next part does not fit. */
  const room = (height: number) => {
    if (y - height >= END) return false;
    newPage();
    return true;
  };
  const write = (value: string, x: number, at: number, size: number, font = regular, color = INK) => page.drawText(value, { x, y: at, size, font, color });
  const writeRight = (value: string, x: number, at: number, size: number, font = regular, color = INK) => write(value, x - font.widthOfTextAtSize(value, size), at, size, font, color);

  newPage();
  return {
    heading: (value: string) => {
      write(value, LEFT, y, 17, bold, BLACK);
      page.drawRectangle({ x: LEFT, y: y - 9, width: 46, height: 2.5, color: GOLD });
      y -= 32;
    },
    /** A part heading. `next` is the height that has to stay with it on the page. */
    section: (value: string, next = 60) => {
      room(24 + next);
      write(value, LEFT, y - 8, 11, bold, BLACK);
      page.drawLine({ start: { x: LEFT, y: y - 15 }, end: { x: LEFT + CONTENT, y: y - 15 }, thickness: 0.8, color: GOLD });
      y -= 32;
    },
    facts: (entries: Array<[string, string]>, perRow: number) => {
      const width = CONTENT / perRow;
      for (let i = 0; i < entries.length; i += perRow) {
        const row = entries.slice(i, i + perRow).map(([label, value]) => ({ label, lines: wrapText(latin(value), bold, 10.5, width - 12) }));
        const height = 20 + 13 * Math.max(...row.map((fact) => fact.lines.length));
        room(height);
        row.forEach(({ label, lines }, n) => {
          write(label, LEFT + n * width, y, 8, regular, MUTED);
          lines.forEach((line, at) => write(line, LEFT + n * width, y - 14 - at * 13, 10.5, bold));
        });
        y -= height;
      }
    },
    table: (columns: Column[], rows: string[][]) => {
      const cell = (value: string, { width, right }: Column, x: number, at: number, size: number, font: PDFFont, color = INK) =>
        right ? writeRight(value, x + width - 5, at, size, font, color) : write(value, x + 5, at, size, font, color);
      const header = () => {
        page.drawRectangle({ x: LEFT, y: y - 28, width: CONTENT, height: 28, color: BLACK });
        let x = LEFT;
        columns.forEach((column) => {
          const lines = wrapText(column.label, bold, 7.5, column.width - 10);
          lines.forEach((line, n) => cell(line, column, x, y - 16.5 + (lines.length - 1) * 4.5 - n * 9, 7.5, bold, rgb(1, 1, 1)));
          x += column.width;
        });
        y -= 28;
      };
      header();
      rows.forEach((values) => {
        const wrapped = values.map((value, n) => wrapText(latin(value), regular, 8.5, columns[n].width - 10));
        const height = Math.max(...wrapped.map((lines) => lines.length)) * 11 + 13;
        if (room(height)) header();
        let x = LEFT;
        wrapped.forEach((lines, n) => {
          lines.forEach((line, at) => cell(line, columns[n], x, y - 15 - at * 11, 8.5, regular));
          x += columns[n].width;
        });
        y -= height;
        page.drawLine({ start: { x: LEFT, y }, end: { x: LEFT + CONTENT, y }, thickness: 0.6, color: LINE });
      });
    },
    /** One amount that has to stand out. */
    amount: (label: string, value: string, boxed = false) => {
      room(44);
      if (boxed) page.drawRectangle({ x: LEFT, y: y - 25, width: CONTENT, height: 32, borderColor: BLACK, borderWidth: 1.2, color: rgb(1, 1, 1) });
      const edge = boxed ? 10 : 5;
      const at = boxed ? y - 13 : y - 20;
      write(label, LEFT + edge, at, boxed ? 10.5 : 12, bold, BLACK);
      writeRight(value, LEFT + CONTENT - edge, at, boxed ? 13 : 12, bold, BLACK);
      y -= 46;
    },
    save: async (note = '') => {
      const pages = pdf.getPages();
      pages.forEach((one, n) => {
        const line = [note, pages.length > 1 ? `Page ${n + 1} of ${pages.length}` : ''].filter(Boolean).join('  |  ');
        if (line) one.drawText(line, { x: LEFT, y: END - 14, size: 7, font: regular, color: MUTED });
      });
      return Buffer.from(await pdf.save());
    }
  };
};
