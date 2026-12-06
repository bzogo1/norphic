CREATE TABLE "chat_shared_users" (
	"id" varchar(191) PRIMARY KEY NOT NULL,
	"chat_id" varchar(191) NOT NULL,
	"owner_id" varchar(255) NOT NULL,
	"user_id" varchar(255) NOT NULL,
	"email" text NOT NULL,
	"created_by" varchar(255) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_shared_users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_shared_users" ADD CONSTRAINT "chat_shared_users_chat_id_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_shared_users_chat_id_idx" ON "chat_shared_users" USING btree ("chat_id");--> statement-breakpoint
CREATE INDEX "chat_shared_users_user_id_idx" ON "chat_shared_users" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "chat_shared_users_owner_id_idx" ON "chat_shared_users" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_shared_users_chat_id_user_id_idx" ON "chat_shared_users" USING btree ("chat_id","user_id");--> statement-breakpoint
CREATE POLICY "shared_chats_readable" ON "chats" AS PERMISSIVE FOR SELECT TO public USING (EXISTS (
        SELECT 1 FROM "chat_shared_users"
        WHERE "chat_shared_users"."chat_id" = "chats".id
        AND "chat_shared_users"."user_id" = (select current_setting('app.current_user_id', true))
      ));--> statement-breakpoint
CREATE POLICY "shared_chat_messages_readable" ON "messages" AS PERMISSIVE FOR SELECT TO public USING (EXISTS (
        SELECT 1 FROM "chats"
        WHERE "chats".id = chat_id
        AND EXISTS (
          SELECT 1 FROM "chat_shared_users"
          WHERE "chat_shared_users"."chat_id" = "chats".id
          AND "chat_shared_users"."user_id" = (select current_setting('app.current_user_id', true))
        )
      ));--> statement-breakpoint
CREATE POLICY "shared_chat_parts_readable" ON "parts" AS PERMISSIVE FOR SELECT TO public USING (EXISTS (
        SELECT 1 FROM "messages"
        INNER JOIN "chats" ON "chats".id = "messages".chat_id
        WHERE "messages".id = message_id
        AND EXISTS (
          SELECT 1 FROM "chat_shared_users"
          WHERE "chat_shared_users"."chat_id" = "chats".id
          AND "chat_shared_users"."user_id" = (select current_setting('app.current_user_id', true))
        )
      ));--> statement-breakpoint
CREATE POLICY "chat_owners_manage_sharees" ON "chat_shared_users" AS PERMISSIVE FOR ALL TO public USING (owner_id = (select current_setting('app.current_user_id', true))) WITH CHECK (owner_id = (select current_setting('app.current_user_id', true)));--> statement-breakpoint
CREATE POLICY "sharees_read_own_grant" ON "chat_shared_users" AS PERMISSIVE FOR SELECT TO public USING (user_id = (select current_setting('app.current_user_id', true)));--> statement-breakpoint
-- The production restricted connection uses app_user. Keep local databases
-- without that role migratable while granting the minimum runtime privileges
-- when it is present (same pattern as 0017/0021).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "chat_shared_users" TO app_user;
  END IF;
END $$;
