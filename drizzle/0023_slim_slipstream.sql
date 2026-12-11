ALTER TABLE `notifications_sent` ADD `snooze_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `notifications_sent` ADD `snoozed_until` integer;--> statement-breakpoint
ALTER TABLE `notifications_sent` ADD `opened_at` integer;--> statement-breakpoint
ALTER TABLE `notifications_sent` ADD `dismissed_at` integer;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD `notify_hour_weekend` integer DEFAULT 21 NOT NULL;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD `notify_minute_weekend` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `push_subscriptions` SET `notify_hour_weekend` = `notify_hour`, `notify_minute_weekend` = `notify_minute`;
