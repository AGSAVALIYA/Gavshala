CREATE TABLE `cash_handovers` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`person_id` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`to` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`decided_at` integer,
	`decided_by` text,
	`reject_reason` text,
	`note` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cash_handovers_person_idx` ON `cash_handovers` (`person_id`);--> statement-breakpoint
CREATE TABLE `donations` (
	`id` text PRIMARY KEY NOT NULL,
	`book_id` text,
	`slip_no` integer,
	`date` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`donor_name` text,
	`village` text,
	`phone` text,
	`pan` text,
	`purpose_id` text,
	`mode` text NOT NULL,
	`reference` text,
	`collected_by` text NOT NULL,
	`note` text,
	`status` text DEFAULT 'ok' NOT NULL,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancel_reason` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `slip_books`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purpose_id`) REFERENCES `master_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`collected_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `donations_slip_idx` ON `donations` (`book_id`,`slip_no`);--> statement-breakpoint
CREATE INDEX `donations_date_idx` ON `donations` (`date`);--> statement-breakpoint
CREATE INDEX `donations_collected_by_idx` ON `donations` (`collected_by`);--> statement-breakpoint
CREATE TABLE `slip_books` (
	`id` text PRIMARY KEY NOT NULL,
	`book_no` text NOT NULL,
	`from_no` integer NOT NULL,
	`to_no` integer NOT NULL,
	`cycle` text NOT NULL,
	`holder_id` text,
	`given_on` text,
	`status` text DEFAULT 'stock' NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`holder_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `slip_books_no_idx` ON `slip_books` (`cycle`,`book_no`);--> statement-breakpoint
CREATE INDEX `slip_books_holder_idx` ON `slip_books` (`holder_id`);--> statement-breakpoint
-- What a donation is for. The admin can add to this list or hide items.
INSERT INTO `master_items` (`id`, `list`, `key`, `name_gu`, `name_en`, `flags`, `sort_order`, `is_active`, `created_at`, `updated_at`) VALUES
  ('donation_purpose:general', 'donation_purpose', NULL, 'ગૌ સેવા', 'Cow service (general)', '{}', 1, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('donation_purpose:fodder', 'donation_purpose', NULL, 'ઘાસચારો', 'Fodder', '{}', 2, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('donation_purpose:medical', 'donation_purpose', NULL, 'દવા અને સારવાર', 'Medicine and treatment', '{}', 3, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('donation_purpose:tithi', 'donation_purpose', NULL, 'તિથિ દાન', 'Tithi donation', '{}', 4, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('donation_purpose:building', 'donation_purpose', NULL, 'બાંધકામ', 'Building work', '{}', 5, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('donation_purpose:dhun', 'donation_purpose', NULL, 'ધૂન', 'Dhun program', '{}', 6, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('donation_purpose:other', 'donation_purpose', NULL, 'બીજું', 'Other', '{}', 7, 1, unixepoch() * 1000, unixepoch() * 1000);
--> statement-breakpoint
-- Where the app is already set up, give the existing roles their slip-book rights.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'slips.fill' FROM `roles`
  WHERE `key` IN ('trustee', 'treasurer', 'manager', 'team_lead', 'event_lead', 'volunteer');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'slips.view_all' FROM `roles` WHERE `key` IN ('trustee', 'treasurer', 'manager');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'slips.manage' FROM `roles` WHERE `key` IN ('treasurer', 'manager');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'cash.confirm' FROM `roles` WHERE `key` IN ('trustee', 'treasurer');
