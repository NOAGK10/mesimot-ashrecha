CREATE TYPE "public"."business_status" AS ENUM('new', 'talked', 'not_talked', 'not_interested', 'call_back');--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "owner_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "status" "business_status" DEFAULT 'new' NOT NULL;--> statement-breakpoint
UPDATE "businesses" SET "status" = 'talked' WHERE "contacted";
