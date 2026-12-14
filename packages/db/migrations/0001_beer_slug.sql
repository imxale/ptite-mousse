-- Colonne ajoutée nullable, remplie à partir du nom, puis rendue obligatoire :
-- un ADD COLUMN ... NOT NULL direct échouerait sur une table déjà remplie.
ALTER TABLE "beer" ADD COLUMN "slug" varchar(80);--> statement-breakpoint
UPDATE "beer" SET "slug" = trim(both '-' from regexp_replace(translate(lower("name"), 'àâäáéèêëíîïóôöúùûüçñ', 'aaaaeeeeiiiooouuuucn'), '[^a-z0-9]+', '-', 'g'));--> statement-breakpoint
ALTER TABLE "beer" ALTER COLUMN "slug" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "beer" ADD CONSTRAINT "beer_slug_unique" UNIQUE("slug");
