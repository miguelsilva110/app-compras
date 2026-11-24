CREATE TABLE `purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`trip_id` text NOT NULL,
	`product_id` text,
	`product_name` text NOT NULL,
	`store_id` text,
	`store_name` text,
	`qty` real NOT NULL,
	`unit_price_cents` integer,
	`bought_at` text NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `purchases_group_bought_idx` ON `purchases` (`group_id`,`bought_at`);--> statement-breakpoint
CREATE INDEX `purchases_trip_idx` ON `purchases` (`trip_id`);