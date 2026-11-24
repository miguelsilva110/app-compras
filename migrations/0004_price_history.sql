CREATE TABLE `price_history` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`offer_id` text NOT NULL,
	`price_cents` integer NOT NULL,
	`price_per_base_cents` real NOT NULL,
	`recorded_at` text NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`offer_id`) REFERENCES `offers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `price_history_offer_idx` ON `price_history` (`offer_id`,`recorded_at`);--> statement-breakpoint
ALTER TABLE `offers` ADD `previous_price_cents` integer;--> statement-breakpoint
ALTER TABLE `offers` ADD `price_changed_at` text;--> statement-breakpoint
INSERT INTO `price_history` (`id`, `group_id`, `offer_id`, `price_cents`, `price_per_base_cents`, `recorded_at`) SELECT 'ph_' || `id`, `group_id`, `id`, `price_cents`, `price_per_base_cents`, `updated_at` FROM `offers`;
