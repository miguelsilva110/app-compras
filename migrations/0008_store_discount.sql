ALTER TABLE `stores` ADD `discount_percent` real;--> statement-breakpoint
ALTER TABLE `stores` ADD `discount_until` text;--> statement-breakpoint
ALTER TABLE `stores` ADD `discount_note` text DEFAULT '' NOT NULL;