CREATE TABLE `groups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `group_members` (
	`group_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`joined_at` text NOT NULL,
	PRIMARY KEY(`group_id`, `user_id`),
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `group_members_user_idx` ON `group_members` (`user_id`);--> statement-breakpoint
INSERT INTO `groups` (`id`, `name`, `created_at`) SELECT 'g_' || `id`, `name`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM `users`;--> statement-breakpoint
INSERT INTO `group_members` (`group_id`, `user_id`, `role`, `joined_at`) SELECT 'g_' || `id`, `id`, 'owner', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM `users`;--> statement-breakpoint
ALTER TABLE `stores` ADD `group_id` text REFERENCES groups(id) ON DELETE CASCADE;--> statement-breakpoint
UPDATE `stores` SET `group_id` = 'g_' || `user_id`;--> statement-breakpoint
ALTER TABLE `products` ADD `group_id` text REFERENCES groups(id) ON DELETE CASCADE;--> statement-breakpoint
UPDATE `products` SET `group_id` = 'g_' || `user_id`;--> statement-breakpoint
ALTER TABLE `offers` ADD `group_id` text REFERENCES groups(id) ON DELETE CASCADE;--> statement-breakpoint
UPDATE `offers` SET `group_id` = 'g_' || `user_id`;--> statement-breakpoint
ALTER TABLE `choices` ADD `group_id` text REFERENCES groups(id) ON DELETE CASCADE;--> statement-breakpoint
UPDATE `choices` SET `group_id` = 'g_' || `user_id`;--> statement-breakpoint
ALTER TABLE `list_items` ADD `group_id` text REFERENCES groups(id) ON DELETE CASCADE;--> statement-breakpoint
UPDATE `list_items` SET `group_id` = 'g_' || `user_id`;--> statement-breakpoint
DROP INDEX `offers_unique_key`;--> statement-breakpoint
CREATE UNIQUE INDEX `offers_unique_key` ON `offers` (`group_id`,`product_id`,`store_id`,`brand_norm`,`pack_qty_base`);--> statement-breakpoint
CREATE UNIQUE INDEX `choices_group_product` ON `choices` (`group_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `stores_group_idx` ON `stores` (`group_id`);--> statement-breakpoint
CREATE INDEX `products_group_idx` ON `products` (`group_id`);--> statement-breakpoint
CREATE INDEX `offers_group_idx` ON `offers` (`group_id`);--> statement-breakpoint
CREATE INDEX `list_items_group_idx` ON `list_items` (`group_id`);
