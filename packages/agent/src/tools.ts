import type Anthropic from "@anthropic-ai/sdk";
import type { BeerDetails, BeerSummary, Catalogue } from "@ptite-mousse/db";
import { z } from "zod";

/** Définitions envoyées à Claude. Ordre et contenu fixes : ils font partie du préfixe mis en cache. */
export const TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "search_beers",
    description:
      "Cherche des bières dans le catalogue. Combine des mots libres (arômes, plat, ambiance) et des filtres chiffrés. " +
      "Tous les champs sont optionnels. Renvoie au plus `limit` bières (8 par défaut) avec leurs caractéristiques. " +
      "Si rien ne sort, élargis : moins de mots, filtres plus larges.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Mots libres en français, ex. « agrumes léger apéritif »" },
        style_codes: {
          type: "array",
          items: { type: "string" },
          description: "Codes de style (voir list_styles), ex. [\"IPA\", \"NEIPA\"]",
        },
        category_codes: {
          type: "array",
          items: { type: "string" },
          description: "Codes de catégorie : LAGER, ALE_HOUBLON, BRUNE_NOIRE, BELGE, FROMENT_FRUIT, AMBREE_TERROIR, SANS_ALCOOL",
        },
        abv_min: { type: "number", description: "Degré minimal (% vol.)" },
        abv_max: { type: "number", description: "Degré maximal (% vol.)" },
        ibu_min: { type: "number", description: "Amertume minimale (IBU)" },
        ibu_max: { type: "number", description: "Amertume maximale (IBU)" },
        srm_min: { type: "number", description: "Couleur minimale (SRM)" },
        srm_max: { type: "number", description: "Couleur maximale (SRM)" },
        limit: { type: "integer", description: "Nombre maximal de résultats (1 à 20)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_beer",
    description: "Renvoie la fiche complète de bières du catalogue (description, accords, brasserie) à partir de leurs identifiants.",
    input_schema: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" }, description: "Identifiants renvoyés par search_beers" },
      },
      required: ["ids"],
      additionalProperties: false,
    },
  },
  {
    name: "list_styles",
    description: "Liste les styles et catégories du catalogue, avec leur description et le nombre de bières.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
];

const SearchInput = z.object({
  query: z.string().max(200).optional(),
  style_codes: z.array(z.string()).max(20).optional(),
  category_codes: z.array(z.string()).max(10).optional(),
  abv_min: z.number().optional(),
  abv_max: z.number().optional(),
  ibu_min: z.number().optional(),
  ibu_max: z.number().optional(),
  srm_min: z.number().optional(),
  srm_max: z.number().optional(),
  limit: z.number().int().optional(),
});
const GetBeerInput = z.object({ ids: z.array(z.string()).min(1).max(10) });
const ListStylesInput = z.object({});

export interface ToolOutcome {
  /** Texte renvoyé à Claude dans le tool_result. */
  content: string;
  isError: boolean;
  /** Bières vues par le modèle grâce à cet appel (sert à vérifier ses recommandations). */
  beers: (BeerSummary | BeerDetails)[];
}

const compact = (b: BeerSummary) => ({
  id: b.id,
  name: b.name,
  brewery: b.brewery,
  style: b.style,
  abv: b.abv,
  ibu: b.ibu,
  srm: b.srm,
  flavors: b.flavors,
});

/** Exécute un appel d'outil. Les entrées viennent du modèle : on les valide avant tout. */
export async function executeTool(catalogue: Catalogue, name: string, input: unknown): Promise<ToolOutcome> {
  const fail = (message: string): ToolOutcome => ({ content: message, isError: true, beers: [] });

  switch (name) {
    case "search_beers": {
      const parsed = SearchInput.safeParse(input);
      if (!parsed.success) return fail(`Entrée invalide : ${parsed.error.message}`);
      const i = parsed.data;
      const beers = await catalogue.searchBeers({
        query: i.query,
        styleCodes: i.style_codes,
        categoryCodes: i.category_codes,
        abvMin: i.abv_min,
        abvMax: i.abv_max,
        ibuMin: i.ibu_min,
        ibuMax: i.ibu_max,
        srmMin: i.srm_min,
        srmMax: i.srm_max,
        limit: i.limit,
      });
      if (!beers.length) {
        return { content: "Aucune bière ne correspond. Élargis la recherche.", isError: false, beers };
      }
      return { content: JSON.stringify(beers.map(compact)), isError: false, beers };
    }
    case "get_beer": {
      const parsed = GetBeerInput.safeParse(input);
      if (!parsed.success) return fail(`Entrée invalide : ${parsed.error.message}`);
      const beers = await catalogue.getBeers(parsed.data.ids);
      if (!beers.length) return fail("Aucune bière trouvée pour ces identifiants.");
      return { content: JSON.stringify(beers), isError: false, beers };
    }
    case "list_styles": {
      const parsed = ListStylesInput.safeParse(input ?? {});
      if (!parsed.success) return fail(`Entrée invalide : ${parsed.error.message}`);
      return { content: JSON.stringify(await catalogue.listStyles()), isError: false, beers: [] };
    }
    default:
      return fail(`Outil inconnu : ${name}`);
  }
}
