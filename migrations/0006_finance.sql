CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind_id` text,
	`place_id` text,
	`team_id` text,
	`with_person_id` text,
	`quantity` integer DEFAULT 1 NOT NULL,
	`bought_on` text,
	`cost_paise` integer,
	`condition` text DEFAULT 'good' NOT NULL,
	`note` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`kind_id`) REFERENCES `master_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`with_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `bank_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`bank_name` text NOT NULL,
	`branch` text,
	`account_no` text,
	`kind` text DEFAULT 'savings' NOT NULL,
	`balance_paise` integer DEFAULT 0 NOT NULL,
	`balance_on` text,
	`note` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fixed_deposits` (
	`id` text PRIMARY KEY NOT NULL,
	`bank_name` text NOT NULL,
	`fd_no` text,
	`principal_paise` integer NOT NULL,
	`rate_bp` integer,
	`start_date` text NOT NULL,
	`maturity_date` text NOT NULL,
	`maturity_paise` integer,
	`note` text,
	`status` text DEFAULT 'active' NOT NULL,
	`closed_on` text,
	`closed_paise` integer,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `fixed_deposits_maturity_idx` ON `fixed_deposits` (`maturity_date`);--> statement-breakpoint
-- Kinds of things the Gavshala owns. The admin can add to this list or hide items.
INSERT INTO `master_items` (`id`, `list`, `key`, `name_gu`, `name_en`, `flags`, `sort_order`, `is_active`, `created_at`, `updated_at`) VALUES
  ('asset_kind:vehicle', 'asset_kind', NULL, 'વાહન', 'Vehicle', '{}', 1, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('asset_kind:machine', 'asset_kind', NULL, 'મશીન', 'Machine', '{}', 2, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('asset_kind:sound', 'asset_kind', NULL, 'સાઉન્ડ અને વાજિંત્ર', 'Sound and instruments', '{}', 3, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('asset_kind:kitchen', 'asset_kind', NULL, 'રસોડાનો સામાન', 'Kitchen things', '{}', 4, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('asset_kind:furniture', 'asset_kind', NULL, 'ફર્નિચર અને મંડપ', 'Furniture and mandap', '{}', 5, 1, unixepoch() * 1000, unixepoch() * 1000),
  ('asset_kind:other', 'asset_kind', NULL, 'બીજું', 'Other', '{}', 6, 1, unixepoch() * 1000, unixepoch() * 1000);
--> statement-breakpoint
-- Where the app is already set up, give the existing roles their new rights.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'finance.view' FROM `roles` WHERE `key` IN ('trustee', 'treasurer');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'finance.manage' FROM `roles` WHERE `key` IN ('treasurer');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'assets.manage' FROM `roles` WHERE `key` IN ('treasurer', 'manager', 'team_lead');
