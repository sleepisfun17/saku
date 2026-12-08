PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_cycle_settings` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`payday_day` integer DEFAULT 25 NOT NULL,
	`weekend_rule` text DEFAULT 'exact' NOT NULL,
	`currency_symbol` text DEFAULT '¥' NOT NULL,
	`currency_decimals` integer DEFAULT 0 NOT NULL,
	`time_zone` text DEFAULT 'Asia/Tokyo' NOT NULL,
	`holiday_rule` text DEFAULT 'exact' NOT NULL,
	`holidays` text DEFAULT '[]' NOT NULL,
	`holiday_country` text DEFAULT 'manual' NOT NULL,
	`public_holidays` text DEFAULT '[]' NOT NULL,
	`date_format` text DEFAULT 'yyyy/MM/dd' NOT NULL,
	CONSTRAINT "single_settings_row" CHECK("__new_cycle_settings"."id" = 1),
	CONSTRAINT "valid_payday" CHECK(typeof("__new_cycle_settings"."payday_day") = 'integer' and "__new_cycle_settings"."payday_day" between 1 and 31),
	CONSTRAINT "valid_weekend_rule" CHECK("__new_cycle_settings"."weekend_rule" in ('exact', 'previous_friday', 'next_monday')),
	CONSTRAINT "valid_currency_decimals" CHECK("__new_cycle_settings"."currency_decimals" in (0, 1, 2)),
	CONSTRAINT "valid_date_format" CHECK("__new_cycle_settings"."date_format" in ('yyyy/MM/dd', 'yyyy-MM-dd', 'yyyyMMdd', 'dd/MM/yyyy', 'MM/dd/yyyy', 'locale'))
);
--> statement-breakpoint
INSERT INTO `__new_cycle_settings`("id", "payday_day", "weekend_rule", "currency_symbol", "currency_decimals", "time_zone", "holiday_rule", "holidays", "holiday_country", "public_holidays", "date_format") SELECT "id", "payday_day", "weekend_rule", "currency_symbol", "currency_decimals", "time_zone", "holiday_rule", "holidays", "holiday_country", "public_holidays", 'yyyy/MM/dd' FROM `cycle_settings`;--> statement-breakpoint
DROP TABLE `cycle_settings`;--> statement-breakpoint
ALTER TABLE `__new_cycle_settings` RENAME TO `cycle_settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;