ALTER TABLE "session" ADD COLUMN "token_hash" text;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_token_hash_key" UNIQUE("token_hash");