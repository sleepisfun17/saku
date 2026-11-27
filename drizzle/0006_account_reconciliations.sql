CREATE TABLE `account_reconciliations` (
	`account_id` text NOT NULL,
	`statement_date` text NOT NULL,
	`statement_balance` integer NOT NULL,
	PRIMARY KEY(`account_id`, `statement_date`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "valid_statement_balance" CHECK(typeof("account_reconciliations"."statement_balance") = 'integer' and "account_reconciliations"."statement_balance" between -9007199254740991 and 9007199254740991)
);
