CREATE TABLE `ai_profile_note_events` (
	`id` text PRIMARY KEY NOT NULL,
	`note_id` text NOT NULL,
	`op` text NOT NULL,
	`text` text NOT NULL,
	`reason` text,
	`entry_version_id` text,
	`ai_call_id` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`note_id`) REFERENCES `ai_profile_notes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entry_version_id`) REFERENCES `entry_versions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ai_call_id`) REFERENCES `ai_calls`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_profile_note_events_note_id_idx` ON `ai_profile_note_events` (`note_id`);--> statement-breakpoint
CREATE TABLE `ai_profile_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`status` text DEFAULT 'live' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
