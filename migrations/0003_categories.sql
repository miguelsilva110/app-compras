CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`name` text NOT NULL,
	`emoji` text,
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `categories_group_idx` ON `categories` (`group_id`);--> statement-breakpoint
ALTER TABLE `products` ADD `category_id` text REFERENCES categories(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `emoji` text;--> statement-breakpoint
INSERT INTO `categories` (`id`, `group_id`, `name`, `emoji`) SELECT 'c_' || g.`id` || '_' || d.`column1`, g.`id`, d.`column2`, d.`column3` FROM `groups` g CROSS JOIN (VALUES (1, 'Laticínios', '🥛'), (2, 'Proteínas', '🥩'), (3, 'Fruta e legumes', '🥦'), (4, 'Cereais e massas', '🍝'), (5, 'Bebidas', '🥤'), (6, 'Casa e higiene', '🧴')) d;
