CREATE TABLE `cattle_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`place_id` text NOT NULL,
	`type_id` text NOT NULL,
	`sign` integer NOT NULL,
	`count` integer NOT NULL,
	`reason_id` text NOT NULL,
	`note` text,
	`transfer_id` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancel_reason` text,
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`type_id`) REFERENCES `master_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reason_id`) REFERENCES `master_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cattle_place_type_idx` ON `cattle_movements` (`place_id`,`type_id`,`date`);--> statement-breakpoint
CREATE INDEX `cattle_date_idx` ON `cattle_movements` (`date`);--> statement-breakpoint
CREATE TABLE `master_items` (
	`id` text PRIMARY KEY NOT NULL,
	`list` text NOT NULL,
	`key` text,
	`name_gu` text NOT NULL,
	`name_en` text NOT NULL,
	`flags` text DEFAULT '{}' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `master_items_list_idx` ON `master_items` (`list`,`sort_order`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
-- Starting lists. Admins can rename these, add more, or hide the ones not used.
INSERT INTO `master_items` (`id`, `list`, `key`, `name_gu`, `name_en`, `flags`, `sort_order`, `is_active`, `created_at`, `updated_at`) VALUES
  ('cattle_type:cow', 'cattle_type', NULL, 'ગાય', 'Cows', '{"aid":true}', 1, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_type:calf', 'cattle_type', NULL, 'વાછરડાં', 'Calves', '{"aid":true}', 2, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_type:bull', 'cattle_type', NULL, 'નંદી', 'Bulls', '{"aid":true}', 3, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_type:bullock', 'cattle_type', NULL, 'બળદ', 'Bullocks', '{"aid":true}', 4, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_type:buffalo', 'cattle_type', NULL, 'ભેંસ', 'Buffaloes', '{"aid":true}', 5, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_type:buffalo_calf', 'cattle_type', NULL, 'પાડા-પાડી', 'Buffalo calves', '{"aid":true}', 6, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_in:opening', 'cattle_in', 'opening', 'શરૂઆતની ગણતરી', 'Opening count', '{}', 1, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_in:birth', 'cattle_in', NULL, 'જન્મ', 'Birth', '{}', 2, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_in:brought', 'cattle_in', NULL, 'બહારથી લાવ્યા', 'Brought in', '{}', 3, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_in:donated', 'cattle_in', NULL, 'દાનમાં મળ્યા', 'Donated to us', '{}', 4, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_in:recount', 'cattle_in', NULL, 'ગણતરીમાં વધુ નીકળ્યા', 'Recount found more', '{}', 5, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_in:transfer', 'cattle_in', 'transfer', 'બીજી જગ્યાએથી આવ્યા', 'Moved from the other place', '{}', 6, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_out:death', 'cattle_out', NULL, 'મૃત્યુ', 'Death', '{}', 1, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_out:given', 'cattle_out', NULL, 'આપી દીધા', 'Given away', '{}', 2, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_out:recount', 'cattle_out', NULL, 'ગણતરીમાં ઓછા નીકળ્યા', 'Recount found fewer', '{}', 3, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('cattle_out:transfer', 'cattle_out', 'transfer', 'બીજી જગ્યાએ મોકલ્યા', 'Moved to the other place', '{}', 4, 1, unixepoch() * 1000, unixepoch() * 1000);
--> statement-breakpoint
-- Where the app is already set up, give the starting roles their cattle rights.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'cattle.record' FROM `roles` WHERE `key` IN ('manager', 'doctor');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'cattle.manage' FROM `roles` WHERE `key` = 'manager';
