CREATE TABLE `sidebar_account_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `accounts` ADD `sidebar_group_id` text REFERENCES `sidebar_account_groups`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE `accounts` ADD `sidebar_order` integer;
