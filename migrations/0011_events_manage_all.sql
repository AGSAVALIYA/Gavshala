-- Managing every program and event (and closing or reopening their accounts) is now its own right.
-- events.manage alone covers a mandal lead's own programs. Roles that looked after every event keep doing so.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission`)
  SELECT `id`, 'events.manage_all' FROM `roles` WHERE `key` IN ('trustee', 'treasurer', 'manager');
