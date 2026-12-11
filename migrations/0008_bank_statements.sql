CREATE TABLE `bank_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`file_name` text,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`row_count` integer NOT NULL,
	`added_count` integer NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `bank_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `bank_txns` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`import_id` text NOT NULL,
	`date` text NOT NULL,
	`line_no` integer NOT NULL,
	`description` text NOT NULL,
	`ref_no` text,
	`debit_paise` integer DEFAULT 0 NOT NULL,
	`credit_paise` integer DEFAULT 0 NOT NULL,
	`balance_paise` integer,
	`fingerprint` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `bank_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`import_id`) REFERENCES `bank_imports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_txns_fingerprint_idx` ON `bank_txns` (`account_id`,`fingerprint`);--> statement-breakpoint
CREATE INDEX `bank_txns_date_idx` ON `bank_txns` (`account_id`,`date`);