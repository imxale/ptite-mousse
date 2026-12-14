CREATE TABLE "beer" (
	"uuid" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"volume" real NOT NULL,
	"abv" real NOT NULL,
	"ibu" real NOT NULL,
	"srm" real NOT NULL,
	"flavors" text[] DEFAULT '{}'::text[] NOT NULL,
	"pairing" text,
	"brewery_uuid" uuid,
	"style_uuid" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "beer_category" (
	"uuid" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(50) NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "beer_category_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "beer_style" (
	"uuid" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(50) NOT NULL,
	"description" text,
	"category_uuid" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "beer_style_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "brewery" (
	"uuid" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(50) NOT NULL,
	"city" varchar(50),
	"description" text,
	"website" varchar(100),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "brewery_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "conversation" (
	"uuid" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "conversation_message" (
	"uuid" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_uuid" uuid NOT NULL,
	"seq" integer NOT NULL,
	"role" varchar(10) NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "beer" ADD CONSTRAINT "beer_brewery_uuid_brewery_uuid_fk" FOREIGN KEY ("brewery_uuid") REFERENCES "public"."brewery"("uuid") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "beer" ADD CONSTRAINT "beer_style_uuid_beer_style_uuid_fk" FOREIGN KEY ("style_uuid") REFERENCES "public"."beer_style"("uuid") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "beer_style" ADD CONSTRAINT "beer_style_category_uuid_beer_category_uuid_fk" FOREIGN KEY ("category_uuid") REFERENCES "public"."beer_category"("uuid") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_message" ADD CONSTRAINT "conversation_message_conversation_uuid_conversation_uuid_fk" FOREIGN KEY ("conversation_uuid") REFERENCES "public"."conversation"("uuid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_beer_name_brewery" ON "beer" USING btree ("name","brewery_uuid");--> statement-breakpoint
CREATE INDEX "idx_beer_brewery_uuid" ON "beer" USING btree ("brewery_uuid");--> statement-breakpoint
CREATE INDEX "idx_beer_style_uuid" ON "beer" USING btree ("style_uuid");--> statement-breakpoint
CREATE INDEX "idx_beer_abv" ON "beer" USING btree ("abv");--> statement-breakpoint
CREATE INDEX "idx_beer_ibu" ON "beer" USING btree ("ibu");--> statement-breakpoint
CREATE INDEX "idx_beer_srm" ON "beer" USING btree ("srm");--> statement-breakpoint
CREATE INDEX "idx_beer_style_category_uuid" ON "beer_style" USING btree ("category_uuid");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_conversation_message_seq" ON "conversation_message" USING btree ("conversation_uuid","seq");