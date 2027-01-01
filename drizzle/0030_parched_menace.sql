CREATE TABLE `recordings` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`journal_date` text NOT NULL,
	`field` text NOT NULL,
	`source` text NOT NULL,
	`mime` text NOT NULL,
	`ext` text NOT NULL,
	`bytes` integer NOT NULL,
	`audio_ms` integer,
	`transcript` text,
	`corrected` integer DEFAULT false NOT NULL,
	`retranscript` text,
	`retranscript_corrected` integer
);
--> statement-breakpoint
CREATE INDEX `recordings_created_at_idx` ON `recordings` (`created_at`);