CREATE TABLE `duties` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`place_id` text,
	`main_person_id` text,
	`backup_person_id` text,
	`note` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`main_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`backup_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `duties_place_idx` ON `duties` (`place_id`);--> statement-breakpoint
-- Where the app is already set up, let the manager keep the list of responsibilities.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'duties.manage' FROM `roles` WHERE `key` = 'manager';
