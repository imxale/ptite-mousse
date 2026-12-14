/**
 * Catalogue de démonstration. Les brasseries et les bières sont FICTIVES (inventées pour le
 * projet) ; les styles et leurs plages de degrés, d'amertume et de couleur suivent les usages
 * courants. Toute ressemblance avec une brasserie réelle serait fortuite.
 */

export const categories = [
  { code: "LAGER", name: "Blondes de fermentation basse", description: "Bières claires, nettes et désaltérantes." },
  { code: "ALE_HOUBLON", name: "Ales houblonnées", description: "Pale ales et IPA : arômes de houblon, amertume marquée." },
  { code: "BRUNE_NOIRE", name: "Brunes et noires", description: "Malts torréfiés : café, chocolat, caramel." },
  { code: "BELGE", name: "Tradition belge", description: "Levures expressives : épices, fruits, rondeur." },
  { code: "FROMENT_FRUIT", name: "Froment et fruitées", description: "Blanches, weizens et bières acidulées aux fruits." },
  { code: "AMBREE_TERROIR", name: "Ambrées et terroir", description: "Ambrées caramélisées et bières de céréales locales." },
  { code: "SANS_ALCOOL", name: "Sans alcool", description: "Moins de 0,5 % vol." },
] as const;

type CategoryCode = (typeof categories)[number]["code"];

export const styles: { code: string; name: string; category: CategoryCode; description: string }[] = [
  { code: "PILS", name: "Pils", category: "LAGER", description: "Blonde sèche et florale, amertume franche." },
  { code: "HELLES", name: "Helles", category: "LAGER", description: "Blonde douce, céréale, peu amère." },
  { code: "PALE_ALE", name: "Pale Ale", category: "ALE_HOUBLON", description: "Équilibre malt-houblon, notes d'agrumes." },
  { code: "IPA", name: "IPA", category: "ALE_HOUBLON", description: "Très houblonnée, amère, résineuse ou fruitée." },
  { code: "NEIPA", name: "NEIPA", category: "ALE_HOUBLON", description: "IPA trouble et juteuse, fruits tropicaux, amertume douce." },
  { code: "DIPA", name: "Double IPA", category: "ALE_HOUBLON", description: "IPA forte, intense en houblon et en alcool." },
  { code: "STOUT", name: "Stout", category: "BRUNE_NOIRE", description: "Noire, torréfiée, café et cacao." },
  { code: "PORTER", name: "Porter", category: "BRUNE_NOIRE", description: "Brune foncée, chocolat, caramel, plus ronde qu'un stout." },
  { code: "IMP_STOUT", name: "Imperial Stout", category: "BRUNE_NOIRE", description: "Stout puissante, liquoreuse, à déguster lentement." },
  { code: "TRIPEL", name: "Triple", category: "BELGE", description: "Blonde forte, épicée et fruitée, finale sèche." },
  { code: "DUBBEL", name: "Double", category: "BELGE", description: "Brune belge, fruits secs, caramel." },
  { code: "SAISON", name: "Saison", category: "BELGE", description: "Blonde fermière, poivrée, très sèche et pétillante." },
  { code: "WITBIER", name: "Blanche", category: "FROMENT_FRUIT", description: "Froment, coriandre et écorce d'orange." },
  { code: "WEIZEN", name: "Weizen", category: "FROMENT_FRUIT", description: "Froment bavarois, banane et clou de girofle." },
  { code: "FRUIT_SOUR", name: "Sour aux fruits", category: "FROMENT_FRUIT", description: "Acidulée et fruitée, peu amère." },
  { code: "AMBREE", name: "Ambrée", category: "AMBREE_TERROIR", description: "Caramel, biscuit, douceur maltée." },
  { code: "BLE_NOIR", name: "Bière au blé noir", category: "AMBREE_TERROIR", description: "Brassée avec du sarrasin : notes de noisette et de pain grillé." },
  { code: "NA_LAGER", name: "Blonde sans alcool", category: "SANS_ALCOOL", description: "Blonde légère sans alcool." },
  { code: "NA_IPA", name: "IPA sans alcool", category: "SANS_ALCOOL", description: "Arômes de houblon, sans alcool." },
];

export const breweries = [
  { code: "EMBRUNS", name: "Brasserie des Embruns", city: "Lannion", description: "Petite brasserie de bord de mer, ales houblonnées et bières iodées." },
  { code: "VIEUX_PHARE", name: "Brasserie du Vieux Phare", city: "Brest", description: "Spécialiste des bières noires et des brunes." },
  { code: "MOUSSE_RIEUSE", name: "La Mousse Rieuse", city: "Rennes", description: "Brasserie urbaine, IPA et sours fruitées." },
  { code: "HOUBLONS_TETUS", name: "Les Houblons Têtus", city: "Nantes", description: "Inspirations belges et bières fermières." },
  { code: "LANDE", name: "Atelier Brassicole de la Lande", city: "Quimper", description: "Céréales bretonnes, blé noir et ambrées." },
];

/** « Vent d'Ouest » → « vent-d-ouest ». Même règle que la migration 0001. */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export interface SeedBeer {
  name: string;
  brewery: string;
  style: string;
  abv: number;
  ibu: number;
  srm: number;
  volume: number;
  flavors: string[];
  description: string;
  pairing: string;
}

export const beers: SeedBeer[] = [
  // Embruns (Lannion)
  { name: "Écume Blonde", brewery: "EMBRUNS", style: "PILS", abv: 4.8, ibu: 32, srm: 3, volume: 33, flavors: ["floral", "céréale", "sec", "léger"], description: "Pils claire et vive, finale sèche qui donne envie d'y revenir.", pairing: "Huîtres, fruits de mer, apéritif" },
  { name: "Grand Large", brewery: "EMBRUNS", style: "PALE_ALE", abv: 5.2, ibu: 38, srm: 6, volume: 33, flavors: ["agrumes", "pamplemousse", "biscuit"], description: "Pale ale équilibrée, pamplemousse et pointe biscuitée.", pairing: "Burger, fish and chips" },
  { name: "Vent d'Ouest", brewery: "EMBRUNS", style: "IPA", abv: 6.5, ibu: 62, srm: 7, volume: 33, flavors: ["résineux", "pin", "agrumes", "amer"], description: "IPA franche et amère, notes de pin et d'agrumes.", pairing: "Plats épicés, cheddar affiné" },
  { name: "Marée Haute", brewery: "EMBRUNS", style: "DIPA", abv: 8.4, ibu: 85, srm: 8, volume: 33, flavors: ["mangue", "résineux", "très amer", "puissant"], description: "Double IPA intense, mangue mûre et grosse amertume.", pairing: "Curry, fromages bleus" },
  { name: "Petite Brise", brewery: "EMBRUNS", style: "NA_IPA", abv: 0.4, ibu: 30, srm: 5, volume: 33, flavors: ["agrumes", "houblon", "léger"], description: "IPA sans alcool, nez de houblon et d'agrumes.", pairing: "Salades, tacos" },
  { name: "Goémon Doux", brewery: "EMBRUNS", style: "HELLES", abv: 4.5, ibu: 18, srm: 4, volume: 33, flavors: ["céréale", "miel", "doux", "léger"], description: "Helles ronde et douce, céréale et touche de miel.", pairing: "Crêpe complète, poisson grillé" },

  // Vieux Phare (Brest)
  { name: "Nuit Noire", brewery: "VIEUX_PHARE", style: "STOUT", abv: 5.5, ibu: 40, srm: 38, volume: 33, flavors: ["café", "cacao", "torréfié"], description: "Stout sèche, café serré et cacao amer.", pairing: "Huîtres, gâteau au chocolat" },
  { name: "Gardien du Feu", brewery: "VIEUX_PHARE", style: "PORTER", abv: 5.0, ibu: 28, srm: 30, volume: 33, flavors: ["chocolat", "caramel", "rond"], description: "Porter rond et gourmand, chocolat au lait et caramel.", pairing: "Viande fumée, tarte aux noix" },
  { name: "Abysse", brewery: "VIEUX_PHARE", style: "IMP_STOUT", abv: 10.5, ibu: 60, srm: 40, volume: 33, flavors: ["café", "réglisse", "fruits secs", "puissant"], description: "Imperial stout liquoreuse, café, réglisse et fruits secs.", pairing: "Dessert au chocolat noir, fromage persillé" },
  { name: "Lanterne", brewery: "VIEUX_PHARE", style: "AMBREE", abv: 5.8, ibu: 24, srm: 15, volume: 33, flavors: ["caramel", "biscuit", "doux"], description: "Ambrée douce aux notes de caramel et de biscuit.", pairing: "Galette saucisse, poulet rôti" },
  { name: "Quart de Veille", brewery: "VIEUX_PHARE", style: "STOUT", abv: 4.2, ibu: 30, srm: 35, volume: 33, flavors: ["café", "léger", "crémeux"], description: "Stout légère et crémeuse, facile à boire.", pairing: "Moules marinières, fromage frais" },

  // Mousse Rieuse (Rennes)
  { name: "Jus de Soleil", brewery: "MOUSSE_RIEUSE", style: "NEIPA", abv: 6.2, ibu: 25, srm: 5, volume: 44, flavors: ["fruits tropicaux", "mangue", "ananas", "juteux"], description: "NEIPA trouble et juteuse, mangue et ananas, amertume discrète.", pairing: "Poke bowl, ceviche" },
  { name: "Framboise Folle", brewery: "MOUSSE_RIEUSE", style: "FRUIT_SOUR", abv: 4.5, ibu: 8, srm: 10, volume: 33, flavors: ["framboise", "acidulé", "fruité", "léger"], description: "Sour à la framboise, acidulée et rafraîchissante.", pairing: "Apéritif, desserts aux fruits rouges" },
  { name: "Cerise sur le Gâteau", brewery: "MOUSSE_RIEUSE", style: "FRUIT_SOUR", abv: 5.0, ibu: 10, srm: 14, volume: 33, flavors: ["cerise", "acidulé", "fruité"], description: "Sour à la cerise griotte, acidité vive.", pairing: "Forêt-noire, magret de canard" },
  { name: "Tête Haute", brewery: "MOUSSE_RIEUSE", style: "IPA", abv: 7.0, ibu: 70, srm: 6, volume: 44, flavors: ["agrumes", "résineux", "amer"], description: "West coast IPA très sèche et amère.", pairing: "Pizza pepperoni, cuisine thaïe" },
  { name: "Récré", brewery: "MOUSSE_RIEUSE", style: "PALE_ALE", abv: 4.2, ibu: 30, srm: 5, volume: 33, flavors: ["agrumes", "fruité", "léger"], description: "Session pale ale légère et fruitée.", pairing: "Apéritif, salades" },
  { name: "Pastèque Party", brewery: "MOUSSE_RIEUSE", style: "WITBIER", abv: 4.0, ibu: 12, srm: 4, volume: 33, flavors: ["pastèque", "fruité", "léger", "coriandre"], description: "Blanche à la pastèque, très légère et estivale.", pairing: "Barbecue, salade de fruits" },

  // Houblons Têtus (Nantes)
  { name: "Triple Entêtée", brewery: "HOUBLONS_TETUS", style: "TRIPEL", abv: 8.5, ibu: 32, srm: 5, volume: 75, flavors: ["épicé", "poire", "miel", "puissant"], description: "Triple dorée, épices et poire mûre, finale sèche malgré la force.", pairing: "Volaille à la crème, fromages à pâte lavée" },
  { name: "Frère Bruno", brewery: "HOUBLONS_TETUS", style: "DUBBEL", abv: 7.0, ibu: 22, srm: 20, volume: 33, flavors: ["fruits secs", "caramel", "datte"], description: "Double brune, dattes et caramel.", pairing: "Carbonade, pain d'épices" },
  { name: "Champ de Blé", brewery: "HOUBLONS_TETUS", style: "SAISON", abv: 6.0, ibu: 28, srm: 5, volume: 75, flavors: ["poivré", "sec", "agrumes", "pétillant"], description: "Saison fermière poivrée, très sèche et pétillante.", pairing: "Moules-frites, chèvre frais" },
  { name: "Blanche de Loire", brewery: "HOUBLONS_TETUS", style: "WITBIER", abv: 4.8, ibu: 14, srm: 3, volume: 33, flavors: ["orange", "coriandre", "léger", "fruité"], description: "Blanche classique, écorce d'orange et coriandre.", pairing: "Moules-frites, poisson blanc" },
  { name: "Banane Tranquille", brewery: "HOUBLONS_TETUS", style: "WEIZEN", abv: 5.3, ibu: 12, srm: 5, volume: 50, flavors: ["banane", "clou de girofle", "doux"], description: "Weizen bavaroise : banane et clou de girofle.", pairing: "Saucisses grillées, brunch" },
  { name: "Pause Douce", brewery: "HOUBLONS_TETUS", style: "NA_LAGER", abv: 0.3, ibu: 15, srm: 3, volume: 33, flavors: ["céréale", "léger", "doux"], description: "Blonde sans alcool, céréale et légèreté.", pairing: "Apéritif, déjeuner" },

  // Lande (Quimper)
  { name: "Sarrasine", brewery: "LANDE", style: "BLE_NOIR", abv: 5.5, ibu: 20, srm: 18, volume: 33, flavors: ["noisette", "pain grillé", "doux"], description: "Ambrée au blé noir breton, noisette et pain grillé.", pairing: "Galette complète, andouille" },
  { name: "Korrigane", brewery: "LANDE", style: "BLE_NOIR", abv: 6.8, ibu: 26, srm: 25, volume: 75, flavors: ["noisette", "caramel", "torréfié"], description: "Brune au blé noir, plus corsée, caramel et torréfaction.", pairing: "Kig ha farz, fromage fermier" },
  { name: "Rousse des Landes", brewery: "LANDE", style: "AMBREE", abv: 6.0, ibu: 22, srm: 16, volume: 33, flavors: ["caramel", "fruits rouges", "rond"], description: "Ambrée ronde, caramel et pointe de fruits rouges.", pairing: "Crêpe caramel beurre salé, porc" },
  { name: "Lande Claire", brewery: "LANDE", style: "HELLES", abv: 4.6, ibu: 20, srm: 4, volume: 33, flavors: ["céréale", "léger", "doux"], description: "Blonde légère et douce, orge bretonne.", pairing: "Apéritif, crêpes salées" },
  { name: "Menhir", brewery: "LANDE", style: "PILS", abv: 5.0, ibu: 36, srm: 3, volume: 33, flavors: ["floral", "herbacé", "sec"], description: "Pils herbacée, amertume nette.", pairing: "Charcuterie, fritures" },
];
