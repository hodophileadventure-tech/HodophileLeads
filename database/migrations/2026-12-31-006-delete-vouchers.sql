-- A deleted voucher is gone from every page and report. The record is kept, so its number is not used again.
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS deleted_by_name VARCHAR(255) NOT NULL DEFAULT '';
