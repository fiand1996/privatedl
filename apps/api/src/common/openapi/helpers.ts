import { z } from "zod";

export type HttpMethod = "get" | "post" | "patch" | "put" | "delete";

export interface OpenApiParam {
  name: string;
  in: "path" | "query" | "header";
  required?: boolean;
  description?: string;
  schema: Record<string, unknown>;
}

export interface RouteDoc {
  method: HttpMethod;
  path: string;
  tag: string;
  summary: string;
  description?: string;
  auth?: boolean;
  role?: "admin";
  params?: OpenApiParam[];
  querySchema?: z.ZodType;
  bodySchema?: z.ZodType;
  binaryBodyDescription?: string;
  responseSchema?: z.ZodType;
  responseContentType?: string;
  responseDescription?: string;
  status?: number;
}

export const AUTH_SECURITY = [
  { BearerAuth: [] },
  { ApiKeyHeader: [] },
  { ApiKeyQuery: [] },
  { TokenQuery: [] },
];

/**
 * Converts a Zod v4 schema into an OpenAPI-compatible JSON Schema object.
 */
export function zodToOpenApiSchema(
  schema: z.ZodType,
  io: "input" | "output" = "input"
): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema, {
    unrepresentable: "any",
    io,
  }) as Record<string, unknown>;
  delete jsonSchema.$schema;
  return jsonSchema;
}

/**
 * Expands a Zod object query DTO into OpenAPI query parameter objects.
 */
export function queryParamsFromZod(schema: z.ZodType): OpenApiParam[] {
  const converted = zodToOpenApiSchema(schema);
  const properties = (converted.properties ?? {}) as Record<string, Record<string, unknown>>;
  const requiredSet = new Set(
    Array.isArray(converted.required) ? (converted.required as string[]) : []
  );

  return Object.entries(properties).map(([name, propSchema]) => ({
    name,
    in: "query" as const,
    required: requiredSet.has(name),
    schema: propSchema,
  }));
}

export function pathParam(name: string, description?: string): OpenApiParam {
  return {
    name,
    in: "path",
    required: true,
    description,
    schema: { type: "string" },
  };
}

export function queryParam(
  name: string,
  schema: Record<string, unknown>,
  description?: string,
  required = false
): OpenApiParam {
  return {
    name,
    in: "query",
    required,
    description,
    schema,
  };
}

export function headerParam(
  name: string,
  description?: string,
  required = false
): OpenApiParam {
  return {
    name,
    in: "header",
    required,
    description,
    schema: { type: "string" },
  };
}
