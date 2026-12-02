ALTER TABLE "secure_link" ADD COLUMN "kept_upload_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "secure_link" ADD COLUMN "kept_uploads_until" timestamp with time zone;--> statement-breakpoint
-- M12 (plan section 4.3; M8 open item 2): a job sheet keeps the artisan's unsent uploads on its
-- link, so any links server can find them. At most ten (a step sends at most ten), only on a job
-- sheet, and only with the time they are kept until. The service checks each id against its
-- upload intent (pending, job media, made for this link's artisan) on every write and read.
ALTER TABLE "secure_link" ADD CONSTRAINT "secure_link_kept_uploads_check" CHECK (
  cardinality("kept_upload_ids") <= 10
  AND (cardinality("kept_upload_ids") = 0 OR ("purpose" = 'job_sheet' AND "kept_uploads_until" IS NOT NULL))
);--> statement-breakpoint
GRANT UPDATE (kept_upload_ids, kept_uploads_until) ON secure_link TO rent_app;
