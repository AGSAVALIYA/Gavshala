CREATE TABLE `reimbursements` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`date` text NOT NULL,
	`amount_paise` integer NOT NULL,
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
CREATE INDEX `reimbursements_person_idx` ON `reimbursements` (`person_id`);--> statement-breakpoint
ALTER TABLE `expenses` ADD `reimbursement_id` text;
--> statement-breakpoint
-- Where the app is already set up, the treasurer gets the right to give money back.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'expenses.refund' FROM `roles` WHERE `key` IN ('treasurer');
