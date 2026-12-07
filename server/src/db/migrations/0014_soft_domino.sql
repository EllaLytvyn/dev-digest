ALTER TABLE "repos" ADD COLUMN "conventions_scanned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "conventions_sample_files" integer;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "evidence_start_line" integer;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "evidence_end_line" integer;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "evidence_sha" text;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "rejected" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conventions" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "conventions_repo_idx" ON "conventions" USING btree ("repo_id");--> statement-breakpoint
ALTER TABLE "conventions" ADD CONSTRAINT "conventions_one_decision" CHECK (not ("conventions"."accepted" and "conventions"."rejected"));