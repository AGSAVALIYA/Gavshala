CREATE TABLE `salary_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`month` text NOT NULL,
	`kind` text DEFAULT 'salary' NOT NULL,
	`amount_paise` integer NOT NULL,
	`paid_on` text NOT NULL,
	`mode` text NOT NULL,
	`note` text,
	`status` text DEFAULT 'ok' NOT NULL,
	`cancel_reason` text,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `salary_payments_month_idx` ON `salary_payments` (`month`);--> statement-breakpoint
CREATE INDEX `salary_payments_person_idx` ON `salary_payments` (`person_id`);--> statement-breakpoint
CREATE TABLE `staff_pay` (
	`person_id` text PRIMARY KEY NOT NULL,
	`monthly_paise` integer NOT NULL,
	`start_date` text NOT NULL,
	`note` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
-- Where the app is already set up, give the existing roles their salary rights.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'salary.view' FROM `roles` WHERE `key` IN ('trustee', 'treasurer');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'salary.manage' FROM `roles` WHERE `key` IN ('treasurer');
