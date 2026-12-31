-- The heading a voucher was given, such as Office expense. Without one, the kind of voucher is its heading.
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS title VARCHAR(80);
