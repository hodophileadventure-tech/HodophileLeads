-- The company's bank accounts and wallets, so a voucher can say where the money came from. They start with a balance of 0.
-- An account that is already there is left alone. "Cash" is only added when there is no cash account yet, or the cash balance would be split in two.
-- Without any account the books are not set up yet, and the setup form offers these names.
INSERT INTO cash_accounts (name, sort_order)
SELECT wanted.name, (SELECT MAX(sort_order) FROM cash_accounts) + wanted.place
  FROM (VALUES
    ('Habib Bank DHA Phase V Branch', 1),
    ('Askari Bank DHA Phase V Branch', 2),
    ('Meezan Bank DHA Phase V Branch', 3),
    ('Easypaisa Account', 4),
    ('NayaPay Account', 5),
    ('Cash', 6)
  ) AS wanted(name, place)
 WHERE EXISTS (SELECT 1 FROM cash_accounts)
   AND NOT EXISTS (SELECT 1 FROM cash_accounts a WHERE LOWER(a.name) = LOWER(wanted.name) OR (wanted.name = 'Cash' AND a.name ILIKE '%cash%'));
