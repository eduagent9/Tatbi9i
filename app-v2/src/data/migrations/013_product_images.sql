-- Keep up to five ordered local product photos without replacing legacy primary image storage.
CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  image_local_uri TEXT NOT NULL,
  sort_order INTEGER NOT NULL CHECK (sort_order BETWEEN 0 AND 4),
  created_at TEXT NOT NULL,
  UNIQUE(product_id, sort_order)
);
CREATE INDEX IF NOT EXISTS idx_product_images_product_order
  ON product_images(product_id, sort_order);