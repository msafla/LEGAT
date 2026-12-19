# ASTRÉE MS CONSULTING — Spécification fonctionnelle et technique

**A**ide au **S**uivi des **T**raitements, des **R**egistres **E**t des **E**ngagements
*EN : **A**ccountability **S**upport: **T**racking **R**ecords, **E**ngagements & **E**vents*

| | |
| --- | --- |
| Statut | Spécification consolidée, prête pour implémentation |
| Date | 19/12/2026 |
| Licence du futur dépôt | MIT, open source |
| Projet de référence | CENTURION (`/mnt/c/Workspace/CENTURION`) |

> **Pour l'agent de code.** Lire d'abord `/mnt/c/Workspace/CENTURION/AGENTS.md`,
> `DESIGN.md` et `docs/MAINTENANCE.md` : ASTRÉE MS reprend son socle technique, ses
> règles et sa charte. Cette spécification dit **quoi** construire ; CENTURION
> montre **comment** le projet est construit. En cas de conflit, cette
> spécification l'emporte sur CENTURION. L'agent travaille de bout en bout
> sans s'arrêter, sauf aux points d'arrêt du § 30.4 et pour les ambiguïtés
> majeures définies au § 30.5.

---

## Sommaire

1. Vision, public, périmètre
2. Principes non négociables
3. Socle technique
4. Organisations, mode d'exercice, rôles
5. Module « Mon organisation »
6. Registre du responsable de traitement (art. 30.1)
7. Registre du sous-traitant (art. 30.2)
8. Registre des violations (art. 33 et 34)
9. Préparation de la notification CNIL
10. Préparation de l'alerte au responsable
11. Indicateur AIPD (art. 35)
12. Mes obligations
13. Définitions
14. Tableau de bord et recherche
15. Didactique : modèle de guidage
16. API-first
17. Clés d'API
18. IA-first : MCP, approbations, mode copier-coller
19. Exports, imports, PDF
20. Conservation et effacement
21. Bilinguisme
22. Contenus juridiques et contre-vérification
23. Charte et présentation
24. Modèle de données
25. Sécurité
26. Extensibilité (DORA, CRA, NIS2)
27. Tests et définition de « terminé »
28. Documentation et démo
29. Lots de livraison
30. Déploiement, publication et autonomie de l'agent
31. Hors périmètre
32. Journal des décisions

---

## 1. Vision, public, périmètre

### Vision

ASTRÉE MS CONSULTING tient les registres RGPD d'une ou plusieurs organisations et dit quelles
obligations s'appliquent, en expliquant chaque réponse. Il est **extrêmement
didactique sans jamais masquer la technique** : le terme juridique exact et son
article sont toujours visibles à côté de l'explication simple.

ASTRÉE MS est **API-first** (tout est une opération d'API, l'interface en est un
client) et **IA-first avec l'IA de la personne** (aucun modèle embarqué :
l'utilisateur branche Claude, Codex, Mistral Vibe ou un modèle local par MCP).

### Public

- PME sans juriste, référent RGPD débutant.
- DPO interne d'une organisation.
- DPO externe ou mutualisé qui suit plusieurs clients.

### Périmètre de la première version

- Registre du responsable de traitement (art. 30.1).
- Registre du sous-traitant (art. 30.2).
- Registre des violations (art. 33.5), avec préparation de la notification CNIL
  (responsable) et de l'alerte au responsable (sous-traitant).
- Indicateur « AIPD nécessaire ? » (art. 35). ASTRÉE MS **ne réalise pas** d'AIPD.
- Diagnostic des obligations (DPO, représentant, contrats, etc.).
- Définitions.
- Mono ou multi-organisation, FR et EN.

Focus exclusif RGPD. DORA, CRA et NIS2 viendront plus tard comme modules (§ 26).

---

## 2. Principes non négociables

Repris de CENTURION et adaptés :

1. **Local-first.** Auto-hébergé (Docker durci), aucune télémétrie, **aucun
   appel réseau sortant au runtime** sauf LDAP/OIDC configurés. Polices et
   assets embarqués.
2. **API-first.** Chaque fonction est d'abord une opération de l'API
   `/api/v1`. Interface, MCP et exports l'appellent. Exceptions listées au § 16.
3. **Trois surfaces équivalentes** : interface, API, MCP. Parité vérifiée par
   un test, exceptions comprises.
4. **Validation stricte.** Toute entrée (corps, query, arguments MCP, imports,
   JSON collé par l'utilisateur) passe par un schéma zod strict ; un champ
   inconnu est refusé.
5. **Tout est audité.** Chaque mutation métier écrit un événement d'audit
   (avant / après, acteur, canal, clé d'API, client MCP) dans la même
   transaction. Source et acteur viennent du contexte serveur, jamais de la
   requête.
6. **Didactique à quatre couches** sur chaque champ, sans mode qui masque la
   technique (§ 15).
7. **L'outil avertit, il ne bloque pas** les choix juridiques ; la décision est
   humaine et sa justification est écrite. Seules exceptions : les champs
   obligatoires de l'art. 30 pour valider une fiche (§ 6), et les règles de
   sécurité.
8. **Transparence des calculs** : délais, scores, conclusions affichent
   entrées, règle, formule et source.
9. **Une migration par changement de schéma**, jamais de modification d'une
   migration publiée.
10. **Versions de dépendances exactes**, données de test et de démo fictives,
    aucun secret dans le dépôt.
11. Interface, docs et messages visibles en **français et en anglais** ; code,
    identifiants et commentaires en **anglais**.

---

## 3. Socle technique

Identique à CENTURION (voir son `AGENTS.md`) :

- Node 24 (`engines: >=24 <25`), TypeScript strict, ESM.
- Serveur : Fastify 5, SQLite via better-sqlite3, zod 4.
- Web : React 19, Vite, Tailwind v4, composants shadcn.
- PDF : `takumi-pdf` avec composants React, comme `src/server/reports/report-pdf.tsx`
  de CENTURION.
- Import tableur : `exceljs`, `csv-parse`.
- MCP : `@modelcontextprotocol/server` en stdio, Code Mode (`search_api` +
  `execute`) dans une sandbox QuickJS/WebAssembly.
- Auth : mono-utilisateur sans connexion par défaut, LDAP (`ldapts`) ou OIDC
  (`openid-client`) en option.
- Tests : Vitest (unit, integration, security, mcp, content), Playwright (E2E).
- Lint et format : Biome.
- Docker : image distroless, utilisateur non root, signée (cosign), SBOM et
  provenance SLSA, comme CENTURION.

Arborescence attendue (calquée sur CENTURION) :

| Chemin | Contenu |
| --- | --- |
| `src/shared/` | Schémas zod, DTO, portées, bornes (`limits.ts`) |
| `src/server/core/` | Organisations, membres, clés, audit, événements, propositions, conservation |
| `src/server/modules/gdpr/` | Domaine RGPD : registres, violations, AIPD, obligations |
| `src/server/routes/` | Routes minces : valider, déléguer au domaine |
| `src/server/db/migrations/` | `NNN_nom.sql` |
| `src/server/reports/` | Gabarits PDF |
| `src/server/openapi/` | Génération OpenAPI depuis les schémas |
| `src/mcp/` | Serveur MCP stdio, catalogue, Code Mode, prompts |
| `src/web/` | Interface ; client API généré depuis l'OpenAPI |
| `content/` | Contenus juridiques et didactiques versionnés (§ 22) |
| `tests/` | `unit`, `integration`, `security`, `mcp`, `content`, `e2e` |

---

## 4. Organisations, mode d'exercice, rôles

### 4.1 Mode d'exercice

Au premier lancement, un écran demande :

> « Vous êtes DPO ou référent RGPD **d'une seule organisation**, ou **de
> plusieurs** (DPO externe, mutualisé, cabinet) ? »

- **Mode une organisation** : aucun sélecteur, interface la plus simple.
- **Mode plusieurs organisations** : sélecteur d'organisation dans le bandeau,
  tableau de bord transverse (§ 14), données strictement cloisonnées par
  organisation (registres, violations, exports, audit consultable).
- Passage une → plusieurs à tout moment. Retour plusieurs → une seulement s'il
  ne reste qu'une organisation.
- Chaque appel d'API et de MCP désigne une organisation (`/api/v1/orgs/{orgId}/…`).
  En mode une organisation, l'`orgId` unique reste explicite dans l'API.

### 4.2 Rôles

Mono-utilisateur sans connexion (défaut, écoute sur `127.0.0.1`) : la personne
est administrateur de l'instance et de toutes les organisations.

En mode équipe (LDAP/OIDC), rôles **par organisation** :

| Rôle | Droits |
| --- | --- |
| Lecteur | Tout lire dans l'organisation, exporter |
| Rédacteur | + créer et modifier des brouillons, préparer notifications et alertes, créer des violations |
| Valideur | + valider des fiches, clore des violations, enregistrer une notification ou une alerte envoyée, approuver des propositions |
| Administrateur d'organisation | + profil de l'organisation, membres de l'organisation, réglages de conservation, purge (§ 20) |

**Administrateur de l'instance** : comptes, création et suppression
d'organisations, clés d'API de toute portée, sauvegardes et restauration,
choix du mode d'exercice.

### 4.3 Fin de mission avec un client

L'administrateur de l'instance exporte l'organisation (JSON complet + PDF du
registre), puis la supprime avec double confirmation (saisie du nom).
**Interface uniquement** : ni API, ni MCP.

---

## 5. Module « Mon organisation »

Saisi une fois par organisation, réutilisé partout.

| Champ | Note |
| --- | --- |
| Raison sociale, SIREN (facultatif), adresse, pays, secteur | |
| Organisme public ou autorité publique (oui/non) | Entrée de la règle DPO (art. 37.1.a) |
| Établie dans l'UE (oui/non) ; si non, cible des personnes dans l'UE (art. 3.2) | Entrée de la règle représentant (art. 27) |
| Tranche d'effectif | Entrée de l'explication de l'art. 30.5 |
| Rôle(s) : responsable de traitement, sous-traitant, les deux | Active les registres correspondants |
| Langue par défaut des exports | FR ou EN |
| **DPO** : désigné (oui/non), volontaire ou obligatoire, interne/externe, nom, coordonnées, date de désignation, date de déclaration à la CNIL, numéro de désignation CNIL | § 12 |
| **Représentant dans l'UE** : identité, coordonnées, date du mandat | Si applicable |
| Point de contact violations (si pas de DPO) | Repris dans la notification CNIL |

**Parties prenantes** (référentiel partagé par organisation) : sous-traitants,
sous-traitants ultérieurs, clients (pour le rôle sous-traitant), destinataires,
responsables conjoints. Pour chacune : nom, pays, coordonnées, contact
protection des données, type(s), référence et date du contrat (art. 28.3) ou
de l'accord (art. 26), délai contractuel d'alerte en cas de violation (heures).

---

## 6. Registre du responsable de traitement (art. 30.1)

### 6.1 Assistant

Une fiche par traitement, une étape par écran, jauge de complétude, navigation
libre entre étapes, enregistrement en brouillon à tout moment.

| Étape | Champs | Article | Obligatoire pour valider |
| --- | --- | --- | --- |
| 1 | Nom du traitement ; responsable (pré-rempli) ; responsables conjoints (parties) | 30.1.a, 26 | Nom |
| 2 | Finalités (liste, une par ligne) ; activité de base de l'organisation (oui/non) | 30.1.b | ≥ 1 finalité |
| 3 | Base légale **par finalité** (6 choix) ; si intérêt légitime : intérêt poursuivi ; si obligation légale : texte | 6 | Conseillé, non obligatoire (hors art. 30) |
| 4 | Catégories de personnes concernées ; présence de mineurs ou de personnes vulnérables ; volume estimé (tranches) | 30.1.c | ≥ 1 catégorie |
| 5 | Catégories de données ; données sensibles (art. 9) et condition de l'art. 9.2 ; données d'infraction (art. 10) et fondement | 30.1.c, 9, 10 | ≥ 1 catégorie ; condition 9.2 si donnée sensible |
| 6 | Source des données (personne, tiers, public) | 14 | Non |
| 7 | Destinataires (internes, externes) ; sous-traitants (parties) | 30.1.d, 28 | ≥ 1 destinataire ou « aucun » coché |
| 8 | Transferts hors UE : pays, destinataire, garantie (adéquation, CCT, BCR, DPF, dérogation art. 49) | 30.1.e, 44 à 49 | Garantie si transfert |
| 9 | Durées de conservation **par catégorie de données** : base active, archive intermédiaire, point de départ, suggestion depuis les référentiels CNIL | 30.1.f | ≥ 1 durée ; « illimitée » refusée |
| 10 | Mesures de sécurité (liste guidée + texte libre) | 30.1.g, 32 | ≥ 1 mesure |
| 11 | Criblage AIPD (§ 11) ; si AIPD réalisée : référence, date, risque résiduel élevé (oui/non) | 35, 36 | Non |

### 6.2 Contrôles pédagogiques (avertissements, non bloquants)

- Finalité vague (« gestion », « divers », « autres », < 4 mots).
- Consentement comme base légale d'un traitement sur des salariés ou candidats.
- Intérêt légitime sans intérêt décrit.
- Donnée sensible sans condition de l'art. 9.2 (**bloquant pour valider**).
- Durée « illimitée » (**bloquant**), durée sans point de départ.
- Transfert hors UE sans garantie (**bloquant pour valider**).
- Sous-traitant sans contrat référencé.
- Responsables conjoints sans accord référencé.
- Mineurs ou personnes vulnérables : rappel et entrée du criblage AIPD.

Chaque avertissement : message, règle, article, lien vers la définition.

### 6.3 Cycle de vie et versions

| Statut | Sens |
| --- | --- |
| Brouillon | Jamais validée |
| Validée | Version de référence du registre |
| Révision en cours | Une version validée existe ; un brouillon de révision est ouvert |
| À réviser | Date de revue dépassée (calculé) |
| Close | Traitement arrêté ; date de clôture ; archivée, jamais supprimée avant la fin de conservation (§ 20) |

- Valider exige les champs obligatoires ci-dessus.
- Modifier une fiche validée ouvre un **brouillon de révision** ; la version
  validée reste celle du registre jusqu'à validation de la révision. Toutes les
  versions validées restent consultables.
- Date de revue obligatoire, **validation + 1 an** par défaut, modifiable.
- Badge **« Validée via IA »** si la validation vient d'une clé de type
  Assistant IA en mode direct ; le tableau de bord liste les fiches « validées
  par l'IA, non relues ». Une relecture humaine (bouton « Marquer comme relue »)
  retire le badge et est auditée.

### 6.4 Explication de l'art. 30.5

Encadré dans le registre : l'exemption pour les structures de moins de 250
salariés ne vaut que si le traitement est occasionnel, sans risque, et sans
données sensibles ou d'infraction ; en pratique, la tenue du registre
s'impose presque toujours.

---

## 7. Registre du sous-traitant (art. 30.2)

Une fiche par **client responsable** et par **catégorie de traitement** effectuée
pour son compte.

| Champ | Article |
| --- | --- |
| Sous-traitant (l'organisation), son DPO, son représentant | 30.2.a |
| Client responsable (partie), son DPO, son représentant | 30.2.a |
| Catégories de traitements effectués pour le compte du client | 30.2.b |
| Sous-traitants ultérieurs (parties) et type d'autorisation : générale ou spécifique ; date d'information ou d'accord du client | 28.2, 28.4 |
| Transferts hors UE et garanties | 30.2.c |
| Mesures de sécurité | 30.2.d, 32 |
| Contrat : référence, date, clauses de l'art. 28.3 cochées une à une | 28.3 |
| Délai contractuel d'alerte en cas de violation (heures) | 33.2 |

Pédagogie propre au rôle : agir uniquement sur instruction documentée
(art. 28.3.a, 29) ; un sous-traitant qui détermine les finalités devient
responsable (art. 28.10) ; obligations propres du sous-traitant (registre,
sécurité, alerte, assistance au responsable).

Même cycle de vie et versions que le § 6.3.

---

## 8. Registre des violations (art. 33 et 34)

### 8.1 Volets

Une violation est un objet unique avec deux volets, activés selon les
traitements touchés :

| Volet | Activé si | Produit |
| --- | --- | --- |
| Responsable | ≥ 1 fiche du registre RT touchée, ou violation importée d'un paquet d'alerte (§ 10.5) | Évaluation, décisions, notification CNIL (§ 9), communication aux personnes |
| Sous-traitant | ≥ 1 fiche du registre ST touchée | Un paquet d'alerte **par client concerné** (§ 10) |

### 8.2 Parcours

1. **Prise de connaissance**
   - Date et heure de prise de connaissance (instant, stocké en UTC, affiché en
     heure de Paris ou du fuseau de l'organisation).
   - Mode de détection, personne qui a détecté.
   - Début et fin de la violation (dates, éventuellement estimées, ou « en cours »).
   - Volet responsable : compte à rebours **72 h réelles** depuis la prise de
     connaissance (art. 33.1), robuste aux changements d'heure.
   - Volet sous-traitant : compte à rebours sur le délai contractuel de chaque
     client ; à défaut, rappel « dans les meilleurs délais » (art. 33.2) et
     rappel qu'un sous-traitant ne notifie pas la CNIL.
2. **Qualification**
   - Nature : confidentialité, intégrité, disponibilité (plusieurs possibles).
   - Circonstances : perte ou vol d'équipement, publication non voulue, envoi
     au mauvais destinataire, piratage, logiciel malveillant, erreur interne,
     autre.
   - Origine : interne / externe, accidentelle / malveillante, inconnue.
   - Traitements touchés (choisis dans les registres) : pré-remplissent
     catégories de données et de personnes.
   - Nombre approximatif de personnes et d'enregistrements (global et par
     client pour le volet sous-traitant).
   - Personnes situées dans d'autres États membres (oui/non, lesquels).
   - Rappel de minimisation : ne pas saisir l'identité des victimes ; seulement
     catégories et nombres.
3. **Évaluation de la gravité (méthode ENISA)**

   Source : ENISA, *Recommendations for a methodology of the assessment of
   severity of personal data breaches*, Working Document v1.0, décembre 2013
   (autorités grecque et allemande avec l'ENISA). Contre-vérifiée le
   19/12/2026 sur le PDF officiel :
   `https://www.enisa.europa.eu/sites/default/files/publications/Data%20breach%20severity%20methodology_1.0.pdf`.
   La méthode est antérieure au RGPD (conçue pour la directive ePrivacy) ;
   l'outil le dit.

   - **Formule** (§ 2.2 et 3.2 du document) : `SE = DPC × EI + CB`. EI corrige
     DPC par multiplication ; CB ne peut qu'augmenter le score.
   - **DPC** (contexte de traitement des données, Annexe 1, tableau 1, p. 9-10).
     Score final entre 1 et 4. Si plusieurs catégories sont touchées, on
     retient le **score le plus élevé**. Tout ajustement du score de base
     exige une explication écrite.

     | Catégorie | Base | Ajustements prévus (score obtenu) |
     | --- | --- | --- |
     | Données simples (identité, coordonnées, formation, vie familiale, parcours) | 1 | → 2 profilage ou situation sociale/financière déductible ; → 3 hypothèses sur santé, vie sexuelle, opinions politiques ou religieuses ; → 4 personnes vulnérables ou mineurs, sécurité ou état physique/psychologique en jeu |
     | Données comportementales (localisation, trafic, préférences, habitudes) | 2 | → 1 pas d'éclairage substantiel ou données publiques ; → 3 profil détaillé de la vie quotidienne ; → 4 profil fondé sur des données sensibles |
     | Données financières (revenus, transactions, relevés, cartes, factures, aides sociales financières) | 3 | → 1 aucun éclairage substantiel (simple qualité de client) ; → 2 éclairage non significatif (numéro de compte seul) ; → 4 informations complètes permettant la fraude, ou profil social/financier détaillé |
     | Données sensibles (santé, opinions politiques, vie sexuelle…) | 4 | → 1 pas d'éclairage substantiel ou données publiques ; → 2 hypothèses générales ; → 3 hypothèses sur une information sensible |

     Facteurs de contexte à expliquer (Annexe 1, A2) : volume, caractéristiques
     du responsable, caractéristiques des personnes, invalidité ou inexactitude
     connue des données, disponibilité publique.
     *Note de contre-vérification* : la ligne « données sensibles → 1 » du
     document indique « decreased by 1 » alors que le score obtenu est 1 ;
     l'outil retient le **score obtenu** (1), seul cohérent avec la base 4.
   - **EI** (facilité d'identification, § 3.1.2 et Annexe 2, p. 17-18) : quatre
     niveaux linéaires, le plus élevé applicable est retenu.

     | Niveau | Valeur |
     | --- | --- |
     | Négligeable | 0,25 |
     | Limitée | 0,5 |
     | Significative | 0,75 |
     | Maximale (identification directe, sans recherche) | 1 |

     L'Annexe 2 donne des exemples par identifiant (nom complet, numéro
     d'identification, téléphone ou adresse, e-mail, photo, pseudonyme) :
     repris comme exemples didactiques.
   - **CB** (circonstances, § 3.1.3 et Annexe 3, p. 19-20) : les points de
     chaque élément **s'additionnent**.

     | Élément | 0 | +0,25 | +0,5 |
     | --- | --- | --- | --- |
     | Perte de confidentialité | Exposition sans preuve de traitement illicite (ordinateur perdu, matériel jeté sans effacement) | Diffusion à des destinataires **connus** (e-mail mal adressé, accès d'un client au compte d'un autre) | Diffusion à un nombre **inconnu** de destinataires (publication sur Internet, P2P, revente) |
     | Perte d'intégrité | Données modifiées sans usage incorrect constaté, original récupéré | Modifiées, possiblement utilisées à tort, **récupérables** | Modifiées, possiblement utilisées à tort, **non récupérables** |
     | Perte de disponibilité | Récupérables sans difficulté | Indisponibilité **temporaire** | Indisponibilité **définitive** |
     | Intention malveillante | — | — | Action intentionnelle visant le responsable ou les personnes |

     CB va donc de 0 à +2.
   - **Niveaux** (§ 3.2, p. 12) :

     | Score | Niveau | Conséquences pour les personnes (résumé du document) |
     | --- | --- | --- |
     | SE < 2 | **Faible** | Pas d'effet, ou quelques désagréments surmontés sans problème |
     | 2 ≤ SE < 3 | **Moyen** | Désagréments importants, surmontés malgré quelques difficultés |
     | 3 ≤ SE < 4 | **Élevé** | Conséquences importantes, surmontées avec de sérieuses difficultés |
     | SE ≥ 4 | **Très élevé** | Conséquences importantes, voire irréversibles, possiblement insurmontables |

   - **Drapeaux** (§ 3.3), affichés sans modifier le score : **plus de 100
     personnes concernées** ; **données inintelligibles** (chiffrement fort,
     clé non compromise). Le second renvoie à l'exception de l'art. 34.3.a.
   - Le niveau est une aide : la personne peut le corriger avec une
     justification. La méthode elle-même précise que ses scores ne valent que
     dans sa formule et n'ont pas de portée juridique.
   - Les seuils de suggestion de l'étape 4 (Moyen, Élevé) sont un choix
     d'ASTRÉE MS, pas de l'ENISA ; l'outil le dit.
   - Barème versionné dans `content/` avec cette source (§ 22).
4. **Décisions** (volet responsable), chacune avec suggestion et justification
   obligatoire :
   - **Notifier la CNIL** : suggéré à partir de **Moyen**. Ne pas notifier
     exige d'expliquer pourquoi la violation est « peu susceptible d'engendrer
     un risque » (art. 33.1). Notification après 72 h : motif du retard
     obligatoire.
   - **Communiquer aux personnes** : suggéré à partir d'**Élevé** (art. 34.1).
     Exceptions de l'art. 34.3 choisies explicitement : a) données
     inintelligibles (chiffrement), b) mesures ultérieures supprimant le risque
     élevé, c) effort disproportionné → communication publique.
5. **Suivi**
   - Chronologie horodatée (événements libres et automatiques).
   - Mesures prises et envisagées (immédiates, moyen terme), y compris pour
     atténuer les effets.
   - Notifications et compléments enregistrés (§ 9), alertes envoyées (§ 10),
     communication aux personnes (date, moyen, contenu résumé).
   - Statut : **Ouverte** → **Close** (date et motif). Réouverture possible,
     auditée.

### 8.3 Règles

- Une violation n'est **jamais supprimée avant la fin de sa durée de
  conservation** (§ 20) ; on la corrige, la correction est historisée.
- Toutes les violations sont documentées, notifiées ou non (art. 33.5).

---

## 9. Préparation de la notification CNIL (volet responsable)

Onglet « Notification CNIL » de la violation. Quatre couches didactiques par
champ. Toujours **en français** (formulaire de la CNIL).

**Socle légal obligatoire (art. 33.3)** :

1. Nature de la violation, catégories et nombre approximatif de personnes
   concernées, catégories et nombre approximatif d'enregistrements.
2. Nom et coordonnées du DPO ou d'un autre point de contact.
3. Conséquences probables.
4. Mesures prises ou envisagées, y compris pour atténuer les effets.

**Champs complémentaires du formulaire de la CNIL** :

- Type : initiale, complémentaire (art. 33.4), complète en une fois.
- Identité de l'organisme ; secteur.
- Dates : début, fin, prise de connaissance.
- Circonstances, origine, nature.
- Sous-traitant impliqué (partie).
- Personnes dans d'autres États membres → explication du guichet unique et de
  l'autorité chef de file (art. 56).
- Communication aux personnes : faite, prévue, non faite + justification.
- Motif du retard si > 72 h.

**Comportement** :

- Pré-remplissage depuis la violation, le profil (DPO, contact) et les
  traitements touchés.
- Jauge « prêt à notifier » et liste des champs manquants.
- Bouton « Copier » par bloc pour recopier dans le téléservice de la CNIL ;
  PDF du dossier (§ 19).
- Après envoi : date et heure d'envoi, type, numéro de notification CNIL.
- Notifications complémentaires chaînées à l'initiale, chacune avec son
  dossier versionné.
- La correspondance champ par champ avec le formulaire en vigueur est
  contre-vérifiée à chaque release (§ 22).
- ASTRÉE MS **n'envoie rien** : il prépare, la personne notifie.

---

## 10. Préparation de l'alerte au responsable (volet sous-traitant, art. 33.2)

### 10.1 Un paquet par client

Un paquet par client responsable concerné, contenant **uniquement les données
de ce client** (pas de divulgation d'un client à un autre).

### 10.2 Contenu

- Identité du sous-traitant, contact de suivi.
- Traitements et contrat concernés (registre ST).
- Date et heure de prise de connaissance par le sous-traitant.
- Description, nature, circonstances.
- Catégories de données et de personnes, nombres approximatifs **pour ce client**.
- Conséquences probables, mesures prises.
- Sous-traitants ultérieurs impliqués.
- Éléments encore inconnus et date prévue du prochain complément.

### 10.3 Délai

Compte à rebours sur le délai contractuel du client ; à défaut, rappel
« dans les meilleurs délais ».

### 10.4 Formats et suivi

- PDF dans la langue du client (FR ou EN).
- JSON structuré, schéma public versionné (`astree.processor-alert/v1`),
  importable par un responsable qui utilise ASTRÉE MS.
- Suivi par client : date d'envoi, moyen, accusé de réception, compléments
  versionnés.

### 10.5 Import côté responsable

Importer un paquet JSON crée une violation pré-remplie (volet responsable).
La prise de connaissance du responsable vaut **par défaut la date de réception
de l'alerte** (modifiable) ; ses 72 h démarrent alors. L'outil explique
pourquoi : le responsable est réputé avoir connaissance de la violation quand
son sous-traitant l'en informe.

---

## 11. Indicateur AIPD (art. 35)

ASTRÉE MS ne réalise pas d'AIPD. Pour chaque fiche RT, il calcule une conclusion
avec sa trace.

### 11.1 Règles, dans cet ordre

1. Type de traitement de la **liste obligatoire CNIL** (délibération
   n° 2018-327) → **Nécessaire**.
2. Cas de l'**art. 35.3** (évaluation systématique et approfondie avec
   profilage à effets juridiques ; données sensibles ou d'infraction à grande
   échelle ; surveillance systématique à grande échelle d'une zone accessible
   au public) → **Nécessaire**.
3. Type de la **liste d'exemption CNIL** (délibération n° 2019-118) →
   **Non requise**.
4. **Critères du CEPD (WP248)** :
   1. évaluation ou scoring ;
   2. décision automatisée avec effet juridique ou similaire ;
   3. surveillance systématique ;
   4. données sensibles ou à caractère hautement personnel ;
   5. grande échelle ;
   6. croisement ou combinaison d'ensembles de données ;
   7. personnes vulnérables ;
   8. usage innovant ou nouvelle technologie ;
   9. traitement qui empêche d'exercer un droit ou de bénéficier d'un service
      ou d'un contrat.

   ≥ 2 critères → **Nécessaire** ; 1 → **À apprécier** (explication) ;
   0 → **Non requise a priori**.

### 11.2 Fonctionnement

- Les critères sont **pré-cochés** depuis les réponses de la fiche (données
  sensibles → critère 4 ; mineurs/vulnérables → 7 ; volume → 5 ; transferts,
  croisements déclarés, etc.), puis confirmés par la personne.
- Les types des listes CNIL sont présentés comme des questions oui/non, les
  plus probables mis en avant d'après la fiche.
- Toute modification de la fiche relance l'évaluation ; date de réexamen
  proposée.
- Si AIPD nécessaire : champs « AIPD réalisée » (référence, date) et « risque
  résiduel élevé ». Risque résiduel élevé → rappel de la **consultation
  préalable de la CNIL** (art. 36) avant la mise en œuvre.
- Trace affichée : critères retenus, réponse déclenchante, source et version
  de la liste.

---

## 12. Mes obligations

Calculées depuis le profil et les fiches, réévaluées à chaque changement.
Statut : **Applicable**, **Non applicable**, **À vérifier**, avec raisonnement
affiché. La personne peut forcer « Non applicable » avec une justification
écrite (auditée).

| Obligation | Règle | Alertes |
| --- | --- | --- |
| **Désigner un DPO** (art. 37.1) | a) autorité ou organisme public (hors juridictions) ; b) activités de base = suivi régulier et systématique à grande échelle ; c) activités de base = traitement à grande échelle de données sensibles ou d'infraction. Entrées : profil + fiches marquées « activité de base » avec grande échelle et surveillance ou données sensibles/infraction | « DPO obligatoire, aucun DPO renseigné » ; « DPO désigné, non déclaré à la CNIL » (art. 37.7) ; « coordonnées du DPO non publiées » |
| Représentant dans l'UE (art. 27) | Non établi dans l'UE et ciblant des personnes dans l'UE, sauf exception de l'art. 27.2 | Mandat absent |
| Tenir les registres (art. 30) | Presque toujours ; art. 30.5 expliqué | Fiches à réviser, registre vide |
| AIPD (art. 35) | Indicateur par fiche | AIPD nécessaire non référencée |
| Consultation préalable (art. 36) | Risque résiduel élevé déclaré | Rappel |
| Contrat de sous-traitance (art. 28.3) | Chaque sous-traitant | Contrat absent ; clauses manquantes |
| Accord de responsables conjoints (art. 26) | Responsables conjoints déclarés | Accord absent |
| Information des personnes (art. 13, 14) | Chaque traitement | Rappel des mentions attendues |
| Procédure d'exercice des droits (art. 12 à 22) | Toujours | Rappel : délai d'un mois (art. 12.3) |
| Transferts (art. 44 à 49) | Destinataire hors UE | Garantie absente |
| Violations (art. 33, 34) | Toujours | Violation ouverte ; délai dépassé |

Explications intégrées : « grande échelle », « activité de base », « suivi
régulier et systématique » (lignes directrices WP243) ; un DPO désigné
volontairement est soumis aux mêmes règles.

---

## 13. Définitions

Glossaire consultable à part, recherche plein texte, et lien depuis chaque
terme souligné de l'interface (infobulle + page).

Chaque entrée :

- définition légale citée mot pour mot, article, lien source ;
- explication simple ;
- exemple et contre-exemple (fictifs) ;
- termes voisins (ex. pseudonymisation / anonymisation) ;
- champs d'ASTRÉE MS qui utilisent le terme.

Noyau : définitions de l'art. 4 (donnée à caractère personnel, traitement,
limitation, profilage, pseudonymisation, fichier, responsable, sous-traitant,
destinataire, tiers, consentement, violation, données génétiques, biométriques,
concernant la santé, établissement principal, représentant, entreprise,
autorité de contrôle concernée, traitement transfrontalier) ; données sensibles
(art. 9) et d'infraction (art. 10) ; finalité, base légale, intérêt légitime,
minimisation, durée de conservation ; responsables conjoints, sous-traitant
ultérieur, DPO ; AIPD, risque élevé, grande échelle, activité de base ;
transfert, décision d'adéquation, CCT, BCR, DPF, autorité chef de file ;
confidentialité, intégrité, disponibilité, anonymisation ; notification,
communication.

---

## 14. Tableau de bord et recherche

Tableau de bord (par organisation, et transverse en mode plusieurs) :

- Bandeau violet : violations ouvertes avec comptes à rebours (72 h CNIL,
  délais clients), obligations non couvertes.
- Fiches à réviser ; fiches « validées par l'IA, non relues ».
- AIPD nécessaires non référencées.
- Propositions IA en attente d'approbation.
- Clés d'API expirant sous 30 jours.
- Éléments effaçables (§ 20).
- Complétude des registres.

Recherche : fiches, violations, parties, définitions ; résultats cloisonnés
par organisation et par droits.

---

## 15. Didactique : modèle de guidage

### 15.1 Quatre couches par champ, toujours visibles

1. **Question simple** (« Pourquoi collectez-vous ces données ? »).
2. **Terme juridique exact et source** (*Finalité du traitement*, art. 30.1.b),
   extrait de l'article dépliable.
3. **Explication** : ce que la loi attend, exemple, contre-exemple, erreurs
   fréquentes.
4. **Contrôle** : avertissement ou blocage, avec la règle et l'article.

Aucun mode « expert » ne masque une couche ; les explications longues sont
repliables mais présentes.

### 15.2 Objet de guidage unique

Un même objet sert l'interface, l'API et le MCP :

```
guidance: {
  missing: [{ field, label, article }],
  warnings: [{ code, field, message, rule, article, blocking }],
  next: { field, question, help },      // prochaine question à poser
  terms: [termId]                        // termes à expliquer
}
```

Renvoyé par chaque réponse d'écriture et par `GET …/guidance` sur une fiche,
une violation, une notification ou une alerte. L'IA peut ainsi mener
l'entretien à la place de l'assistant à étapes, avec la même pédagogie.

---

## 16. API-first

### 16.1 Principes

1. **Le contrat avant l'écran** : chaque fonction est définie comme opération
   (schéma d'entrée, de sortie, erreurs) avant toute interface.
2. **OpenAPI 3.1** généré depuis les schémas zod, servi par
   `GET /api/v1/openapi.json`, avec documentation lisible hors ligne. Le client
   web est généré depuis ce contrat.
3. Routes versionnées `/api/v1/…` ; ressources d'organisation sous
   `/api/v1/orgs/{orgId}/…`.
4. Erreurs `application/problem+json` (RFC 9457), messages FR/EN selon
   `Accept-Language`.
5. Pagination par curseur, filtres et tri explicites.
6. Concurrence optimiste : `ETag` en réponse, `If-Match` obligatoire pour
   modifier, `412` en cas de conflit.
7. `Idempotency-Key` sur les créations.
8. Limitation de débit par clé et par session.
9. Guidage dans chaque réponse d'écriture (§ 15.2).
10. **Flux d'événements** `GET /api/v1/events?since=<curseur>` (fiche validée,
    violation ouverte, échéance proche, clé expirant…). Les intégrations
    interrogent ce flux. **Pas de webhook** : ASTRÉE MS n'envoie rien sur le réseau.

### 16.2 Exceptions à la parité

| Action | Interface | API | MCP |
| --- | --- | --- | --- |
| Purge après conservation (§ 20) | Oui | **Non** | **Non** |
| Suppression d'une organisation | Oui | **Non** | **Non** |
| Gestion des comptes et des clés | Oui | Oui (portées dédiées) | **Non** |
| Modifier les portées d'une clé Assistant IA | Oui | Oui (`keys:manage`) | **Non** |
| Restaurer une sauvegarde | Oui | Oui (`backups:restore`) | **Non** |

Le test de parité liste ces exceptions et échoue sur toute autre différence.

---

## 17. Clés d'API

### 17.1 Création

- Libellé.
- Type : **Intégration** (script, outil tiers) ou **Assistant IA** (connexion MCP).
- Portées (§ 17.3).
- Organisation(s) autorisée(s).
- Date d'expiration : **facultative ; par défaut 1 an après la génération ;
  maximum 1 an**. Une date plus proche est possible, jamais plus lointaine ;
  pas de clé sans expiration.
- Pour chaque portée d'écriture d'une clé Assistant IA : mode **Direct** ou
  **Avec approbation** (§ 18.3), et lieu d'approbation.

### 17.2 Cycle de vie

- La clé est **affichée une seule fois** à la création, avec bouton « Copier »
  et avertissement explicite. Ensuite seuls le préfixe et les 4 derniers
  caractères restent visibles (ex. `astree_k1_7Fq…9xQ2`).
- Le serveur ne stocke qu'une empreinte (SHA-256 d'une clé à forte entropie,
  ≥ 256 bits aléatoires).
- **Révocation immédiate** (interface ou API).
- Alertes d'expiration à J-30 et J-7 (tableau de bord, flux d'événements).
- Dernière utilisation affichée ; chaque appel audité avec l'identifiant de la clé.
- **Pas d'escalade** : une clé ne peut pas porter plus de droits que son
  créateur, ni créer une clé plus puissante qu'elle.

### 17.3 Portées (`domaine:action`, restreintes par organisation)

| Domaine | Actions |
| --- | --- |
| `organisations` | `read`, `write` |
| `parties` | `read`, `write` |
| `controller_records` | `read`, `write`, `validate`, `close` |
| `processor_records` | `read`, `write`, `validate`, `close` |
| `breaches` | `read`, `write`, `close` |
| `cnil_notifications` | `prepare`, `record` |
| `processor_alerts` | `prepare`, `record` |
| `obligations` | `read`, `override` |
| `dpia_screening` | `read`, `write` |
| `definitions` | `read` |
| `exports` | `pdf`, `csv`, `json` |
| `imports` | `write` |
| `retention` | `read` |
| `events` | `read` |
| `audit` | `read` |
| `proposals` | `read`, `approve` |
| `members` | `read`, `write` |
| `keys` | `manage` |
| `backups` | `create`, `restore` |

Clés **Assistant IA** : interdites de `keys:manage`, `members:write`,
`backups:restore`, `proposals:approve`. À la création, `breaches:read` est
**décoché par défaut** avec l'avertissement du § 18.5.

---

## 18. IA-first : MCP, approbations, mode copier-coller

### 18.1 Principe

Aucun modèle embarqué, aucune clé de fournisseur d'IA stockée. La personne
branche son assistant : Claude, Codex, Mistral Vibe, ou un modèle local
(Ollama, LM Studio, llama.cpp, vLLM).

### 18.2 Serveur MCP

- Processus stdio séparé, authentifié auprès du backend par une **clé
  Assistant IA** (variable d'environnement). **Les portées de la clé sont les
  permissions MCP** : un seul réglage.
- **Code Mode** comme CENTURION : `search_api` (API décrite en TypeScript,
  générée depuis l'OpenAPI) et `execute` (script isolé QuickJS). Les sorties
  sont projetées sur les schémas de sortie.
- **Prompts MCP** (parcours guidés) : créer une fiche RT, créer une fiche ST,
  déclarer une violation, préparer la notification CNIL, alerter un
  responsable, diagnostiquer mes obligations, cribler un traitement pour
  l'AIPD, expliquer un terme, réviser mes fiches.
- Langue : contenus servis dans la langue demandée.
- Interdits MCP (même en mode direct) : modifier les permissions MCP, gérer
  comptes et clés, restaurer une sauvegarde, purger, supprimer une organisation.

### 18.3 Écritures : direct ou avec approbation

| Mode (par portée d'écriture) | Effet |
| --- | --- |
| Direct | L'écriture s'applique immédiatement (y compris valider une fiche, clore une violation, enregistrer une notification). Historisée avec canal `mcp`, client MCP et clé ; annulable par retour à la version précédente. |
| Avec approbation | L'écriture crée une **proposition** (résumé, diff avant/après, avertissements, articles). Elle s'applique seulement après approbation humaine. |

### 18.4 Lieu d'approbation

- **Dans l'assistant** par **élicitation MCP** : le serveur demande au client
  d'afficher le formulaire d'approbation (résumé, diff, avertissements) ;
  la personne répond Approuver / Refuser.
- **Dans ASTRÉE MS** : écran « À approuver ».
- Si le client ne gère pas l'élicitation, repli automatique dans ASTRÉE MS.
- Réglage par clé : « dans l'assistant ou dans ASTRÉE MS » (défaut) ou
  « dans ASTRÉE MS uniquement ».
- L'audit enregistre le lieu (interface, assistant + nom du client, API).
- **Risque accepté** : un client MCP réglé pour accepter automatiquement les
  élicitations rend l'approbation équivalente au mode direct ; la trace d'audit
  du client utilisé est la seule mesure.
- Propositions : durée de validité bornée, nombre de propositions en attente
  borné par clé, rejet si la donnée a changé depuis (révision).

### 18.5 Avertissement de confidentialité

Affiché dans l'interface (création de clé Assistant IA) et la documentation :
les données lues par un assistant hébergé sont transmises à son fournisseur de
modèle, ce qui constitue en soi un traitement, voire un transfert, à documenter.
Un modèle local est recommandé pour les violations.

### 18.6 Mode copier-coller (sans MCP)

Pour une IA utilisée dans un navigateur :

- Bouton **« Préparer pour mon IA »** sur une étape, une fiche, une violation :
  copie une consigne, le schéma JSON attendu et le guidage courant.
- Zone **« Coller la réponse de mon IA »** : JSON validé strictement, enregistré
  comme **brouillon** (jamais validé directement), avec affichage des écarts.

---

## 19. Exports, imports, PDF

### 19.1 Exports

| Export | Formats |
| --- | --- |
| Fiche RT ou ST | PDF |
| Registre complet RT, ST | PDF (prêt pour un contrôle, art. 30.4), CSV, XLSX au format du modèle de registre de la CNIL |
| Fiche de violation | PDF |
| Dossier de notification CNIL | PDF (FR) |
| Paquet d'alerte client | PDF (langue du client), JSON `astree.processor-alert/v1` |
| Rapport d'obligations | PDF |
| Procès-verbal d'effacement | PDF |
| Organisation complète | JSON (schéma versionné) |

### 19.2 Imports

- Registre existant depuis le modèle tableur de la CNIL (CSV/XLSX) → fiches
  en **brouillon**, aperçu et rapport d'erreurs avant validation.
- Paquet d'alerte JSON (§ 10.5).
- Organisation complète JSON (migration entre instances).
- JSON produit par l'IA (§ 18.6).

### 19.3 PDF dans la charte CENTURION

Même moteur et même gabarit que le rapport PDF de CENTURION.

- **Couverture** : fond `#360058` avec dégradé radial vers `#451DC7` ; titre en
  Poppins 300, mot-clé en 600 ; symbole étoile ; accent `#04F06A` réservé à ce
  fond sombre ; organisation, date, langue, version.
- **Pages intérieures** : fond blanc, en-tête fin violet ; pied de page :
  organisation, nature du document, date de génération, « page x / y » ;
  tableaux à filets `#E5E0F0`, une ligne sur deux `#F7F5FC` ; statuts en badge
  couleur + libellé + icône ; encadrés « Article » pour les citations ;
  chiffres en alignement tabulaire.
- **Dernière page** : empreinte SHA-256 des données sources, version des
  contenus juridiques, mention « ne constitue pas un conseil juridique ».
- Test de rendu : chaque gabarit est comparé à une capture de référence.

---

## 20. Conservation et effacement

- Durée de conservation par type : fiches RT closes, fiches ST closes,
  violations closes. **5 ans après la clôture** par défaut, modifiable par
  organisation.
- Une fois la durée écoulée : « N éléments peuvent être effacés » au tableau de
  bord ; liste consultable par l'API et le MCP
  (`GET /api/v1/orgs/{orgId}/retention/candidates`).
- **Effacement jamais automatique.** Seulement par un bouton dans l'interface,
  double confirmation, administrateur d'organisation. **Ni API, ni MCP.**
- Avant l'échéance, rien ne peut être effacé, quel que soit le canal.
- Trace : l'audit garde quoi (type et identifiant), quand, qui, sans le contenu
  effacé ; procès-verbal d'effacement en PDF.

---

## 21. Bilinguisme

- Interface FR et EN, choix de langue dans le bandeau et par utilisateur.
- Textes du RGPD : versions officielles FR et EN (EUR-Lex).
- Listes et référentiels de la CNIL : français original et version anglaise,
  chacun avec lien vers la source. Aucune mention « traduction non officielle ».
- Exports dans la langue choisie, sauf le dossier de notification CNIL, toujours
  en français.
- Erreurs d'API selon `Accept-Language`.

---

## 22. Contenus juridiques et contre-vérification

### 22.1 Contenus versionnés (`content/`)

- Extraits du RGPD (FR, EN).
- Définitions (§ 13).
- Aide des champs (quatre couches).
- Listes AIPD de la CNIL (obligatoire, exemption), critères WP248.
- Barème ENISA.
- Référentiels de durées de conservation de la CNIL.
- Correspondance avec le formulaire de notification de la CNIL.
- Modèle de registre de la CNIL (colonnes pour import / export).

Chaque élément porte : identifiant, langue, **source (URL)**, date de
consultation, version, citation mot pour mot le cas échéant. Format validé par
zod au build. La version des contenus est affichée dans l'interface et les PDF.
Toute mise à jour passe par une release.

### 22.2 Contre-vérification (pas de relecteur externe)

- Copie hors ligne des textes sources dans le dépôt.
- Test automatique : chaque citation figure mot pour mot dans sa source ;
  chaque terme référencé existe ; chaque champ a son aide FR et EN ; chaque
  article cité existe.
- Checklist de release : double contrôle indépendant (un agent, une personne)
  des citations, du barème ENISA, des listes AIPD, de la correspondance avec le
  formulaire CNIL, des durées de conservation.
- Mention « ne constitue pas un conseil juridique » dans l'interface, les PDF
  et la documentation.

---

## 23. Charte et présentation

Reprise de la charte de CENTURION (`DESIGN.md`, `src/web/styles.css`).

| Token | Valeur |
| --- | --- |
| `brand-primary` | `#451DC7` |
| `brand-deep` | `#360058` |
| `brand-accent` | `#04F06A` (fonds sombres uniquement) |
| `ink` | `#111111` |
| `surface` | `#FFFFFF` |
| `surface-soft` | `#F7F5FC` |
| `border` | `#E5E0F0` |
| `text-secondary` | `#625B70` |

- Poppins embarquée : 300 titres, 400 texte, 500/600 actions.
- Composants shadcn, boutons en pilule, grille de 8 px, rayon 8 px pour les
  panneaux, transitions 150–200 ms, respect du mouvement réduit.
- Verre dépoli réservé aux couches flottantes (en-tête, bandeau, dialogues).
- Statuts : couleur + libellé + icône, jamais la couleur seule.
- Navigation : ASTRÉE MS · Tableau de bord · Registres (Responsable,
  Sous-traitant) · Violations · Obligations · Définitions · sélecteur
  d'organisation · FR/EN · profil.
- Symbole : étoile stylisée (Astrée devenue constellation de la Vierge), dans
  la palette CENTURION ; déclinaisons claire et sombre, favicon.
- Accessibilité : contraste AA vérifié, navigation clavier, libellés ARIA,
  tableaux larges défilants avec indication visible.

---

## 24. Modèle de données

Tables SQLite `STRICT`, identifiants texte (UUIDv7), horodatages ISO 8601 UTC.
Toute table métier porte `org_id`, `revision` (entier, concurrence optimiste),
`created_at`, `updated_at`.

| Entité | Champs principaux |
| --- | --- |
| `instance_settings` | mode d'exercice, langue par défaut |
| `organisations` | profil (§ 5), DPO, représentant, rôles, réglages de conservation |
| `users`, `memberships` | compte, rôle par organisation |
| `api_keys` | libellé, type, empreinte, préfixe, 4 derniers caractères, portées, organisations, mode et lieu d'approbation par portée, expiration, révocation, dernière utilisation, créateur |
| `parties` | type(s), identité, pays, contacts, contrat/accord, délai d'alerte |
| `controller_records`, `controller_record_versions` | fiche RT (§ 6), statut, version validée courante, date de revue, badge IA, relecture |
| `processor_records`, `processor_record_versions` | fiche ST (§ 7) |
| `dpia_screenings` | réponses, critères, conclusion, trace, version des listes, AIPD réalisée, risque résiduel |
| `breaches` | volets, dates, nature, circonstances, origine, traitements touchés, nombres, évaluation ENISA, décisions, statut |
| `breach_events` | chronologie |
| `cnil_notifications` | type, champs du dossier, statut, envoi, numéro CNIL, chaînage |
| `processor_alerts` | client, contenu, versions, envoi, accusé |
| `obligation_overrides` | obligation, justification, auteur |
| `proposals` | clé, portée, diff, révision de base, lieu d'approbation, état, expiration |
| `audit_events` | append-only : avant/après, acteur, canal, clé, client MCP |
| `events` | flux d'événements (curseur) |
| `erasures` | procès-verbaux d'effacement (sans contenu) |
| `content_versions` | version des contenus juridiques en service |

Les obligations ne sont pas stockées : elles sont calculées. Seuls les forçages
« Non applicable » le sont.

---

## 25. Sécurité

- Gardes HTTP de CENTURION : écritures navigateur avec `Origin` correct et
  en-tête `X-Astree-Request: 1`, hôte vérifié, CSRF, rôle minimal par route.
  On n'affaiblit jamais une garde pour faire passer un test.
- Écoute sur `127.0.0.1` par défaut ; HTTPS derrière un proxy en mode équipe.
- Clés : affichage unique, empreinte seule, expiration ≤ 1 an, révocation
  immédiate, pas d'escalade, limitation de débit.
- Cloisonnement strict par organisation, vérifié par des tests de sécurité.
- Sandbox Code Mode : pas d'accès réseau, fichiers ou horloge réelle ; quotas.
- Uploads (imports) : taille bornée, type vérifié, parsing tableur sûr.
- Sauvegardes automatiques et manuelles, restauration encadrée (comme
  CENTURION). **Pas de chiffrement applicatif** des sauvegardes : la
  documentation recommande le chiffrement du disque.
- `SECURITY.md` : modèle de menace (dont le risque d'élicitation accepté et la
  transmission de données aux fournisseurs d'IA), signalement privé.
- `gitleaks` avant chaque push ; données de test fictives.

---

## 26. Extensibilité (DORA, CRA, NIS2)

- **Cœur** : organisations, membres, clés, audit, événements, propositions,
  guidage, PDF, sauvegardes, MCP, conservation.
- **Module de réglementation** : schémas, routes `/api/v1/orgs/{orgId}/<module>/…`,
  portées, contenus juridiques versionnés, écrans, règles d'obligations.
- Le RGPD est le premier module (`gdpr`). DORA, CRA, NIS2 s'ajouteront sans
  modifier le cœur.
- La violation est un objet du cœur ; un module futur pourra y ajouter son
  volet (ex. notification NIS2 à l'ANSSI).

---

## 27. Tests et définition de « terminé »

Un changement est terminé quand `npm run check` (typecheck, lint, tests unit,
integration, security, mcp, content) **et** `npm run test:e2e` passent.

Couverture attendue :

- **Unitaires** : règles AIPD, règles d'obligations, barème ENISA, délais
  (72 h réelles à travers les changements d'heure, délais contractuels),
  conservation, horloge injectable (démo figée en 2028).
- **Intégration** : chaque route, `ETag`/`If-Match`, idempotence, problem+json,
  pagination, flux d'événements, imports et exports.
- **Sécurité** : gardes HTTP, cloisonnement par organisation, rôles, portées,
  expiration et révocation des clés, affichage unique, pas d'escalade, interdits
  des clés Assistant IA, purge et suppression d'organisation impossibles par
  API et MCP.
- **MCP** : catalogue identique à la liste du backend, chaque écriture en mode
  « avec approbation » passe par une proposition, élicitation et repli,
  interdits MCP, projection des sorties.
- **Parité** : chaque opération existe sur les trois surfaces, exceptions du
  § 16.2 comprises et seules tolérées.
- **Contenus** : citations, références, aides FR/EN complètes (§ 22.2).
- **PDF** : comparaison aux captures de référence.
- **E2E** : parcours complet (premier lancement, organisation, fiche RT,
  criblage AIPD, obligations, fiche ST, violation à deux volets, notification
  CNIL, paquet d'alerte, import du paquet, clés, approbation, purge, FR/EN,
  mode plusieurs organisations).

---

## 28. Documentation et démo

Sur le modèle de CENTURION :

| Document | Contenu |
| --- | --- |
| `README.md` | Acronyme développé FR/EN, captures, démarrage Docker, limites assumées |
| `docs/NOTICE.md` (+ `notice.html`) | Tour des écrans, usages du quotidien |
| `docs/API.md` | Règles, clés, portées, exemples, référence (OpenAPI) |
| `docs/MCP.md` | Tutoriel Claude / Codex / Vibe / modèle local, prompts, approbations, avertissement |
| `docs/AUTH.md` | HTTPS, LDAP, OIDC, rôles |
| `docs/MAINTENANCE.md` | Architecture, tests, Docker, CI, publication, mise à jour des contenus |
| `docs/CONTENT.md` | Format des contenus, sources, procédure de contre-vérification |
| `AGENTS.md` | Carte du dépôt, commandes, règles, recettes (dont « ajouter un module de réglementation ») |
| `DESIGN.md` | Charte (§ 23) |
| `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `LICENSE` (MIT) | |

Démo : données fictives datées de 2028, horloge figée, deux organisations
(mode plusieurs), une organisation à la fois responsable et sous-traitante, une
violation à deux volets, une fiche nécessitant une AIPD, une obligation DPO
déclenchée.

---

## 29. Lots de livraison

Chaque lot est livré sur les trois surfaces (interface, API, MCP), avec tests,
docs et ligne de `CHANGELOG.md`.

| Lot | Contenu | Critères d'acceptation |
| --- | --- | --- |
| 0 | Socle repris de CENTURION ; cœur (organisations, mode d'exercice, rôles, clés, audit, événements, propositions, élicitation, OpenAPI, guidage) ; charte ; FR/EN ; module Définitions | Premier lancement fonctionnel ; clé créée, copiée une fois, masquée, expirée à 1 an, révoquée ; parité testée ; glossaire FR/EN contre-vérifié |
| 1 | Mon organisation, parties, registre RT, PDF fiche et registre | Fiche créée via l'interface, l'API et le MCP ; validation bloquée sans champs art. 30 ; révision versionnée ; badge IA ; PDF conforme à la capture de référence |
| 2 | Indicateur AIPD, Mes obligations | Règles testées sur cas fictifs ; trace affichée ; alertes DPO (obligatoire, non déclaré) |
| 3 | Registre des violations, ENISA, décisions, notification CNIL | 72 h exactes ; dossier CNIL complet et copiable ; notifications chaînées |
| 4 | Registre ST, paquets d'alerte, import côté responsable | Un paquet par client sans fuite inter-clients ; import → violation avec 72 h depuis réception |
| 5 | Exports et imports au format CNIL, import/export d'organisation, conservation et purge, tableau de bord complet, mode copier-coller | Purge uniquement dans l'interface ; PV d'effacement ; import CNIL avec rapport d'erreurs |

---

## 30. Déploiement, publication et autonomie de l'agent

### 30.1 Dépôt

- `github.com/msafla/astree_ms_consulting`, licence MIT.
- Créé **privé** ; rendu public seulement au point d'arrêt A (§ 30.4).
- Travail sur des branches, commits Conventional Commits, fusion dans `main`
  uniquement après CI verte.
- **Git : passer par `git.exe`** (Git pour Windows,
  `/mnt/c/Program Files/Git/cmd/git.exe`), qui porte l'authentification GitHub
  via Git Credential Manager. Le `git` de WSL et `gh` ne sont pas authentifiés
  dans cet environnement : ne pas les utiliser pour `clone`, `fetch`, `pull`
  ou `push`.
- Suivi de la CI sans `gh` : API REST GitHub
  (`https://api.github.com/repos/msafla/astree_ms_consulting/actions/runs?head_sha=<sha>`),
  appelée avec un jeton : le dépôt est **privé**. La personne fournit, avant
  le premier push, un jeton GitHub *fine-grained* limité au dépôt `astree_ms_consulting`
  (permissions en lecture : *Actions*, *Contents*, *Metadata*) dans la
  variable d'environnement `GH_TOKEN`, ou connecte `gh` (`gh auth login`).
  L'agent n'extrait jamais d'identifiant de Git Credential Manager.
- Versions SemVer. Aucune release avant la fin du lot 5 ; première release
  publique : `1.0.0`.

### 30.2 Distribution

Comme CENTURION : une image Docker que chacun lance chez soi. **Aucune
instance hébergée**, aucune démo en ligne.

- Image `ghcr.io/msafla/astree_ms_consulting`, multi-architecture (`linux/amd64`,
  `linux/arm64`), distroless, utilisateur non root, healthcheck.
- Port **`4318`**, publié sur `127.0.0.1` uniquement par défaut (CENTURION
  utilise `4317` : les deux outils cohabitent sur un même poste).
- Données dans un volume (`/data`) : base, sauvegardes, verrou d'instance.
- Variables d'environnement préfixées **`ASTREE_`**, calquées sur celles de
  CENTURION (hôte, port, origine publique, répertoire de données, mode
  d'authentification, LDAP, OIDC, démo). Liste définitive dans `docs/AUTH.md`
  et `docs/MAINTENANCE.md`.
- `compose.yaml` de release : image épinglée par empreinte
  (`ghcr.io/msafla/astree_ms_consulting:x.y.z@sha256:…`), options durcies (lecture seule,
  `no-new-privileges`, capacités retirées). `compose.build.yaml` pour
  construire depuis les sources.
- Démarrage documenté en trois commandes, comme le README de CENTURION.

### 30.3 CI et release

Reprendre `.github/workflows/check.yml` et `release.yml` de CENTURION, le kit
`/mnt/c/Workspace/release-hardening-kit` et le skill
`shipping-hardened-open-source`.

- **À chaque push** : `npm ci`, `npm run check`, `npm run build`,
  `npm run test:e2e`, construction de l'image, scan Trivy, `gitleaks`,
  audit des dépendances.
- **À chaque tag `vX.Y.Z`** : image multi-arch poussée sur ghcr, signature
  cosign sans clé (OIDC GitHub), SBOM, provenance SLSA, `compose.yaml` épinglé
  joint à la release, notes de version avec la commande de vérification cosign.
- Fraîcheur du dépôt vérifiée : un clone neuf s'installe, se teste et se
  construit (`repo-preflight` du kit).

### 30.4 Points d'arrêt (validation de la personne obligatoire)

L'agent code, teste, pousse sur le dépôt privé et suit la CI **sans
s'arrêter**, lot après lot. Il s'arrête **uniquement** ici :

| Point | Moment | Ce que l'agent présente |
| --- | --- | --- |
| **A. Mise en public** | Avant de rendre le dépôt public | Bilan des lots, CI verte, `gitleaks` propre, vérification du nom (GitHub, npm, marques), logo, captures, liste des contenus à contre-vérifier (§ 22.2) avec l'état de chaque contrôle |
| **B. Chaque release** | Avant de créer un tag `vX.Y.Z` | CHANGELOG, notes de version, résultat CI et Trivy, version des contenus juridiques |

Rien n'est rendu public, tagué ou publié sur ghcr sans validation explicite
de la personne à ces points.

### 30.5 Ambiguïtés pendant le développement

- **Mineure** (nommage, mise en page, détail d'API non spécifié) : l'agent
  choisit l'option la plus prudente et la plus cohérente avec cette
  spécification, la consigne dans `docs/DECISIONS.md`, et continue.
- **Majeure** : l'agent s'arrête et demande. Est majeure toute question qui
  change le sens juridique d'un contenu, affaiblit une règle de sécurité ou
  une règle du § 2, ou contredit cette spécification.

### 30.6 Risques de blocage connus et parades

| Risque | Parade |
| --- | --- |
| Formulaire de notification CNIL accessible seulement avec un compte | Construire la correspondance depuis la documentation publique de la CNIL ; marquer chaque champ non confirmé `unverified` dans `content/` ; liste présentée au point A |
| Volume des contenus juridiques FR/EN | Produire, sourcer et tester automatiquement (§ 22.2) ; la contre-vérification humaine se fait au point A, sans bloquer le développement |
| Source en ligne indisponible ou limitée (HTTP 429) | Réessayer plus tard ; conserver chaque source téléchargée dans la copie hors ligne du dépôt |
| Logo | Dessiner le symbole étoile en SVG selon le § 23 ; validation au point A |
| Nom déjà pris | Vérification au point A ; renommage avant toute publication si besoin |

---

## 31. Hors périmètre (première version)

- Réaliser une AIPD.
- Envoyer une notification (CNIL, personnes, clients) : ASTRÉE MS prépare.
- Gestion des demandes d'exercice des droits (ticketing).
- Bandeau cookies, politique de confidentialité.
- Conseil juridique.
- DORA, CRA, NIS2 (modules futurs).
- Webhooks et tout appel réseau sortant.
- Chiffrement applicatif des sauvegardes.

---

## 32. Journal des décisions (19/12/2026)

| Décision | Choix |
| --- | --- |
| Nom | ASTRÉE MS CONSULTING ; forme courte ASTRÉE MS ; identifiant `astree_ms_consulting` |
| Registres | Responsable, sous-traitant, violations |
| AIPD | Indiquer quand elle est nécessaire, ne pas la réaliser |
| Didactique | Quatre couches, technique jamais masquée, section Définitions |
| Obligations | Diagnostic dont DPO (désignation et déclaration CNIL) |
| Notification CNIL | Préparée (champs, copie, PDF), pas envoyée |
| Alerte au responsable | Paquet par client, PDF + JSON importable |
| Organisations | Choix au premier lancement : une ou plusieurs |
| Rôles | Par organisation, en mode équipe |
| Chiffrement des sauvegardes | Non |
| Langues | FR et EN, sans mention « traduction non officielle » |
| Relecture juridique | Contre-vérification interne (agent + personne) |
| Référentiels de durées CNIL | Inclus |
| Principe | API-first, IA-first avec l'IA de la personne |
| Écritures IA | Direct ou avec approbation, par portée |
| Approbation | Dans l'assistant (élicitation) ou dans ASTRÉE MS ; risque d'acceptation automatique accepté |
| Interdits MCP | Permissions MCP, comptes et clés, restauration (+ purge, suppression d'organisation) |
| Clés d'API | Granulaires, révocables, affichées une fois, expiration 1 an par défaut et au maximum |
| Webhooks | Non ; flux d'événements en lecture |
| Évaluation du risque d'une violation | Barème ENISA 2013 conservé, contre-vérifié sur le PDF officiel ; aide à la décision, jamais décisif |
| Conservation | 5 ans par défaut, effacement proposé, jamais automatique, interface uniquement |
| Charte et PDF | Ceux de CENTURION |
| Périmètre réglementaire | RGPD d'abord ; DORA, CRA, NIS2 ensuite |
| Licence | MIT, open source |
| Dépôt | `github.com/msafla/astree_ms_consulting`, privé puis public au point A |
| Distribution | Image `ghcr.io/msafla/astree_ms_consulting`, port `4318`, variables `ASTREE_`, compose épinglé ; aucune instance hébergée |
| Autonomie de l'agent | De bout en bout sans arrêt, sauf avant la mise en public et avant chaque release |
