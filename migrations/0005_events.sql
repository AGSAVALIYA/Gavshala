CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`team_id` text,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`venue` text,
	`host` text,
	`lead_person_id` text,
	`note` text,
	`status` text DEFAULT 'open' NOT NULL,
	`closed_at` integer,
	`closed_by` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lead_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `events_from_idx` ON `events` (`from_date`);--> statement-breakpoint
CREATE TABLE `pledges` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`kind` text NOT NULL,
	`donor_name` text NOT NULL,
	`village` text,
	`phone` text,
	`item` text,
	`quantity` text,
	`amount_paise` integer DEFAULT 0 NOT NULL,
	`received_paise` integer DEFAULT 0 NOT NULL,
	`note` text,
	`status` text DEFAULT 'ok' NOT NULL,
	`cancel_reason` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `pledges_event_idx` ON `pledges` (`event_id`);--> statement-breakpoint
ALTER TABLE `donations` ADD `event_id` text REFERENCES events(id);--> statement-breakpoint
ALTER TABLE `duties` ADD `event_id` text REFERENCES events(id);--> statement-breakpoint
ALTER TABLE `duties` ADD `helper_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `expenses` ADD `event_id` text REFERENCES events(id);--> statement-breakpoint
ALTER TABLE `slip_books` ADD `event_id` text REFERENCES events(id);--> statement-breakpoint
-- Where the app is already set up, let the existing roles set up programs and events.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'events.manage' FROM `roles`
  WHERE `key` IN ('trustee', 'treasurer', 'manager', 'team_lead', 'event_lead');
