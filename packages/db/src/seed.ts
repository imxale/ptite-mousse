import { sql } from "drizzle-orm";
import { createDb } from "./client.ts";
import { beer, beerCategory, beerStyle, brewery } from "./schema.ts";
import { beers, breweries, categories, slugify, styles } from "./seed-data.ts";

/** Remplit (ou met à jour) le catalogue de démo. Rejouable sans doublons. */
const { db, close } = createDb();

const upsertSet = (cols: string[]) =>
  Object.fromEntries(cols.map((c) => [c, sql.raw(`excluded.${c}`)]));

const catRows = await db
  .insert(beerCategory)
  .values([...categories])
  .onConflictDoUpdate({ target: beerCategory.code, set: upsertSet(["name", "description"]) })
  .returning({ uuid: beerCategory.uuid, code: beerCategory.code });
const catId = new Map(catRows.map((r) => [r.code, r.uuid]));

const styleRows = await db
  .insert(beerStyle)
  .values(styles.map((s) => ({ code: s.code, name: s.name, description: s.description, categoryUuid: catId.get(s.category) })))
  .onConflictDoUpdate({ target: beerStyle.code, set: upsertSet(["name", "description", "category_uuid"]) })
  .returning({ uuid: beerStyle.uuid, code: beerStyle.code });
const styleId = new Map(styleRows.map((r) => [r.code, r.uuid]));

const breweryRows = await db
  .insert(brewery)
  .values(breweries)
  .onConflictDoUpdate({ target: brewery.code, set: upsertSet(["name", "city", "description"]) })
  .returning({ uuid: brewery.uuid, code: brewery.code });
const breweryId = new Map(breweryRows.map((r) => [r.code, r.uuid]));

const need = (map: Map<string, string>, key: string) => {
  const v = map.get(key);
  if (!v) throw new Error(`Référence inconnue dans seed-data : ${key}`);
  return v;
};

await db
  .insert(beer)
  .values(
    beers.map(({ brewery: b, style: s, ...rest }) => ({
      ...rest,
      slug: slugify(rest.name),
      breweryUuid: need(breweryId, b),
      styleUuid: need(styleId, s),
    })),
  )
  .onConflictDoUpdate({
    target: [beer.name, beer.breweryUuid],
    set: upsertSet(["slug", "description", "volume", "abv", "ibu", "srm", "flavors", "pairing", "style_uuid"]),
  });

console.log(`Catalogue prêt : ${categories.length} catégories, ${styles.length} styles, ${breweries.length} brasseries, ${beers.length} bières.`);
await close();
