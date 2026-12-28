-- A travel day can have its night on the way, which needs a hotel of its own.
ALTER TABLE crm_day_blocks ADD COLUMN IF NOT EXISTS night_in VARCHAR(120);
UPDATE crm_day_blocks SET night_in = 'Chilas' WHERE day_type = 'start' AND title = 'Islamabad to Chilas' AND night_in IS NULL;
UPDATE crm_day_blocks SET night_in = 'Mingora' WHERE day_type = 'return' AND title = 'Kalam to Mingora' AND night_in IS NULL;

-- Places that have hotels in the directory but were not in the list of cities yet.
INSERT INTO crm_destinations (name, slug)
SELECT v.name, v.slug FROM (VALUES ('Hunza', 'hunza'), ('Fairy Meadows', 'fairy-meadows'), ('Khaplu', 'khaplu')) AS v(name, slug)
WHERE NOT EXISTS (SELECT 1 FROM crm_destinations d WHERE LOWER(TRIM(d.name)) = LOWER(v.name))
ON CONFLICT DO NOTHING;
