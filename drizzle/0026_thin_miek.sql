CREATE TABLE `ai_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`started_at` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`feature` text NOT NULL,
	`outcome` text NOT NULL,
	`system_hash` text,
	`user_text` text,
	`placeholders` integer DEFAULT false NOT NULL,
	`response_text` text,
	`stop_reason` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`cache_read_tokens` integer,
	`cache_write_tokens` integer,
	`thinking_tokens` integer,
	`audio_ms` integer,
	`audio_bytes` integer,
	`cost_usd` real,
	`credits` real,
	`meta` text,
	FOREIGN KEY (`system_hash`) REFERENCES `ai_system_prompts`(`hash`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_calls_started_at_idx` ON `ai_calls` (`started_at`);--> statement-breakpoint
CREATE TABLE `ai_system_prompts` (
	`hash` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`created_at` integer NOT NULL
);
