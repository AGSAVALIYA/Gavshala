CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`entity` text,
	`entity_id` text,
	`key` text NOT NULL,
	`content_type` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE INDEX `attachments_entity_idx` ON `attachments` (`entity`,`entity_id`);--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`category_id` text NOT NULL,
	`place_id` text,
	`team_id` text,
	`paid_from` text NOT NULL,
	`spent_by` text NOT NULL,
	`vendor` text,
	`note` text,
	`status` text DEFAULT 'open' NOT NULL,
	`checked_at` integer,
	`checked_by` text,
	`reject_reason` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `master_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`spent_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `expenses_date_idx` ON `expenses` (`date`);--> statement-breakpoint
CREATE INDEX `expenses_spent_by_idx` ON `expenses` (`spent_by`);--> statement-breakpoint
CREATE INDEX `expenses_status_idx` ON `expenses` (`status`);--> statement-breakpoint
INSERT INTO `master_items` (`id`, `list`, `key`, `name_gu`, `name_en`, `flags`, `sort_order`, `is_active`, `created_at`, `updated_at`) VALUES
  ('expense_category:fodder', 'expense_category', NULL, 'ઘાસચારો', 'Fodder', '{}', 1, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:feed', 'expense_category', NULL, 'ખાણ-દાણ', 'Cattle feed', '{}', 2, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:medical', 'expense_category', 'medical', 'દવા અને સારવાર', 'Medicine and treatment', '{}', 3, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:wages', 'expense_category', NULL, 'મજૂરી', 'Labour', '{}', 4, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:electricity', 'expense_category', NULL, 'લાઈટ બિલ', 'Electricity', '{}', 5, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:water', 'expense_category', NULL, 'પાણી', 'Water', '{}', 6, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:building', 'expense_category', NULL, 'બાંધકામ અને રિપેરિંગ', 'Building and repairs', '{}', 7, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:vehicle', 'expense_category', NULL, 'વાહન અને ડીઝલ', 'Vehicle and diesel', '{}', 8, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:sound', 'expense_category', NULL, 'સાઉન્ડ અને વાજિંત્ર', 'Sound and instruments', '{}', 9, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:travel', 'expense_category', NULL, 'મુસાફરી', 'Travel', '{}', 10, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:food', 'expense_category', NULL, 'ભોજન અને પ્રસાદ', 'Food and prasad', '{}', 11, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('expense_category:other', 'expense_category', NULL, 'પરચૂરણ', 'Other', '{}', 12, 1, unixepoch() * 1000, unixepoch() * 1000);
--> statement-breakpoint
-- Where the app is already set up, give the starting roles their expense rights.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'expenses.add' FROM `roles`
  WHERE `key` IN ('trustee', 'treasurer', 'manager', 'doctor', 'team_lead', 'event_lead', 'volunteer');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'expenses.view_all' FROM `roles` WHERE `key` IN ('trustee', 'treasurer', 'manager');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'expenses.check' FROM `roles` WHERE `key` IN ('trustee', 'treasurer', 'manager');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'expenses.check_large' FROM `roles` WHERE `key` = 'trustee';
