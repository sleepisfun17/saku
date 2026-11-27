CREATE TABLE `planned_cash_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`title` text NOT NULL,
	`due_date` text NOT NULL,
	`amount` integer NOT NULL,
	`category_id` text,
	`transaction_id` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_planned_cash_amount" CHECK(typeof("planned_cash_entries"."amount") = 'integer' and "planned_cash_entries"."amount" between -9007199254740991 and 9007199254740991 and "planned_cash_entries"."amount" <> 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `planned_cash_entries_transaction_id_unique` ON `planned_cash_entries` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `planned_cash_entries_by_account` ON `planned_cash_entries` (`account_id`,`due_date`);