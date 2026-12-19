import { z } from 'zod';
import type { McpCatalogItem } from './backend-client';

export type ToolDef = {
  operationId: string;
  name: string;
  description: string;
  scope: string;
  readOnly: boolean;
  inputSchema: z.ZodType;
};

export function toolName(operationId: string): string {
  return operationId.replace(/\./g, '_');
}

export function toolCatalog(items: McpCatalogItem[]): ToolDef[] {
  return items.map((item) => ({
    operationId: item.id,
    name: toolName(item.id),
    description: `${item.summary} [${item.method} ${item.path}; scope ${item.scope}]`,
    scope: item.scope,
    readOnly: item.method === 'get' || item.id === 'ai.prepare',
    // The backend applies the operation-specific strict schema after dispatch.
    inputSchema: z.unknown(),
  }));
}

export function declarationFor(def: ToolDef): string {
  return `/** ${def.description} */\ndeclare function ${def.name}(input?: unknown): Promise<unknown>;`;
}

export function declarations(defs: ToolDef[]): string {
  return `declare const astree: {\n${defs.map((def) => `  /** ${def.description} */\n  ${def.name}(input?: unknown): Promise<unknown>;`).join('\n')}\n};`;
}
