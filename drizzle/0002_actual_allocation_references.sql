CREATE TABLE `actual_allocation_references` (
	`external_id` text PRIMARY KEY NOT NULL,
	`cycle_id` integer NOT NULL,
	`category_id` text,
	`source_category_id` text,
	`source_category_name` text,
	`source_amount` integer NOT NULL,
	`source_carryover` integer NOT NULL,
	`reason` text NOT NULL,
	FOREIGN KEY (`cycle_id`) REFERENCES `pay_cycles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_actual_reference_amount" CHECK(typeof("actual_allocation_references"."source_amount") = 'integer' and "actual_allocation_references"."source_amount" between -9007199254740991 and 9007199254740991),
	CONSTRAINT "valid_actual_reference_reason" CHECK(("actual_allocation_references"."reason" = 'income' and "actual_allocation_references"."category_id" is not null) or ("actual_allocation_references"."reason" = 'missing_category' and "actual_allocation_references"."category_id" is null))
);
--> statement-breakpoint
CREATE INDEX `actual_allocation_references_by_cycle` ON `actual_allocation_references` (`cycle_id`);