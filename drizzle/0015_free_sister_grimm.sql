PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_recurring_cash_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`title` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`amount` integer NOT NULL,
	`category_id` text,
	`interval` text NOT NULL,
	`window_days` integer DEFAULT 0 NOT NULL,
	`business_day_rule` text DEFAULT 'exact' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_recurring_cash_amount" CHECK(typeof("__new_recurring_cash_entries"."amount") = 'integer' and "__new_recurring_cash_entries"."amount" between -9007199254740991 and 9007199254740991 and "__new_recurring_cash_entries"."amount" <> 0),
	CONSTRAINT "valid_recurrence" CHECK("__new_recurring_cash_entries"."interval" in ('weekly', 'monthly', 'bimonthly', 'yearly', 'payday') and "__new_recurring_cash_entries"."active" in (0, 1) and ("__new_recurring_cash_entries"."end_date" is null or "__new_recurring_cash_entries"."end_date" >= "__new_recurring_cash_entries"."start_date") and typeof("__new_recurring_cash_entries"."window_days") = 'integer' and "__new_recurring_cash_entries"."window_days" between 0 and 28 and "__new_recurring_cash_entries"."business_day_rule" in ('exact', 'previous_business_day', 'next_business_day'))
);
--> statement-breakpoint
INSERT INTO `__new_recurring_cash_entries`("id", "account_id", "title", "start_date", "end_date", "amount", "category_id", "interval", "window_days", "business_day_rule", "active") SELECT "id", "account_id", "title", "start_date", "end_date", "amount", "category_id", "interval", "window_days", "business_day_rule", "active" FROM `recurring_cash_entries`;--> statement-breakpoint
DROP TABLE `recurring_cash_entries`;--> statement-breakpoint
ALTER TABLE `__new_recurring_cash_entries` RENAME TO `recurring_cash_entries`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `recurring_cash_by_account` ON `recurring_cash_entries` (`account_id`);