CREATE TABLE `push_jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` text NOT NULL,
	`post_id` text NOT NULL,
	`reminder` integer NOT NULL,
	`due_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `push_subscriptions`(`session_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `push_jobs_due_idx` ON `push_jobs` (`due_at`);--> statement-breakpoint
CREATE INDEX `push_jobs_post_idx` ON `push_jobs` (`post_id`);--> statement-breakpoint
CREATE INDEX `push_jobs_session_idx` ON `push_jobs` (`session_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `push_jobs_reminder_idx` ON `push_jobs` (`session_id`) WHERE "push_jobs"."reminder" = 1;--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`session_id` text PRIMARY KEY NOT NULL,
	`couple_id` text NOT NULL,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`couple_id`,`user_id`) REFERENCES `couple_members`(`couple_id`,`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_member_idx` ON `push_subscriptions` (`couple_id`,`user_id`);