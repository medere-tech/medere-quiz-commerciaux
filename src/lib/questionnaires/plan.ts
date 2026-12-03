/**
 * Les deux plans d'action d'une édition (§13.11), et leur texte structuré.
 *
 * **Ce module est pur**, comme `modele.ts` : l'éditeur et le serveur lisent la
 * même règle de découpage et la même validation.
 *
 * Aucun éditeur riche : une convention de texte brut, lisible telle qu'elle se
 * tape. Une ligne `# ` est un intertitre, des lignes `- ` consécutives forment
 * une liste, toute autre ligne non vide est un paragraphe, une ligne vide
 * sépare. **Aucun HTML ni Markdown n'est interprété** au-delà de ces deux
 * préfixes : le texte des blocs reste du texte, que l'écran échappe.
 */

/** Le plan remis : celui de la réussite au seuil, ou celui de la consolidation sous lui. */
export const NATURES_PLAN = ['reussite', 'consolidation'] as const;
export type NaturePlan = (typeof NATURES_PLAN)[number];

export type PlansAction = Record<NaturePlan, string>;

export type BlocPlan =
  | { type: 'intertitre'; texte: string }
  | { type: 'paragraphe'; texte: string }
  | { type: 'liste'; elements: string[] };

/** Au-delà, ce n'est plus un plan d'une quinzaine de lignes. */
export const LONGUEUR_MAXIMUM_PLAN = 6000;

/** La nature du plan que remet une tentative, d'après son issue. */
export function natureDuPlan(reussi: boolean): NaturePlan {
  return reussi ? 'reussite' : 'consolidation';
}

/**
 * Le préfixe d'une ligne, ses espaces de bord retirés. Une ligne réduite à
 * `#` ou `-` est un intertitre ou un élément **vide** : un éditeur qui retire
 * l'espace final ne doit pas en faire un paragraphe « - », que la validation
 * laisserait passer. `#Titre`, sans espace, reste un paragraphe.
 */
function prefixe(ligne: string, marque: '#' | '-'): string | null {
  if (ligne === marque) return '';
  if (ligne.startsWith(`${marque} `)) return ligne.slice(2).trim();
  return null;
}

/**
 * Le texte d'un plan, découpé en blocs. Fins de ligne `\r\n`, `\n` ou `\r`
 * acceptées ; espaces de bord retirés sur chaque ligne et sur chaque texte.
 */
export function blocsDuPlan(texte: string): BlocPlan[] {
  const blocs: BlocPlan[] = [];
  let liste: string[] | null = null;
  for (const brute of texte.split(/\r\n|\r|\n/)) {
    const ligne = brute.trim();
    if (ligne.length === 0) {
      liste = null;
      continue;
    }
    const element = prefixe(ligne, '-');
    if (element !== null) {
      if (!liste) {
        liste = [];
        blocs.push({ type: 'liste', elements: liste });
      }
      liste.push(element);
      continue;
    }
    liste = null;
    const intertitre = prefixe(ligne, '#');
    if (intertitre !== null) blocs.push({ type: 'intertitre', texte: intertitre });
    else blocs.push({ type: 'paragraphe', texte: ligne });
  }
  return blocs;
}

/**
 * Le plan remis relu sur une tentative terminée, vérifié contre son issue :
 * seul `terminer` l'écrit, toujours `natureDuPlan(reussi)`. Un autre, ou
 * aucun, est une panne nommée — la même pour les résultats de la qualité
 * (`lignePassation`) et pour l'écran du salarié (`resultatDe`) : une tentative
 * altérée ne montre pas au salarié un plan que la qualité ne peut pas lire.
 */
export function planRemisVerifie(chemin: string, reussi: boolean, lu: unknown): NaturePlan {
  const attendu = natureDuPlan(reussi);
  if (lu !== attendu) {
    throw new Error(`Passation ${chemin} terminée mais mal formée : plan remis ${String(lu)}.`);
  }
  return attendu;
}

const LIBELLES: Record<NaturePlan, { nom: string; quand: string }> = {
  reussite: { nom: 'Le plan de réussite', quand: 'il est remis aux salariés qui atteignent le seuil' },
  consolidation: { nom: 'Le plan de consolidation', quand: 'il est remis aux salariés sous le seuil' },
};

/**
 * Ce qui, dans un plan, est **mal écrit** — une variable, une accolade —, par
 * opposition à ce qui est seulement incomplet : vide, un intertitre sans rien
 * dessous, une liste ouverte. Le mal écrit se refuse dès l'enregistrement du
 * brouillon (décision du 3 décembre 2026, la même que pour les mails) ;
 * l'incomplet, à l'ouverture seulement. Rien sur un plan vide.
 */
export function problemesDEcritureDuPlan(nature: NaturePlan, texte: unknown): { champ: string; message: string }[] {
  if (typeof texte !== 'string') return [];
  return messagesDEcriture(LIBELLES[nature].nom, texte).map((message) => ({ champ: `plansAction.${nature}`, message }));
}

function messagesDEcriture(nom: string, texte: string): string[] {
  if (/\{[^{}]*\}/.test(texte)) {
    return [
      `${nom} ne peut pas contenir de variable comme {prenom} : l'écran n'en remplace aucune, elle s'afficherait telle quelle.`,
    ];
  }
  if (/[{}]/.test(texte)) return [`${nom} ne peut pas contenir d'accolade : il s'affiche tel quel à l'écran.`];
  return [];
}

/**
 * Ce qui empêche un plan d'être ouvert, chaque message sous `plansAction.<nature>`.
 * Une liste vide veut dire « valable ».
 */
export function problemesDuPlan(nature: NaturePlan, texte: unknown): { champ: string; message: string }[] {
  const champ = `plansAction.${nature}`;
  const { nom, quand } = LIBELLES[nature];
  if (typeof texte !== 'string' || texte.trim().length === 0) {
    return [{ champ, message: `${nom} est obligatoire : ${quand}.` }];
  }

  const messages: string[] = [];
  if (texte.length > LONGUEUR_MAXIMUM_PLAN) {
    messages.push(
      `${nom} dépasse ${LONGUEUR_MAXIMUM_PLAN.toLocaleString('fr-FR')} caractères (${texte.length.toLocaleString('fr-FR')}) : ` +
        'raccourcissez-le.',
    );
  }
  messages.push(...messagesDEcriture(nom, texte));

  const blocs = blocsDuPlan(texte);
  if (blocs.some((bloc) => bloc.type === 'liste' && bloc.elements.some((element) => element.length === 0))) {
    messages.push(`${nom} a un élément de liste vide : écrivez un texte après « - », ou retirez la ligne.`);
  }
  if (blocs.some((bloc) => bloc.type === 'intertitre' && bloc.texte.length === 0)) {
    messages.push(`${nom} a un intertitre vide : écrivez un texte après « # », ou retirez la ligne.`);
  }
  const orphelins = blocs.flatMap((bloc, index) => {
    const suivant = blocs[index + 1];
    return bloc.type === 'intertitre' && bloc.texte.length > 0 && (!suivant || suivant.type === 'intertitre')
      ? [bloc.texte]
      : [];
  });
  if (orphelins.length > 0) {
    messages.push(
      `${nom} a un intertitre sans contenu sous lui : ${orphelins.map((t) => `« ${t} »`).join(', ')}. ` +
        'Ajoutez-y un paragraphe ou une liste, ou retirez-le.',
    );
  }
  return messages.map((message) => ({ champ, message }));
}
