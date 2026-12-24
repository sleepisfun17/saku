CREATE TABLE `recurring_cash_month_amounts` (
	`schedule_id` text NOT NULL,
	`month` integer NOT NULL,
	`amount` integer NOT NULL,
	PRIMARY KEY(`schedule_id`, `month`),
	FOREIGN KEY (`schedule_id`) REFERENCES `recurring_cash_entries`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_month_amount" CHECK(typeof("recurring_cash_month_amounts"."month") = 'integer' and "recurring_cash_month_amounts"."month" between 1 and 12 and typeof("recurring_cash_month_amounts"."amount") = 'integer' and "recurring_cash_month_amounts"."amount" between -9007199254740991 and 9007199254740991 and "recurring_cash_month_amounts"."amount" <> 0)
);
