ALTER TABLE `cycle_settings` ADD `holiday_country` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `cycle_settings` ADD `public_holidays` text DEFAULT '[]' NOT NULL;