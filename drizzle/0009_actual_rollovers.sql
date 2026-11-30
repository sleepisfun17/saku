ALTER TABLE `actual_allocations` ADD COLUMN `source_carryover` integer
  CONSTRAINT `valid_actual_carryover` CHECK (`source_carryover` in (0, 1));--> statement-breakpoint
ALTER TABLE `categories` ADD COLUMN `actual_rollover_through_cycle_id` integer REFERENCES `pay_cycles`(`id`);
