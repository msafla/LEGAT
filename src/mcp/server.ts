import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import { BackendClient } from './backend-client';
import { registerCodeMode } from './code-mode/register';
import { AdapterLimiter } from './rate-limit';

const client = new BackendClient();
const limiter = new AdapterLimiter();

const PROMPTS = [
  ['create-controller-record', 'Créer une fiche responsable (art. 30.1)', 'Guide la création d’un brouillon RT avec les 11 étapes, les champs obligatoires et le guidage. Ne valide jamais à la place de la personne.'],
  ['create-processor-record', 'Créer une fiche sous-traitant (art. 30.2)', 'Guide la création d’un brouillon ST par client et catégorie de traitement, avec contrat et clauses art. 28.3.'],
  ['declare-breach', 'Déclarer une violation', 'Guide la prise de connaissance, la qualification, le calcul ENISA, les décisions et la chronologie. Ne saisis aucune identité de victime.'],
  ['prepare-cnil-notification', 'Préparer la notification CNIL', 'Prépare un dossier toujours en français, avec les champs art. 33.3 et les éléments manquants. ASTRÉE MS n’envoie rien.'],
  ['alert-controller', 'Alerter un responsable', 'Prépare un paquet par client avec uniquement les données de ce client, en PDF et JSON astree.processor-alert/v1.'],
  ['diagnose-obligations', 'Diagnostiquer mes obligations', 'Explique les obligations calculées, leurs sources, leurs alertes et les critères WP248 confirmés.'],
  ['screen-dpia', 'Cribler un traitement pour l’AIPD', 'Applique dans l’ordre liste CNIL obligatoire, art. 35.3, liste d’exemption puis critères WP248. Ne réalise pas l’AIPD.'],
  ['explain-term', 'Expliquer un terme', 'Donne la définition légale, l’article, la source, l’explication simple, un exemple et un contre-exemple.'],
  ['review-records', 'Réviser mes fiches', 'Liste les fiches à réviser, les validations IA non relues et les propositions en attente, sans approuver automatiquement.'],
] as const;

serveStdio(async () => {
  const server = new McpServer({ name: 'astree', version: '0.1.0' });
  let items: Awaited<ReturnType<BackendClient['catalog']>> = [];
  try {
    items = await client.catalog();
  } catch {
    // Initialization and prompts remain available when the local backend is
    // stopped. Do not leak provider paths, keys or stack traces to the client.
    const unavailable = {
      content: [{ type: 'text' as const, text: JSON.stringify({ status: 'error', error: { code: 'backend_unavailable' } }) }],
      isError: true,
    };
    server.registerTool('search_api', {
      description: 'Search the ASTRÉE MS API (backend unavailable).',
      inputSchema: z.object({ query: z.string().max(200).optional() }).strict(),
    }, async () => unavailable);
    server.registerTool('execute', {
      description: 'Execute ASTRÉE MS operations (backend unavailable).',
      inputSchema: z.object({ code: z.string().min(1).max(20_000) }).strict(),
    }, async () => unavailable);
  }
  if (items.length > 0) registerCodeMode(server, client, limiter, items);
  for (const [name, title, instruction] of PROMPTS) {
    server.registerPrompt(
      name,
      {
        title,
        description: instruction,
        argsSchema: z.object({ orgId: z.string().optional(), language: z.enum(['fr', 'en']).default('fr') }).strict(),
      },
      ({ orgId, language }) => ({
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: `${instruction}\nOrganisation: ${orgId ?? 'à demander'}. Langue: ${language}. Utilise search_api puis execute avec les scopes de la clé. Présente le guidage et les sources; ne valide ni n’envoie rien sans action humaine explicite.`,
            },
          },
        ],
      }),
    );
  }
  return server;
});
