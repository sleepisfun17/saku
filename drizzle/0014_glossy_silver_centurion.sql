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
	CONSTRAINT "valid_recurrence" CHECK("__new_recurring_cash_entries"."interval" in ('weekly', 'monthly', 'yearly', 'payday') and "__new_recurring_cash_entries"."active" in (0, 1) and ("__new_recurring_cash_entries"."end_date" is null or "__new_recurring_cash_entries"."end_date" >= "__new_recurring_cash_entries"."start_date") and typeof("__new_recurring_cash_entries"."window_days") = 'integer' and "__new_recurring_cash_entries"."window_days" between 0 and 28 and "__new_recurring_cash_entries"."business_day_rule" in ('exact', 'previous_business_day', 'next_business_day'))
);
--> statement-breakpoint
INSERT INTO `__new_recurring_cash_entries`("id", "account_id", "title", "start_date", "end_date", "amount", "category_id", "interval", "window_days", "business_day_rule", "active") SELECT "id", "account_id", "title", "start_date", "end_date", "amount", "category_id", "interval", "window_days", "business_day_rule", "active" FROM `recurring_cash_entries`;--> statement-breakpoint
DROP TABLE `recurring_cash_entries`;--> statement-breakpoint
ALTER TABLE `__new_recurring_cash_entries` RENAME TO `recurring_cash_entries`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `recurring_cash_by_account` ON `recurring_cash_entries` (`account_id`);--> statement-breakpoint
ALTER TABLE `category_rule_history` ADD `funding_repeat_months` integer;--> statement-breakpoint
CREATE TABLE `__new_category_rules` (
	`category_id` text PRIMARY KEY NOT NULL,
	`rollover_mode` text DEFAULT 'carry_over' NOT NULL,
	`sweep_target_id` text,
	`funding_goal_type` text DEFAULT 'none' NOT NULL,
	`funding_goal_amount` integer,
	`funding_target_date` text,
	`funding_repeat_months` integer,
	`is_fixed_bill` integer DEFAULT false NOT NULL,
	`due_day` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sweep_target_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_rollover_rule" CHECK(("__new_category_rules"."rollover_mode" in ('carry_over', 'reset_zero') and "__new_category_rules"."sweep_target_id" is null) or ("__new_category_rules"."rollover_mode" = 'sweep_to_category' and "__new_category_rules"."sweep_target_id" is not null and "__new_category_rules"."sweep_target_id" <> "__new_category_rules"."category_id")),
	CONSTRAINT "valid_goal" CHECK(("__new_category_rules"."funding_goal_type" = 'none' and "__new_category_rules"."funding_goal_amount" is null and "__new_category_rules"."funding_target_date" is null) or
    ("__new_category_rules"."funding_goal_type" in ('fixed_per_cycle', 'cap_max', 'target_by_date') and typeof("__new_category_rules"."funding_goal_amount") = 'integer' and "__new_category_rules"."funding_goal_amount" between -9007199254740991 and 9007199254740991 and "__new_category_rules"."funding_goal_amount" >= 0 and
      ("__new_category_rules"."funding_goal_type" = 'target_by_date') = ("__new_category_rules"."funding_target_date" is not null))),
	CONSTRAINT "valid_goal_repeat" CHECK("__new_category_rules"."funding_repeat_months" is null or ("__new_category_rules"."funding_goal_type" = 'target_by_date' and typeof("__new_category_rules"."funding_repeat_months") = 'integer' and "__new_category_rules"."funding_repeat_months" between 1 and 24)),
	CONSTRAINT "valid_due_day" CHECK("__new_category_rules"."is_fixed_bill" in (0, 1) and ("__new_category_rules"."due_day" is null or ("__new_category_rules"."is_fixed_bill" = 1 and typeof("__new_category_rules"."due_day") = 'integer' and "__new_category_rules"."due_day" between 1 and 31)))
);
--> statement-breakpoint
INSERT INTO `__new_category_rules`("category_id", "rollover_mode", "sweep_target_id", "funding_goal_type", "funding_goal_amount", "funding_target_date", "funding_repeat_months", "is_fixed_bill", "due_day") SELECT "category_id", "rollover_mode", "sweep_target_id", "funding_goal_type", "funding_goal_amount", "funding_target_date", NULL, "is_fixed_bill", "due_day" FROM `category_rules`;--> statement-breakpoint
DROP TABLE `category_rules`;--> statement-breakpoint
ALTER TABLE `__new_category_rules` RENAME TO `category_rules`;