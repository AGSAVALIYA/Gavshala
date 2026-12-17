ALTER TABLE `fixed_deposits` ADD `renewed_from` text;--> statement-breakpoint
ALTER TABLE `staff_pay` ADD `rates` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `staff_pay` ADD `left_on` text;--> statement-breakpoint
-- Pay set before pay changes were kept: its one rate counts from the month it started.
UPDATE `staff_pay` SET `rates` = json_array(json_object('from', substr(`start_date`, 1, 7), 'monthlyPaise', `monthly_paise`)) WHERE `rates` = '[]';
--> statement-breakpoint
-- Pay switched off before "left on" existed: take the day it was switched off (India time).
UPDATE `staff_pay` SET `left_on` = date(`updated_at` / 1000, 'unixepoch', '+330 minutes') WHERE `is_active` = 0 AND `left_on` IS NULL;
--> statement-breakpoint
-- A mandal lead now looks after only the equipment of the mandal they lead (checked in the app),
-- not every thing the trust owns.
DELETE FROM `role_permissions` WHERE `permission` = 'assets.manage' AND `role_id` IN (SELECT `id` FROM `roles` WHERE `key` = 'team_lead');
