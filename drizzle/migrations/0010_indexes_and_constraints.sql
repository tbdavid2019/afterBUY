-- Deduplicate any pre-existing (stock_id, user_id) memberships before adding the unique constraint.
-- Keeps the highest-privilege role (owner > admin > member > viewer) and earliest created_at.
DELETE FROM stock_members
WHERE id NOT IN (
  SELECT id FROM (
    SELECT
      id,
      ROW_NUMBER() OVER (
        PARTITION BY stock_id, user_id
        ORDER BY
          CASE role
            WHEN 'owner' THEN 0
            WHEN 'admin' THEN 1
            WHEN 'member' THEN 2
            ELSE 3
          END,
          created_at ASC,
          id ASC
      ) AS rn
    FROM stock_members
  )
  WHERE rn = 1
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_items_stock_deleted ON items (stock_id, deleted_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_items_user_deleted ON items (user_id, deleted_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_stock_members_user ON stock_members (user_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_members_stock_user ON stock_members (stock_id, user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_item_history_item_replaced ON item_history (item_id, replaced_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_passkey_credentials_user ON passkey_credentials (user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions (user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys (user_id);
