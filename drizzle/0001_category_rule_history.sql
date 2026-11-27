CREATE TABLE `category_rule_history` (
	`category_id` text NOT NULL,
	`ending_before` text NOT NULL,
	`rollover_mode` text NOT NULL,
	`sweep_target_id` text,
	`funding_goal_type` text NOT NULL,
	`funding_goal_amount` integer,
	`funding_target_date` text,
	`is_fixed_bill` integer NOT NULL,
	`due_day` integer,
	PRIMARY KEY(`category_id`, `ending_before`),
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sweep_target_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_historical_goal_amount" CHECK("category_rule_history"."funding_goal_amount" is null or (typeof("category_rule_history"."funding_goal_amount") = 'integer' and "category_rule_history"."funding_goal_amount" between -9007199254740991 and 9007199254740991 and "category_rule_history"."funding_goal_amount" >= 0))
);
