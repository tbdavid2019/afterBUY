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
