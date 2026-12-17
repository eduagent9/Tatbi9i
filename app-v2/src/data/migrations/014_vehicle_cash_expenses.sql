ALTER TABLE expenses ADD COLUMN vehicle_id TEXT REFERENCES vehicles(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_expenses_vehicle_time ON expenses(vehicle_id, occurred_at);

-- Repair open vehicle-day expected cash totals created before atomic cash tracking.
UPDATE vehicle_day_sessions
SET expected_cash_minor = COALESCE(opening_cash_minor,0) + COALESCE((
  SELECT SUM(cs.expected_cash_minor)
  FROM cash_sessions cs
  WHERE cs.vehicle_id=vehicle_day_sessions.vehicle_id
    AND cs.user_id=vehicle_day_sessions.responsible_user_id
    AND cs.status='open'
    AND date(cs.opened_at,'localtime')=vehicle_day_sessions.business_date
),0)
WHERE status='open';
