/** Checks on what the AI wrote. They run in code, so they hold whatever the AI or a customer says. */

const UNIT: Record<string, number> = {
  k: 1_000, hazar: 1_000, hazaar: 1_000, thousand: 1_000, 'ہزار': 1_000,
  lakh: 100_000, lac: 100_000, 'لاکھ': 100_000, million: 1_000_000, crore: 10_000_000, 'کروڑ': 10_000_000
};
const UNIT_WORDS = 'k(?![a-z])|hazaar|hazar|thousand|ہزار|lakh|lac(?![a-z])|لاکھ|million|crore|کروڑ';
const MONEY_BEFORE = 'rs\\.?|pkr|₨|\\$|usd';
const MONEY_AFTER = '\\/-|rs(?![a-z])|pkr|rupees?|rupay|rupaye|روپے|usd|dollars?';
const AMOUNT = new RegExp(
  `((?<![a-z])(?:${MONEY_BEFORE}))?\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${UNIT_WORDS})?\\s*(%|percent|فیصد|${MONEY_AFTER})?(\\s*(?:km|kms|kilomet\\w*|met(?:er|re)s?|m|ft|feet)(?![a-z]))?`, 'gi'
);
const RANGE = new RegExp(`(\\d[\\d,.]*)\\s*(-|–|to|se|سے)\\s*(\\d[\\d,.]*)\\s*(${UNIT_WORDS})`, 'gi');
const PHONE = /(?:\+|00)?92[\s-]?3\d{2}[\s-]?\d{7}|(?<!\d)0\d{2,3}[\s-]?\d{7,8}(?!\d)/g;

const latinDigits = (text: string) =>
  text.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/٪/g, '%');

/** Every price and percentage in a text, such as "45000" and "10%". A price in words comes back as "words". */
export const findAmounts = (text: string): string[] => {
  const found = new Set<string>();
  const rest = latinDigits(text).replace(PHONE, ' ').replace(RANGE, '$1$4 $2 $3$4')
    .replace(AMOUNT, (_all, before, digits, unit, after, distance) => {
      const value = Number(digits.replace(/,/g, '')) * (unit ? UNIT[unit.toLowerCase()] : 1);
      if (/^(%|percent|فیصد)$/i.test(after || '')) found.add(`${value}%`);
      else if (before || after || unit) found.add(String(value));
      else if (!distance && value >= 1000 && !(digits.length === 4 && value >= 1990 && value <= 2100)) found.add(String(value));
      return ' ';
    });
  if (/(?<![a-z])(hazaar|hazar|thousand|lakh|lac|crore)(?![a-z])|ہزار|لاکھ|کروڑ/i.test(rest)) found.add('words');
  return [...found];
};

export type Fact = { title: string; text: string };
export type PriceCheck = { amount: string; from: string[] };

/** Where each price in the reply comes from. An empty list means it is not in the checked information. */
export const checkPrices = (reply: string, facts: Fact[]): PriceCheck[] => {
  const known = facts.map((fact) => ({ title: fact.title, amounts: new Set(findAmounts(fact.text)) }));
  return findAmounts(reply).map((amount) => ({
    amount,
    from: amount === 'words' ? [] : known.filter((fact) => fact.amounts.has(amount)).map((fact) => fact.title)
  }));
};

/** Phone numbers, emails and identity card numbers are not needed to write a reply, so they do not leave the CRM. */
export const hidePrivate = (text: string) =>
  text
    .replace(/[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/gi, '[email]')
    .replace(/(?<!\d)\d{5}-?\d{7}-?\d(?!\d)/g, '[ID number]')
    .replace(PHONE, '[phone number]');

/** USD for one million tokens. Source: platform.claude.com/docs/en/about-claude/pricing, 1 January 2027. */
export const AI_MODELS: Record<string, { name: string; input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-haiku-5-5': { name: 'Haiku (cheapest)', input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-sonnet-5-6': { name: 'Sonnet (better, about 20 times the cost)', input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-opus-5-6': { name: 'Opus (strongest, about 40 times the cost)', input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }
};
export const DEFAULT_MODEL = 'claude-haiku-5-5';

type Usage = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
export const costOf = (model: string, usage: Usage) => {
  const price = AI_MODELS[model] || AI_MODELS['claude-opus-5-6'];
  return ((usage.input_tokens || 0) * price.input + (usage.output_tokens || 0) * price.output
    + (usage.cache_read_input_tokens || 0) * price.cacheRead + (usage.cache_creation_input_tokens || 0) * price.cacheWrite) / 1_000_000;
};
