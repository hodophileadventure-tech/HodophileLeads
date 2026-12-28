require('ts-node/register/transpile-only');
require('dotenv').config();

const { generateQuotationNumber } = require('../src/services/quotation-number-service');

const parseCount = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required to run the concurrency smoke test.');
    process.exitCode = 1;
    return;
  }

  const count = parseCount(process.env.CONCURRENCY_COUNT, 20);
  console.log(`Running concurrency smoke test with ${count} parallel requests...`);

  const results = await Promise.all(
    Array.from({ length: count }, () => generateQuotationNumber())
  );

  const unique = new Set(results);
  const sorted = [...results].sort();

  console.log('Generated quotation numbers:');
  console.log(sorted.join('\n'));

  if (unique.size !== results.length) {
    console.error('Duplicate quotation numbers detected.');
    process.exitCode = 1;
    return;
  }

  console.log(`✅ All ${results.length} quotation numbers were unique.`);
}

main().catch((error) => {
  console.error('Concurrency smoke test failed:', error);
  process.exitCode = 1;
});