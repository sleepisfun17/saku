CREATE TABLE `utang_account_links` (
	`account_id` text PRIMARY KEY NOT NULL,
	`contact_id` text NOT NULL,
	`direction` text NOT NULL,
	`due_date` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_utang_account_direction" CHECK("utang_account_links"."direction" in ('lent', 'borrowed'))
);
