import { z } from "zod";
import { ProxyRotationStrategy } from "@repo/contracts";

const ALLOWED_PROXY_PROTOCOLS = new Set([
  "http:",
  "https:",
  "socks4:",
  "socks4a:",
  "socks5:",
  "socks5h:",
]);

export const ProxyUrlSchema = z
  .string()
  .trim()
  .min(1, "Proxy URL is required")
  .max(512, "Proxy URL is too long")
  .refine((raw) => {
    try {
      const parsed = new URL(raw);
      return ALLOWED_PROXY_PROTOCOLS.has(parsed.protocol) && Boolean(parsed.hostname);
    } catch {
      return false;
    }
  }, "Proxy URL must use http://, https://, socks4://, socks4a://, socks5://, or socks5h:// with a valid host");

export const CreateProxySchema = z.object({
  name: z.string().trim().max(80).optional(),
  url: ProxyUrlSchema,
  enabled: z.boolean().optional().default(true),
});
export type CreateProxyDto = z.infer<typeof CreateProxySchema>;

export const BulkCreateProxiesSchema = z.object({
  urls: z.array(ProxyUrlSchema).min(1, "At least one proxy URL is required").max(200),
  enabled: z.boolean().optional().default(true),
});
export type BulkCreateProxiesDto = z.infer<typeof BulkCreateProxiesSchema>;

export const UpdateProxySchema = z.object({
  name: z.string().trim().max(80).nullable().optional(),
  url: ProxyUrlSchema.optional(),
  enabled: z.boolean().optional(),
});
export type UpdateProxyDto = z.infer<typeof UpdateProxySchema>;

export const UpdateProxyConfigSchema = z.object({
  enabled: z.boolean().optional(),
  rotationStrategy: z.nativeEnum(ProxyRotationStrategy).optional(),
  cooldownMinutes: z.number().int().min(1).max(1440).optional(),
});
export type UpdateProxyConfigDto = z.infer<typeof UpdateProxyConfigSchema>;
