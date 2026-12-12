import { z } from "zod";
import { UserRole, UserStatus } from "@repo/contracts";
import { AppearanceSettingsSchema } from "../../features/auth/dto/auth.dto.js";

export const PaginationMetaSchema = z.object({
  page: z.number(),
  limit: z.number(),
  total: z.number(),
  totalPages: z.number(),
  hasNext: z.boolean(),
  hasPrev: z.boolean(),
});

export const ServiceHealthStatusSchema = z.object({
  status: z.enum(["up", "down", "degraded"]),
  message: z.string().optional(),
  responseTimeMs: z.number().optional(),
});

export const BinaryToolStatusSchema = z.object({
  available: z.boolean(),
  version: z.string().nullable().optional(),
  path: z.string().optional(),
});

export const HealthCheckResultSchema = z.object({
  status: z.enum(["ok", "degraded", "error"]),
  version: z.string(),
  apiVersion: z.number().optional(),
  minMobileVersion: z.string().optional(),
  uptime: z.object({
    seconds: z.number(),
    formatted: z.string(),
  }),
  timestamp: z.string(),
  memory: z.object({
    rss: z.string(),
    heapTotal: z.string(),
    heapUsed: z.string(),
  }),
  services: z.object({
    database: ServiceHealthStatusSchema,
    redis: ServiceHealthStatusSchema,
  }),
  tools: z
    .object({
      ytdlp: BinaryToolStatusSchema,
      gallerydl: BinaryToolStatusSchema,
      ffmpeg: BinaryToolStatusSchema,
    })
    .optional(),
});

export const AuthSetupStatusSchema = z.object({
  needsSetup: z.boolean(),
  registrationOpen: z.boolean(),
});

export const AuthUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().nullable().optional(),
  role: z.nativeEnum(UserRole),
  status: z.nativeEnum(UserStatus),
  twoFactorEnabled: z.boolean().optional(),
  appearance: AppearanceSettingsSchema.nullable().optional(),
  lastLoginAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AuthTokenResultSchema = z.object({
  token: z.string(),
  refreshToken: z.string().optional(),
  user: AuthUserSchema,
});

export const LoginResultSchema = z.union([
  AuthTokenResultSchema.extend({ requiresTwoFactor: z.literal(false) }),
  z.object({
    requiresTwoFactor: z.literal(true),
    challengeToken: z.string(),
  }),
]);

export const ApiKeySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  keyPrefix: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
});

export const CreateApiKeyResultSchema = z.object({
  apiKey: ApiKeySummarySchema,
  rawKey: z.string(),
});

export const UserManagementRecordSchema = AuthUserSchema.extend({
  stats: z
    .object({
      apiKeysCount: z.number(),
    })
    .optional(),
});

export const PaginatedUsersResponseSchema = z.object({
  users: z.array(UserManagementRecordSchema),
  pagination: PaginationMetaSchema,
});
