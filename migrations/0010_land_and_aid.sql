CREATE TABLE `aid_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`place_id` text,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`animal_days` integer NOT NULL,
	`rate_paise` integer NOT NULL,
	`expected_paise` integer NOT NULL,
	`applied_on` text NOT NULL,
	`application_no` text,
	`status` text DEFAULT 'applied' NOT NULL,
	`received_paise` integer,
	`received_on` text,
	`reject_reason` text,
	`note` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `aid_claims_from_idx` ON `aid_claims` (`from_date`);--> statement-breakpoint
CREATE TABLE `land_parcels` (
	`id` text PRIMARY KEY NOT NULL,
	`place_id` text NOT NULL,
	`name` text NOT NULL,
	`survey_no` text,
	`village` text,
	`area_value` integer NOT NULL,
	`area_unit` text NOT NULL,
	`ownership` text DEFAULT 'owned' NOT NULL,
	`from_whom` text,
	`note` text,
	`uses` text DEFAULT '[]' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `places` ADD `lat` real;--> statement-breakpoint
ALTER TABLE `places` ADD `lng` real;
--> statement-breakpoint
-- What land is used for. The admin can add to this list or hide items.
INSERT INTO `master_items` (`id`, `list`, `key`, `name_gu`, `name_en`, `flags`, `sort_order`, `is_active`, `created_at`, `updated_at`) VALUES
  ('land_use:shed', 'land_use', 'shed', 'ગાયોનો શેડ', 'Cow shed', '{}', 1, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('land_use:fodder', 'land_use', 'fodder', 'ઘાસચારાનું વાવેતર', 'Fodder crop', '{}', 2, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('land_use:grazing', 'land_use', 'grazing', 'ચરવાની જગ્યા', 'Grazing ground', '{}', 3, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('land_use:godown', 'land_use', 'godown', 'ગોડાઉન', 'Godown', '{}', 4, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('land_use:water', 'land_use', 'water', 'પાણી (કૂવો, બોર, અવેડો)', 'Water (well, bore, trough)', '{}', 5, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('land_use:building', 'land_use', 'building', 'મકાન અને ઓફિસ', 'Buildings and office', '{}', 6, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('land_use:temple', 'land_use', 'temple', 'મંદિર અને સભા મંડપ', 'Temple and meeting hall', '{}', 7, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('land_use:open', 'land_use', 'open', 'ખુલ્લી જગ્યા', 'Open ground', '{}', 8, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('land_use:other', 'land_use', 'other', 'બીજું', 'Other', '{}', 9, 1, unixepoch() * 1000, unixepoch() * 1000);
--> statement-breakpoint
-- Where the app is already set up, give the existing roles their new rights.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'land.manage' FROM `roles` WHERE `key` IN ('treasurer', 'manager');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'aid.manage' FROM `roles` WHERE `key` IN ('treasurer', 'manager');
