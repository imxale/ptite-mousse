/**
 * Retire la mise en forme Markdown d'une réponse du modèle.
 *
 * L'interface affiche du texte brut et la lecture à voix haute le prononce : des « **Lanterne** »
 * s'affichaient tels quels et les astérisques étaient lus. Malgré la consigne du prompt, certains
 * modèles (gpt-oss notamment) en mettent quand même : on nettoie donc côté serveur.
 */
export function toPlainText(text: string): string {
  return (
    text
      .replace(/\r\n/g, "\n")
      // Blocs et morceaux de code : on garde le contenu.
      .replace(/```[a-z]*\n?([\s\S]*?)```/gi, "$1")
      .replace(/`([^`\n]+)`/g, "$1")
      // Titres (« ## Suggestions ») : on garde le texte.
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      // Gras puis italique (**x**, __x__, *x*, _x_), sans toucher aux astérisques isolés.
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
      .replace(/(^|[\s(«"'])\*(?=\S)([^*\n]*?\S)\*(?=[\s).,;:!?»"']|$)/g, "$1$2")
      .replace(/(^|[\s(«"'])_(?=\S)([^_\n]*?\S)_(?=[\s).,;:!?»"']|$)/g, "$1$2")
      // Listes à tirets ou numérotées : une puce lisible à l'écran et neutre à l'oral.
      .replace(/^\s*[-*+]\s+/gm, "• ")
      // Liens [texte](url) : le texte suffit.
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      // Espaces et lignes vides en trop.
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}
