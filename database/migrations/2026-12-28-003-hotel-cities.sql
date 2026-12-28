-- Cities from the hotel price list that could not be chosen in a quotation yet.
INSERT INTO crm_destinations (name, slug)
SELECT v.name, v.slug FROM (VALUES ('Astore', 'astore'), ('Balakot', 'balakot'), ('Besham', 'besham'), ('Chilas', 'chilas')) AS v(name, slug)
WHERE NOT EXISTS (SELECT 1 FROM crm_destinations d WHERE LOWER(TRIM(d.name)) = LOWER(v.name))
ON CONFLICT DO NOTHING;
