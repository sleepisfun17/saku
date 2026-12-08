ALTER TABLE `cycle_settings` ADD `settings_reviewed` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `cycle_settings` ADD `setup_dismissed` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `cycle_settings` SET `settings_reviewed` = 1 WHERE EXISTS (SELECT 1 FROM `accounts`);
