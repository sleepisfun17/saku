ALTER TABLE `accounts` ADD `backup_account_id` text REFERENCES `accounts`(`id`) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `transactions` ADD `covers_transaction_id` text REFERENCES `transactions`(`id`) ON DELETE SET NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `transaction_cover` ON `transactions` (`covers_transaction_id`);