CREATE TABLE "notification_preference" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"account_id" uuid NOT NULL,
	"profile_id" uuid,
	"kind" "notification_kind" NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"push_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_preference_account_profile_kind_unique" UNIQUE NULLS NOT DISTINCT("account_id","profile_id","kind"),
	CONSTRAINT "notification_preference_operational_check" CHECK (("kind"::text = 'OPERATIONAL') = ("profile_id" IS NULL) AND ("kind"::text <> 'OPERATIONAL' OR "enabled"))
);
--> statement-breakpoint
CREATE INDEX "notification_preference_profile_id_index" ON "notification_preference" ("profile_id");--> statement-breakpoint
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_account_id_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_profile_id_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profile"("id") ON DELETE CASCADE;