import { z } from 'zod';
import { OPERATIONS, PARITY_EXCEPTIONS, type OperationDefinition } from './catalog';

function jsonSchema(schema: z.ZodType | undefined): Record<string, unknown> {
  if (!schema) return { type: 'object', additionalProperties: false };
  try {
    return z.toJSONSchema(schema) as Record<string, unknown>;
  } catch {
    return { type: 'object', additionalProperties: false };
  }
}

function parameters(path: string) {
  return [...path.matchAll(/\{([^}]+)\}/g)].map((match) => ({
    name: match[1],
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }));
}

function operationDocument(operation: OperationDefinition) {
  const method = operation.method;
  return {
    operationId: operation.id,
    summary: operation.summary,
    'x-astree-scope': operation.scope,
    'x-astree-surfaces': { ui: operation.ui, api: operation.api, mcp: operation.mcp },
    parameters: parameters(operation.path),
    ...(['post', 'put', 'patch'].includes(method)
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: jsonSchema(operation.input) } },
          },
        }
      : {}),
    responses: {
      '200': { description: 'Successful response' },
      '201': { description: 'Created response' },
      default: {
        description: 'RFC 9457 problem response',
        content: {
          'application/problem+json': {
            schema: {
              type: 'object',
              required: ['type', 'title', 'status', 'detail', 'code'],
              properties: {
                type: { type: 'string' },
                title: { type: 'string' },
                status: { type: 'integer' },
                detail: { type: 'string' },
                code: { type: 'string' },
                fields: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } },
              },
            },
          },
        },
      },
    },
  };
}

export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  const schemas: Record<string, unknown> = {};
  for (const operation of OPERATIONS.filter((item) => item.api)) {
    const pathItem = paths[operation.path] ?? {};
    pathItem[operation.method] = operationDocument(operation);
    paths[operation.path] = pathItem;
    if (operation.input) schemas[operation.id.replace(/\./g, '_')] = jsonSchema(operation.input);
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'ASTRÉE MS CONSULTING API',
      version: '0.1.0',
      description: 'API-first GDPR records, obligations, breaches and preparation workflows. No notification is sent by ASTRÉE MS.',
    },
    servers: [{ url: 'http://127.0.0.1:4318' }],
    paths,
    components: {
      schemas,
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'ASTRÉE MS CONSULTING API key' } },
    },
    security: [{ bearerAuth: [] }],
    'x-astree-content-version': '2026.12.19-brand.1',
    'x-astree-parity-exceptions': PARITY_EXCEPTIONS,
  };
}
