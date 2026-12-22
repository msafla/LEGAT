# LEGAT — direction artistique

État : charte proposée pour le lot 0. Le symbole et le logotype sont soumis à
validation au point d'arrêt A (SPEC §30.4) avant toute publication ; rien n'est
publié ni tagué sans cette validation.

Renommage d'affichage décidé le 2026-12-20 : **LEGAT** — **L**ocal-first
**E**ngagements, **G**DPR, **A**ccountability & **T**racking — sans forme
« MS CONSULTING ». L'identifiant technique `astree_ms_consulting`, les
identifiants `ASTREE_*` et les contrats existants restent inchangés pour
compatibilité. Le symbole constellation historique est conservé ; le logotype
LEGAT est vectorisé sur une ligne. Les conflits préliminaires et la validation
du nom restent au point A, documentés dans `docs/DECISIONS.md`.

## Référence

Reprise de l'esprit de CENTURION (SPEC §23) : famille typographique
géométrique (Poppins), violet principal, accent vert vif réservé aux fonds
sombres, titres fins, grands espaces blancs, actions en pilule et aplats
colorés. On en retient la discipline et le rythme ; on n'en copie ni le
symbole ni les écrans.

## Tokens

| Token | Valeur | Usage |
| --- | --- | --- |
| `brand-primary` | `#451DC7` | Actions, liens, sélection, identité |
| `brand-deep` | `#360058` | Bandeau de synthèse, couvertures, fonds sombres |
| `brand-accent` | `#04F06A` | Repères graphiques sur fond sombre uniquement |
| `ink` | `#111111` | Texte principal |
| `surface` | `#FFFFFF` | Fond de travail |
| `surface-soft` | `#F7F5FC` | Fond d'application, séparation de zones |
| `border` | `#E5E0F0` | Filets, lignes de tableau |
| `text-secondary` | `#625B70` | Métadonnées |

Ces huit tokens sont les seules teintes de l'interface. `src/web/styles.css`
les mappe dans Tailwind v4 (`@theme` : `--color-brand-primary`,
`--color-brand-deep`, `--color-brand-accent`, `--color-ink`,
`--color-surface`, `--color-surface-soft`, `--color-border-brand`,
`--color-text-secondary`) et dans les variables sémantiques shadcn
(`--primary`, `--background`, `--border`, `--ring`…), selon le gabarit
`assets/tokens.css` du skill oss-brand-charter.

Contrastes mesurés avec `npm run check:contrast` (`scripts/contrast.py`, skill oss-brand-charter) :

| Paire | Ratio | Seuil | Verdict |
| --- | --- | --- | --- |
| `ink` / `surface` | 18,88:1 | 4,5:1 | OK |
| `ink` / `surface-soft` | 17,46:1 | 4,5:1 | OK |
| `text-secondary` / `surface` | 6,46:1 | 4,5:1 | OK |
| `text-secondary` / `surface-soft` | 5,98:1 | 4,5:1 | OK |
| `brand-primary` / `surface` (liens) | 9,32:1 | 4,5:1 | OK |
| `brand-primary` / `surface-soft` | 8,62:1 | 4,5:1 | OK |
| blanc / `brand-primary` (actions) | 9,32:1 | 4,5:1 | OK |
| blanc / `brand-deep` | 16,18:1 | 4,5:1 | OK |
| `brand-accent` / `brand-deep` | 10,54:1 | 3:1 (graphique) | OK |
| `brand-accent` / `surface` | 1,54:1 | — | **interdit** |
| `brand-primary` / `brand-deep` | 1,74:1 | — | **interdit** |

Règle issue de ces mesures : le violet principal est illisible sur le violet
profond (≈ 1,7:1) ; sur fond sombre, le symbole et le texte sont blancs et
l'accent vert porte les repères graphiques. L'accent vif n'est jamais un texte
sur fond clair.

États métier : couleur sémantique (familles Tailwind emerald/amber/red/slate,
fond `-50`, texte `-800/900`, anneau `-300`) **toujours** accompagnée d'une
icône lucide et d'un libellé — jamais la couleur seule (SPEC §23).

## Typographie

- Poppins (licence OFL, `licences/Poppins-OFL.txt`), servie **localement**
  depuis `public/fonts` : `Poppins-Light.ttf` (300), `Poppins-Regular.ttf`
  (400), `Poppins-Medium.ttf` (500), `Poppins-SemiBold.ttf` (600).
  `Poppins-Bold.ttf` est présent dans le dossier mais hors de l'échelle de la
  charte.
- Une déclaration `@font-face` par graisse, toutes en `font-display: swap` ;
  pile de repli `"Poppins", ui-sans-serif, system-ui, sans-serif`.
- **Jamais** de Google Fonts ni de police distante : le runtime n'effectue
  aucun appel réseau sortant (SPEC §2.1), polices et assets sont embarqués.
- Titres de page : graisse 300, 40–48 px desktop, 28–32 px mobile,
  interlettrage −0,04 à −0,05 em. Texte et données : 400, 14–16 px. Actions et
  emphase : 500/600. Chiffres en `tabular-nums`.
- Le logotype « LEGAT » est vectorisé en Poppins Light (300), capitales,
  interlettrage légèrement ouvert (+0,06 em) ; aucune police n'est embarquée
  dans les SVG (voir `docs/brand/README.md`).

## Le symbole

Le symbole historique est conservé à l'identique ; « Astrée » ci-dessous
désigne la figure mythologique, pas le nom du produit. « La constellation d'Astrée » : cinq étoiles disposées en arc — **Spica**
(α Virginis, l'étoile la plus brillante de la Vierge) au sommet, deux
étincelles à quatre branches à mi-arc, deux points à la base — reliées par des
lignes de constellation. Astrée, déesse de la justice, est devenue la
constellation de la Vierge : l'arc figure la voûte céleste et l'équilibre, les
lignes les liens que l'outil trace entre fiches, articles et obligations, et
Spica l'étoile guide de la pédagogie LEGAT (SPEC §1). Déclinaisons : claire
(tout en `brand-primary`), sombre (étoiles et lignes blanches, Spica en
`brand-accent`) ; favicon redessiné sur grille 16×16, pas une réduction du
grand symbole. Géométrie exacte, zone de protection et tailles minimales :
`docs/brand/README.md`.

Dans l'en-tête de l'application, le symbole est le composant `BrandMark`
(SVG inline en `currentColor`, géométrie identique à
`docs/brand/astree-mark.svg`) — jamais une lettre dans un rond. L'accent vert
de Spica n'existe que dans les fichiers SVG de la déclinaison sombre ;
`BrandMark` reste monochrome et hérite de la couleur du texte.

## Écrans

- Navigation supérieure : **LEGAT · Tableau de bord · Registres (Responsable,
  Sous-traitant) · Violations · Obligations · Définitions** · sélecteur
  d'organisation · FR/EN · profil (SPEC §23) ; liens gris, sélection en pilule
  pleine `brand-primary`.
- Accueil : titre ample + bandeau dégradé `brand-deep → brand-primary` avec
  halo `brand-accent` ; indicateurs en `.glass-dark` (violations ouvertes et
  comptes à rebours, obligations non couvertes — SPEC §14).
- Registres et violations : tableaux lisibles, filtres, en-têtes de colonnes
  collants ; fiche objet en onglets (définition, échéances, historique).
- Grille d'espacement par multiples de 8 px ; panneaux rayon 8 px, filet
  `border`, ombre très diffuse ; actions et onglets en **pilule**
  (`rounded-full`) ; transitions 150–200 ms sur `color`,
  `background-color`, `box-shadow`, `transform` (jamais `all`).
- Mobile : actions et fiches utilisables ; un tableau large défile dans sa
  propre zone avec une indication visible (SPEC §23).

## Verre dépoli et accessibilité

Le verre dépoli (*glassmorphism*) est réservé aux couches qui flottent au-dessus
d'un fond que l'application maîtrise : en-tête collant, bandeau de synthèse,
en-têtes de tableau collants, fond de dialogue. Les surfaces de données
(tableaux, fiches, formulaires) restent pleines.

| Classe (`src/web/styles.css`) | Usage | Réglage |
| --- | --- | --- |
| `.app-backdrop` | Fond de l'application | `surface-soft` + deux halos très légers |
| `.glass` | En-tête collant | Blanc 72 %, flou 18 px, saturation 1,6 |
| `.hero-band` | Bandeau de synthèse | Dégradé `brand-deep → brand-primary`, halo accent |
| `.glass-dark` | Indicateurs sur bandeau | Blanc 10 %, filet blanc 22 %, flou 12 px ; texte blanc |
| Fond de dialogue | Dialogues Radix | Encre 42 %, flou 6 px |

Règles et replis obligatoires :

- Opacité élevée et flou fort : le texte garde un contraste ≥ 4,5:1 sur le fond
  le plus chargé, et le blanc sur le bandeau violet dépasse 7:1.
- `@supports not (backdrop-filter)` : surfaces pleines de repli.
- `prefers-reduced-transparency: reduce` : surfaces pleines, flou retiré.
- `prefers-contrast: more` : dégradés retirés, bordures franches.
- `forced-colors: active` : couleurs système.
- `prefers-reduced-motion: reduce` : transitions et défilement doux retirés.
- Lien d'évitement « Aller au contenu » / “Skip to content”, contour de focus
  visible partout, libellés ARIA, statuts jamais portés par la seule couleur.

## PDF (SPEC §19.3)

Couverture : fond `#360058` avec dégradé radial vers `#451DC7`, titre en
Poppins 300 (mot-clé en 600), symbole étoile, accent `#04F06A` réservé à ce
fond sombre. Pages intérieures : fond blanc, en-tête fin violet, filets
`#E5E0F0`, une ligne sur deux `#F7F5FC`, statuts en badge couleur + libellé +
icône, encadrés « Article » pour les citations, chiffres tabulaires. Dernière
page : empreinte SHA-256 des données sources, version des contenus juridiques,
mention « ne constitue pas un conseil juridique ».

## Livrables visuels

- `docs/brand/` : `astree-mark.svg`, `astree-mark-dark.svg`, `astree-logo.svg`,
  `astree-logo-dark.svg`, `favicon.svg` (copié dans `public/favicon.svg`),
  `explorations/` (pistes B et C documentées, à supprimer à la release).
- `src/web/components/BrandMark.tsx` : symbole inline `currentColor`.
- Les captures du README montreront l'application exécutée sur le jeu de
  démonstration fictif (SPEC §28), pas une maquette.

## Contrôle de cohérence (à chaque release)

- [ ] Titres : une même graisse partout (composant `PageTitle` commun).
- [ ] `grep -rnoE '#[0-9a-fA-F]{6}' post docs/*.html src/web` : toute couleur
      hors tokens est une dérive.
- [ ] Accent vif jamais en texte sur fond clair.
- [ ] Favicon net à 16 px, clair et sombre.
- [ ] Le symbole de l'en-tête = `BrandMark`, géométrie identique à
      `docs/brand/astree-mark.svg`.
