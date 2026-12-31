-- Every client payment gets a receipt number, in the order in which it was added.
CREATE SEQUENCE IF NOT EXISTS payment_receipt_seq;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS receipt_number INTEGER;
UPDATE payments p SET receipt_number = n.number
FROM (SELECT id, (SELECT COALESCE(MAX(receipt_number), 0) FROM payments) + ROW_NUMBER() OVER (ORDER BY created_at, id) AS number FROM payments WHERE receipt_number IS NULL) n
WHERE n.id = p.id;
SELECT setval('payment_receipt_seq', GREATEST((SELECT COALESCE(MAX(receipt_number), 0) FROM payments), (SELECT last_value FROM payment_receipt_seq)) + 1, false);
ALTER TABLE payments ALTER COLUMN receipt_number SET DEFAULT nextval('payment_receipt_seq');
CREATE UNIQUE INDEX IF NOT EXISTS payments_receipt_number ON payments (receipt_number);
