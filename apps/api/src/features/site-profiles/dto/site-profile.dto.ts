import { z } from "zod";
import {
  BrowserProfile,
  DownloadEngine,
  SiteAuthMethod,
  SiteProxyPolicy,
  VideoQualityPreset,
} from "@repo/contracts";

const DOMAIN_REGEX =
  /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function normalizeDomainEntry(raw: string): string | null {
  let value = raw.trim().toLowerCase();
  if (!value) return null;

  if (value.includes("://")) {
    try {
      value = new URL(value).hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  value = value
    .replace(/^\*\./, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
    .trim();
  if (!DOMAIN_REGEX.test(value)) return null;
  return value;
}

const DomainSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .transform((raw, ctx) => {
    const normalized = normalizeDomainEntry(raw);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid domain: "${raw}"`,
      });
      return z.NEVER;
    }
    return normalized;
  });

const HeadersRecordSchema = z
  .record(
    z
      .string()
      .trim()
      .min(1)
      .max(128)
      .refine((k) => !/[\r\n:]/.test(k), "Invalid header name"),
    z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .refine((v) => !/[\r\n]/.test(v), "Invalid header value"),
  )
  .refine(
    (obj) => Object.keys(obj).length <= 30,
    "Too many custom headers (max 30)",
  );

export const SiteAuthPayloadSchema = z.object({
  cookies: z.string().max(512 * 1024).optional(),
  username: z.string().trim().max(255).optional(),
  password: z.string().max(1024).optional(),
  headers: HeadersRecordSchema.optional(),
  refreshToken: z.string().trim().max(4096).optional(),
  accessToken: z.string().trim().max(4096).optional(),
  accessTokenSecret: z.string().trim().max(4096).optional(),
  clientId: z.string().trim().max(512).optional(),
  clientSecret: z.string().trim().max(1024).optional(),
});

export type SiteAuthPayloadDto = z.infer<typeof SiteAuthPayloadSchema>;

export const SiteProfileOptionsInputSchema = z.object({
  proxyPolicy: z.nativeEnum(SiteProxyPolicy).optional(),
  defaultSubPath: z
    .string()
    .trim()
    .max(512)
    .refine(
      (val) => !val.split(/[\\/]+/).some((seg) => seg === "." || seg === ".."),
      "Default subfolder cannot contain path traversal segments",
    )
    .optional(),
  requestDelaySeconds: z
    .union([
      z.null(),
      z.coerce
        .number()
        .int()
        .min(0, "Request delay must be >= 0")
        .max(60, "Request delay cannot exceed 60 seconds"),
    ])
    .optional(),
  videoQuality: z.nativeEnum(VideoQualityPreset).optional(),
  browserProfile: z.nativeEnum(BrowserProfile).optional(),
});

export type SiteProfileOptionsInputDto = z.infer<
  typeof SiteProfileOptionsInputSchema
>;

function validateAuthPayloadForMethod(
  method: SiteAuthMethod,
  payload: SiteAuthPayloadDto | undefined,
  ctx: z.RefinementCtx,
): void {
  if (method === SiteAuthMethod.NONE) return;
  const p = payload ?? {};

  switch (method) {
    case SiteAuthMethod.COOKIES:
      if (!p.cookies || !p.cookies.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["authPayload", "cookies"],
          message: "Cookies (Netscape cookies.txt content) is required",
        });
      }
      break;
    case SiteAuthMethod.USER_PASS:
      if (!p.username?.trim() || !p.password) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["authPayload", "username"],
          message: "Both username and password are required",
        });
      }
      break;
    case SiteAuthMethod.HEADERS:
      if (!p.headers || Object.keys(p.headers).length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["authPayload", "headers"],
          message: "At least one custom header is required",
        });
      }
      break;
    case SiteAuthMethod.OAUTH:
      if (!p.refreshToken?.trim() && !p.accessToken?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["authPayload", "refreshToken"],
          message: "Either refreshToken or accessToken is required for OAuth",
        });
      }
      break;
  }
}

export const CreateSiteProfileSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(80),
    domains: z
      .array(DomainSchema)
      .min(1, "At least one domain is required")
      .max(20),
    defaultEngine: z
      .nativeEnum(DownloadEngine)
      .optional()
      .default(DownloadEngine.AUTO),
    authMethod: z
      .nativeEnum(SiteAuthMethod)
      .optional()
      .default(SiteAuthMethod.NONE),
    extractor: z
      .string()
      .trim()
      .max(64)
      .regex(/^[a-z0-9_-]+$/i, "Extractor name must be alphanumeric")
      .nullable()
      .optional(),
    options: SiteProfileOptionsInputSchema.optional().default({}),
    enabled: z.boolean().optional().default(true),
    authPayload: SiteAuthPayloadSchema.optional(),
  })
  .superRefine((val, ctx) => {
    validateAuthPayloadForMethod(val.authMethod, val.authPayload, ctx);
  });

export type CreateSiteProfileDto = z.infer<typeof CreateSiteProfileSchema>;

export const UpdateSiteProfileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  domains: z.array(DomainSchema).min(1).max(20).optional(),
  defaultEngine: z.nativeEnum(DownloadEngine).optional(),
  authMethod: z.nativeEnum(SiteAuthMethod).optional(),
  extractor: z
    .string()
    .trim()
    .max(64)
    .regex(/^[a-z0-9_-]+$/i, "Extractor name must be alphanumeric")
    .nullable()
    .optional(),
  options: SiteProfileOptionsInputSchema.optional(),
  enabled: z.boolean().optional(),
  authPayload: SiteAuthPayloadSchema.optional(),
});

export type UpdateSiteProfileDto = z.infer<typeof UpdateSiteProfileSchema>;

export const PixivOAuthExchangeSchema = z.object({
  stateId: z.string().trim().min(1, "stateId is required").max(128),
  code: z
    .string()
    .trim()
    .min(1, "Authorization code or callback URL is required")
    .max(2048),
});

export type PixivOAuthExchangeDto = z.infer<typeof PixivOAuthExchangeSchema>;
