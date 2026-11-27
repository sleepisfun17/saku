CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`on_budget` integer DEFAULT true NOT NULL,
	`closed` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`external_id` text,
	CONSTRAINT "valid_account_type" CHECK("accounts"."type" in ('cash', 'checking', 'e_wallet', 'credit_card', 'savings', 'investment', 'other')),
	CONSTRAINT "valid_account_flags" CHECK("accounts"."on_budget" in (0, 1) and "accounts"."closed" in (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_external_id_unique` ON `accounts` (`external_id`);--> statement-breakpoint
CREATE TABLE `actual_allocations` (
	`external_id` text PRIMARY KEY NOT NULL,
	`cycle_id` integer NOT NULL,
	`category_id` text NOT NULL,
	`amount` integer NOT NULL,
	FOREIGN KEY (`cycle_id`) REFERENCES `pay_cycles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_actual_amount" CHECK(typeof("actual_allocations"."amount") = 'integer' and "actual_allocations"."amount" between -9007199254740991 and 9007199254740991)
);
--> statement-breakpoint
CREATE INDEX `actual_allocations_by_cycle` ON `actual_allocations` (`cycle_id`,`category_id`);--> statement-breakpoint
CREATE TABLE `budget_allocations` (
	`cycle_id` integer NOT NULL,
	`category_id` text NOT NULL,
	`amount` integer NOT NULL,
	PRIMARY KEY(`cycle_id`, `category_id`),
	FOREIGN KEY (`cycle_id`) REFERENCES `pay_cycles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_allocation_amount" CHECK(typeof("budget_allocations"."amount") = 'integer' and "budget_allocations"."amount" between -9007199254740991 and 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`name` text NOT NULL,
	`is_income` integer DEFAULT false NOT NULL,
	`hidden` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`external_id` text,
	FOREIGN KEY (`group_id`) REFERENCES `category_groups`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_external_id_unique` ON `categories` (`external_id`);--> statement-breakpoint
CREATE INDEX `categories_by_group` ON `categories` (`group_id`);--> statement-breakpoint
CREATE TABLE `category_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`is_income` integer DEFAULT false NOT NULL,
	`hidden` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`external_id` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_groups_external_id_unique` ON `category_groups` (`external_id`);--> statement-breakpoint
CREATE TABLE `category_rules` (
	`category_id` text PRIMARY KEY NOT NULL,
	`rollover_mode` text DEFAULT 'carry_over' NOT NULL,
	`sweep_target_id` text,
	`funding_goal_type` text DEFAULT 'none' NOT NULL,
	`funding_goal_amount` integer,
	`funding_target_date` text,
	`is_fixed_bill` integer DEFAULT false NOT NULL,
	`due_day` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sweep_target_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_rollover_rule" CHECK(("category_rules"."rollover_mode" in ('carry_over', 'reset_zero') and "category_rules"."sweep_target_id" is null) or ("category_rules"."rollover_mode" = 'sweep_to_category' and "category_rules"."sweep_target_id" is not null and "category_rules"."sweep_target_id" <> "category_rules"."category_id")),
	CONSTRAINT "valid_goal" CHECK(("category_rules"."funding_goal_type" = 'none' and "category_rules"."funding_goal_amount" is null and "category_rules"."funding_target_date" is null) or
    ("category_rules"."funding_goal_type" in ('fixed_per_cycle', 'cap_max', 'target_by_date') and typeof("category_rules"."funding_goal_amount") = 'integer' and "category_rules"."funding_goal_amount" between -9007199254740991 and 9007199254740991 and "category_rules"."funding_goal_amount" >= 0 and
      ("category_rules"."funding_goal_type" = 'target_by_date') = ("category_rules"."funding_target_date" is not null))),
	CONSTRAINT "valid_due_day" CHECK("category_rules"."is_fixed_bill" in (0, 1) and ("category_rules"."due_day" is null or ("category_rules"."is_fixed_bill" = 1 and typeof("category_rules"."due_day") = 'integer' and "category_rules"."due_day" between 1 and 31)))
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cycle_settings` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`payday_day` integer DEFAULT 25 NOT NULL,
	`weekend_rule` text DEFAULT 'exact' NOT NULL,
	`currency_symbol` text DEFAULT '¥' NOT NULL,
	`currency_decimals` integer DEFAULT 0 NOT NULL,
	`time_zone` text DEFAULT 'Asia/Tokyo' NOT NULL,
	CONSTRAINT "single_settings_row" CHECK("cycle_settings"."id" = 1),
	CONSTRAINT "valid_payday" CHECK(typeof("cycle_settings"."payday_day") = 'integer' and "cycle_settings"."payday_day" between 1 and 31),
	CONSTRAINT "valid_weekend_rule" CHECK("cycle_settings"."weekend_rule" in ('exact', 'previous_friday', 'next_monday')),
	CONSTRAINT "valid_currency_decimals" CHECK("cycle_settings"."currency_decimals" in (0, 1, 2))
);
--> statement-breakpoint
CREATE TABLE `pay_cycles` (
	`id` integer PRIMARY KEY NOT NULL,
	`nominal_month` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	CONSTRAINT "valid_cycle_range" CHECK("pay_cycles"."start_date" <= "pay_cycles"."end_date")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pay_cycles_nominal_month_unique` ON `pay_cycles` (`nominal_month`);--> statement-breakpoint
CREATE UNIQUE INDEX `pay_cycles_start_date_unique` ON `pay_cycles` (`start_date`);--> statement-breakpoint
CREATE TABLE `payee_rules` (
	`payee_id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	FOREIGN KEY (`payee_id`) REFERENCES `payees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `payees` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`transfer_account_id` text,
	`external_id` text,
	FOREIGN KEY (`transfer_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payees_external_id_unique` ON `payees` (`external_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`amount` integer NOT NULL,
	`payee_id` text,
	`category_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'uncleared' NOT NULL,
	`kind` text DEFAULT 'regular' NOT NULL,
	`is_split_parent` integer DEFAULT false NOT NULL,
	`parent_transaction_id` text,
	`transfer_transaction_id` text,
	`external_id` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`payee_id`) REFERENCES `payees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transfer_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "valid_transaction_amount" CHECK(typeof("transactions"."amount") = 'integer' and "transactions"."amount" between -9007199254740991 and 9007199254740991),
	CONSTRAINT "valid_transaction_status" CHECK("transactions"."status" in ('uncleared', 'cleared', 'reconciled')),
	CONSTRAINT "valid_transaction_kind" CHECK("transactions"."kind" in ('regular', 'transfer', 'utang', 'opening_balance')),
	CONSTRAINT "valid_transaction_links" CHECK(("transactions"."parent_transaction_id" is null or ("transactions"."parent_transaction_id" <> "transactions"."id" and "transactions"."is_split_parent" = 0)) and ("transactions"."transfer_transaction_id" is null or ("transactions"."transfer_transaction_id" <> "transactions"."id" and "transactions"."kind" = 'transfer')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_external_id_unique` ON `transactions` (`external_id`);--> statement-breakpoint
CREATE INDEX `transactions_by_date` ON `transactions` (`date`);--> statement-breakpoint
CREATE INDEX `transactions_by_account_date` ON `transactions` (`account_id`,`date`);--> statement-breakpoint
CREATE INDEX `transactions_by_parent` ON `transactions` (`parent_transaction_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `transaction_counterpart` ON `transactions` (`transfer_transaction_id`);--> statement-breakpoint
CREATE TABLE `utang_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`record_id` text NOT NULL,
	`date` text NOT NULL,
	`amount` integer NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`transaction_id` text,
	FOREIGN KEY (`record_id`) REFERENCES `utang_records`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_payment_amount" CHECK(typeof("utang_payments"."amount") = 'integer' and "utang_payments"."amount" between -9007199254740991 and 9007199254740991 and "utang_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `utang_payments_transaction_id_unique` ON `utang_payments` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `payments_by_record_date` ON `utang_payments` (`record_id`,`date`);--> statement-breakpoint
CREATE TABLE `utang_records` (
	`id` text PRIMARY KEY NOT NULL,
	`contact_id` text NOT NULL,
	`direction` text NOT NULL,
	`title` text NOT NULL,
	`principal_amount` integer NOT NULL,
	`remaining_amount` integer NOT NULL,
	`created_date` text NOT NULL,
	`due_date` text,
	`status` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`transaction_id` text,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_utang_amounts" CHECK(typeof("utang_records"."principal_amount") = 'integer' and "utang_records"."principal_amount" between -9007199254740991 and 9007199254740991 and typeof("utang_records"."remaining_amount") = 'integer' and "utang_records"."remaining_amount" between -9007199254740991 and 9007199254740991 and "utang_records"."principal_amount" > 0 and "utang_records"."remaining_amount" between 0 and "utang_records"."principal_amount"),
	CONSTRAINT "valid_utang_status" CHECK("utang_records"."status" = case when "utang_records"."remaining_amount" = 0 then 'settled' when "utang_records"."remaining_amount" = "utang_records"."principal_amount" then 'open' else 'partial' end),
	CONSTRAINT "valid_utang_direction" CHECK("utang_records"."direction" in ('lent', 'borrowed')),
	CONSTRAINT "valid_utang_due_date" CHECK("utang_records"."due_date" is null or "utang_records"."due_date" >= "utang_records"."created_date")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `utang_records_transaction_id_unique` ON `utang_records` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `utang_by_contact` ON `utang_records` (`contact_id`);