-- ============================================================
-- Optional demo data. Run AFTER schema.sql:
--   mysql -u <your_user> -p point_bridge < database/seed.sql
-- Safe to run more than once (uses INSERT IGNORE and NOT EXISTS checks).
-- ============================================================
USE point_bridge;

-- Demo shops with placeholder wallet addresses.
-- Their API keys are random hashes that nobody knows, so these shops cannot record purchases.
-- To test shop actions, register a shop through POST /api/shops with your admin key.
INSERT IGNORE INTO shops (name, category, wallet_address, api_key_hash, status) VALUES
  ('Demo Cafe A', 'Cafe', '0x000000000000000000000000000000000000000a', SHA2(UUID(), 256), 'APPROVED'),
  ('Demo Restaurant B', 'Restaurant', '0x000000000000000000000000000000000000000b', SHA2(UUID(), 256), 'APPROVED');

INSERT INTO rewards (shop_id, name, description, points_required)
SELECT s.id, 'Free coffee', 'One regular hot coffee', 50
FROM shops s
WHERE s.name = 'Demo Cafe A'
  AND NOT EXISTS (SELECT 1 FROM rewards r WHERE r.name = 'Free coffee');

INSERT INTO rewards (shop_id, name, description, points_required)
SELECT s.id, 'Dessert discount', 'Any dessert at no charge', 120
FROM shops s
WHERE s.name = 'Demo Restaurant B'
  AND NOT EXISTS (SELECT 1 FROM rewards r WHERE r.name = 'Dessert discount');
