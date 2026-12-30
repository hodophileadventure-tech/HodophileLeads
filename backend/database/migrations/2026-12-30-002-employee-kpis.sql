-- Monthly KPIs of employees. The KPIs themselves are in backend/src/services/kpi-definitions.ts.
-- Which list of KPIs an employee has. Without a row it follows from the employee's role; an empty job means none.
CREATE TABLE IF NOT EXISTS kpi_employees (
  employee_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  job VARCHAR(40) NOT NULL
);

-- Targets that are agreed with one employee, such as the number of bookings in a month.
CREATE TABLE IF NOT EXISTS kpi_targets (
  employee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kpi_key VARCHAR(60) NOT NULL,
  target NUMERIC(14, 2) NOT NULL,
  PRIMARY KEY (employee_id, kpi_key)
);

-- What an admin fills in for a month, for the KPIs that the CRM cannot work out.
CREATE TABLE IF NOT EXISTS kpi_results (
  employee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  kpi_key VARCHAR(60) NOT NULL,
  value NUMERIC(14, 2) NOT NULL,
  entered_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (employee_id, month, kpi_key)
);

-- When a reported issue was solved. For older issues the last change is the best that is known.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'issues' AND column_name = 'resolved_at') THEN
    ALTER TABLE issues ADD COLUMN resolved_at TIMESTAMP;
    UPDATE issues SET resolved_at = updated_at WHERE status IN ('fixed', 'closed');
  END IF;
END $$;
