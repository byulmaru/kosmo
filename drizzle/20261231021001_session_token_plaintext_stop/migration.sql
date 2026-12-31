UPDATE "session" SET "token_hash" = encode(sha256(convert_to("token", 'UTF8')), 'hex') WHERE "token_hash" IS NULL;--> statement-breakpoint
ALTER TABLE "session" ALTER COLUMN "token" DROP NOT NULL;
