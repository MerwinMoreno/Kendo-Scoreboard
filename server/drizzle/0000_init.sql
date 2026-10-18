CREATE TABLE `backups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`path` text NOT NULL,
	`created_at` integer NOT NULL,
	`size_bytes` integer,
	`ok` integer NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE TABLE `brackets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`division_id` integer NOT NULL,
	`size` integer NOT NULL,
	`seeding_mode` text NOT NULL,
	`generated_at` integer NOT NULL,
	FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brackets_division_id_unique` ON `brackets` (`division_id`);--> statement-breakpoint
CREATE TABLE `courts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tournament_id` integer NOT NULL,
	`number` integer NOT NULL,
	`name` text,
	`current_match_id` integer,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`current_match_id`) REFERENCES `matches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `courts_tournament_number_uq` ON `courts` (`tournament_id`,`number`);--> statement-breakpoint
CREATE TABLE `division_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`division_id` integer NOT NULL,
	`player_id` integer NOT NULL,
	`seed` integer,
	`withdrawn` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `division_entries_division_idx` ON `division_entries` (`division_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `division_entries_division_player_uq` ON `division_entries` (`division_id`,`player_id`);--> statement-breakpoint
CREATE TABLE `divisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tournament_id` integer NOT NULL,
	`name` text NOT NULL,
	`rules_json` text NOT NULL,
	`status` text DEFAULT 'setup' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `divisions_tournament_idx` ON `divisions` (`tournament_id`);--> statement-breakpoint
CREATE TABLE `match_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`match_id` integer NOT NULL,
	`court_id` integer,
	`seq` integer NOT NULL,
	`bout_index` integer DEFAULT 0 NOT NULL,
	`type` text NOT NULL,
	`payload_json` text NOT NULL,
	`caused_by_seq` integer,
	`client_cmd_id` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`match_id`) REFERENCES `matches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `match_events_match_seq_uq` ON `match_events` (`match_id`,`seq`);--> statement-breakpoint
CREATE INDEX `match_events_cmd_idx` ON `match_events` (`client_cmd_id`);--> statement-breakpoint
CREATE INDEX `match_events_court_idx` ON `match_events` (`court_id`);--> statement-breakpoint
CREATE TABLE `matches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tournament_id` integer NOT NULL,
	`division_id` integer,
	`bracket_id` integer,
	`round` integer,
	`slot` integer,
	`format` text DEFAULT 'individual' NOT NULL,
	`red_entry_id` integer,
	`white_entry_id` integer,
	`next_match_id` integer,
	`next_side` text,
	`court_id` integer,
	`queue_position` integer,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`winner_side` text,
	`result_type` text,
	`match_number` integer,
	`state_json` text,
	`last_seq` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`completed_at` integer,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bracket_id`) REFERENCES `brackets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`red_entry_id`) REFERENCES `division_entries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`white_entry_id`) REFERENCES `division_entries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`next_match_id`) REFERENCES `matches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`court_id`) REFERENCES `courts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `matches_division_idx` ON `matches` (`division_id`);--> statement-breakpoint
CREATE INDEX `matches_court_queue_idx` ON `matches` (`court_id`,`status`,`queue_position`);--> statement-breakpoint
CREATE INDEX `matches_status_idx` ON `matches` (`status`);--> statement-breakpoint
CREATE INDEX `matches_next_idx` ON `matches` (`next_match_id`);--> statement-breakpoint
CREATE TABLE `players` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tournament_id` integer NOT NULL,
	`name` text NOT NULL,
	`dojo` text DEFAULT '' NOT NULL,
	`rank` text,
	`notes` text,
	`normalized_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `players_tournament_key_idx` ON `players` (`tournament_id`,`normalized_key`);--> statement-breakpoint
CREATE TABLE `tournaments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`event_date` text,
	`court_count` integer DEFAULT 4 NOT NULL,
	`settings_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
