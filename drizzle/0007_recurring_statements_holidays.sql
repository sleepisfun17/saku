CREATE TABLE `recurring_cash_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`title` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`amount` integer NOT NULL,
	`category_id` text,
	`interval` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_recurring_cash_amount" CHECK(typeof("recurring_cash_entries"."amount") = 'integer' and "recurring_cash_entries"."amount" between -9007199254740991 and 9007199254740991 and "recurring_cash_entries"."amount" <> 0),
	CONSTRAINT "valid_recurrence" CHECK("recurring_cash_entries"."interval" in ('weekly', 'monthly', 'payday') and "recurring_cash_entries"."active" in (0, 1) and ("recurring_cash_entries"."end_date" is null or "recurring_cash_entries"."end_date" >= "recurring_cash_entries"."start_date"))
);
--> statement-breakpoint
CREATE INDEX `recurring_cash_by_account` ON `recurring_cash_entries` (`account_id`);--> statement-breakpoint
CREATE TABLE `recurring_cash_resolutions` (
	`schedule_id` text NOT NULL,
	`due_date` text NOT NULL,
	`transaction_id` text,
	PRIMARY KEY(`schedule_id`, `due_date`),
	FOREIGN KEY (`schedule_id`) REFERENCES `recurring_cash_entries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recurring_cash_resolutions_transaction_id_unique` ON `recurring_cash_resolutions` (`transaction_id`);--> statement-breakpoint
CREATE TABLE `statement_matches` (
	`account_id` text NOT NULL,
	`source_key` text NOT NULL,
	`transaction_id` text NOT NULL,
	PRIMARY KEY(`account_id`, `source_key`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `statement_matches_transaction_id_unique` ON `statement_matches` (`transaction_id`);--> statement-breakpoint
ALTER TABLE `cycle_settings` ADD `holiday_rule` text DEFAULT 'exact' NOT NULL;--> statement-breakpoint
ALTER TABLE `cycle_settings` ADD `holidays` text DEFAULT '[]' NOT NULL;