# Marque LEGAT — Brand

Signe retenu : **piste A — la constellation de la Vierge**, symbole historique conservé à l'identique. Cinq étoiles disposées
en arc sur la grille 64×64 : **Spica** (α Virginis, l'étoile la plus brillante
de la Vierge) au sommet, deux étincelles à quatre branches à mi-arc, deux
points à la base, le tout relié par des lignes de constellation. Dans la
mythologie, la Vierge est la déesse de la justice : l'arc figure
la voûte céleste et l'équilibre de la justice, les lignes les liens que
l'outil trace entre fiches, articles et obligations, et Spica l'étoile guide de
sa pédagogie. Le logotype « LEGAT » est vectorisé en Poppins Light (300),
capitales, interlettrage légèrement ouvert (+0,06 em) ; aucune police externe
n'est embarquée dans les SVG. Il tient sur une ligne ; l’en-tête de l’application utilise également « LEGAT ».

Trois pistes ont été explorées (claires et sombres) ; les pistes B
« l'étoile guide » et C « l'orbite » sont conservées dans `explorations/`
jusqu'à la release, puis supprimées (méthode de la charte).

## Fichiers

| Fichier | Usage |
| --- | --- |
| `legat-mark.svg` | Symbole seul, carré (viewBox 64×64), fond clair |
| `legat-mark-dark.svg` | Symbole seul, fond sombre (étoiles et lignes blanches, Spica verte) |
| `legat-logo.svg` | Symbole + logotype (viewBox 300×128), fond clair |
| `legat-logo-dark.svg` | Symbole + logotype, fond sombre (Spica en accent vert) |
| `favicon.svg` | Version redessinée sur grille 16×16 (Spica et ses deux étoiles de base), lisible à 16 px ; variante `prefers-color-scheme: dark` intégrée (Spica verte, points blancs) — pas une réduction du grand symbole |
| `../public/favicon.svg` | Copie identique servie par l'application |
| `explorations/` | Pistes B et C (claires et sombres), documentées puis supprimées à la release |

## Couleurs

| Rôle | Valeur | Usage |
| --- | --- | --- |
| Principal | `#451DC7` | Symbole et logotype sur fond clair |
| Profond | `#360058` | Fonds sombres (bandeaux, couvertures PDF) |
| Accent | `#04F06A` | Réservé aux fonds sombres (Spica dans les déclinaisons sombres) |
| Encre | `#111111` | Logotype sur fond clair |
| Blanc | `#FFFFFF` | Logotype, étoiles et lignes sur fond sombre |

Ne jamais utiliser l'accent vert sur fond clair, et ne jamais poser le violet
principal sur le violet profond : ses contrastes sont insuffisants
(1,54:1 et 1,74:1). Contraste symbole/fond exigé : ≥ 3:1 dans toutes les
déclinaisons — mesures (`npm run check:contrast`) : `#451DC7`/`#FFFFFF` 9,32:1,
`#451DC7`/`#F7F5FC` 8,62:1, `#FFFFFF`/`#360058` 16,18:1,
`#04F06A`/`#360058` 10,54:1.

## Zone de protection et tailles minimales

- Zone de protection : ménager autour du logo un espace égal au **diamètre de
  Spica** (12,8 unités sur la grille 64, soit 1/5 de la hauteur du symbole).
  Aucun texte, filet ou autre signe dans cette zone.
- Taille minimale du symbole : 24 px à l'écran (16 px uniquement via
  `favicon.svg`), 8 mm en impression.
- Taille minimale du logo complet : 140 px de large à l'écran, 40 mm en
  impression.
- Ne pas déformer, incliner, ombrer, recolorer ni séparer symbole et
  logotype ; ne pas redessiner le symbole d'après une autre géométrie.

## Usages

- En-tête du dépôt (README) et profil GitHub : `legat-logo.svg` sur fond
  clair, `legat-logo-dark.svg` sur fond sombre (bascule via
  `prefers-color-scheme` quand le rendu le permet).
- Application web : `public/favicon.svg` en favicon, composant `BrandMark`
  (`src/web/components/BrandMark.tsx`, SVG inline `currentColor`, géométrie
  identique à `legat-mark.svg`) dans l'en-tête à côté du nom « LEGAT ».
  `BrandMark` est monochrome : l'accent vert de Spica n'existe que dans les
  fichiers SVG de la déclinaison sombre.
- Couvertures PDF : déclinaison sombre sur fond `#360058` (SPEC §19.3).
- Avatar, icône d'onglet, communications courtes : symbole seul.

---

## English version

Retained sign: **track A — the Virgo constellation**, with the historical symbol unchanged. Five stars arranged in
an arc on the 64×64 grid: **Spica** (α Virginis, the brightest star of Virgo)
at the apex, two four-point sparkles mid-arc, two dots at the base, all joined
by constellation lines. In mythology, Virgo is the goddess of justice:
the arc stands for the celestial vault and the balance of justice, the
lines for the links the tool draws between records, articles and obligations,
and Spica for the guiding star of its didactics. The “LEGAT” wordmark is vectorized in Poppins Light (300), capitals,
slightly open tracking (+0.06 em); no external font is embedded in the SVGs.
It uses one line; the application header also uses “LEGAT”.

Three tracks were explored (light and dark); tracks B “the guiding star” and
C “the orbit” are kept in `explorations/` until release, then removed (charter
method).

### Files

| File | Use |
| --- | --- |
| `legat-mark.svg` | Symbol alone, square (viewBox 64×64), light background |
| `legat-mark-dark.svg` | Symbol alone, dark background (white stars and lines, green Spica) |
| `legat-logo.svg` | Symbol + wordmark (viewBox 300×128), light background |
| `legat-logo-dark.svg` | Symbol + wordmark, dark background (Spica in accent green) |
| `favicon.svg` | Redrawn on a 16×16 grid (Spica and its two base stars), legible at 16 px; integrated `prefers-color-scheme: dark` variant (green Spica, white dots) — not a shrink of the large symbol |
| `../public/favicon.svg` | Identical copy served by the app |
| `explorations/` | Tracks B and C (light and dark), documented then removed at release |

### Colours

| Role | Value | Use |
| --- | --- | --- |
| Primary | `#451DC7` | Symbol and wordmark on light backgrounds |
| Deep | `#360058` | Dark backgrounds (bands, PDF covers) |
| Accent | `#04F06A` | Reserved for dark backgrounds (Spica in dark variants) |
| Ink | `#111111` | Wordmark on light backgrounds |
| White | `#FFFFFF` | Wordmark, stars and lines on dark backgrounds |

Never use the bright accent on a light background, and never place the primary
purple on the deep purple: their contrasts are insufficient (1.54:1 and
1.74:1). Required symbol/background contrast: ≥ 3:1 in every variant —
measured (`npm run check:contrast`): `#451DC7`/`#FFFFFF` 9.32:1,
`#451DC7`/`#F7F5FC` 8.62:1, `#FFFFFF`/`#360058` 16.18:1,
`#04F06A`/`#360058` 10.54:1.

### Protection zone and minimum sizes

- Protection zone: keep clear around the logo a space equal to **Spica's
  diameter** (12.8 units on the 64 grid, i.e. 1/5 of the symbol height). No
  text, rule or other sign inside this zone.
- Minimum symbol size: 24 px on screen (16 px only via `favicon.svg`),
  8 mm in print.
- Minimum full logo size: 140 px wide on screen, 40 mm in print.
- Do not deform, rotate, shadow, recolour or separate symbol and wordmark; do
  not redraw the symbol from another geometry.

### Usages

- Repository header (README) and GitHub profile: `legat-logo.svg` on light,
  `legat-logo-dark.svg` on dark (switch via `prefers-color-scheme` where the
  renderer allows it).
- Web app: `public/favicon.svg` as favicon, `BrandMark` component
  (`src/web/components/BrandMark.tsx`, inline `currentColor` SVG, geometry
  identical to `legat-mark.svg`) in the header next to the “LEGAT” name.
  `BrandMark` is monochrome: Spica's green accent exists only in the dark
  SVG files.
- PDF covers: dark variant on a `#360058` background (SPEC §19.3).
- Avatar, tab icon, short communications: symbol alone.
