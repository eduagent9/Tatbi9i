ALTER TABLE product_returns ADD COLUMN refund_vehicle_id TEXT REFERENCES vehicles(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_product_returns_refund_vehicle ON product_returns(refund_vehicle_id, created_at);
