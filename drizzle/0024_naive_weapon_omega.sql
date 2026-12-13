CREATE TABLE `profile_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`version_number` integer NOT NULL,
	`bio` text DEFAULT '' NOT NULL,
	`qa` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`locked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_versions_version_number_unique` ON `profile_versions` (`version_number`);