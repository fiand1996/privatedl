import crypto from "node:crypto";
import type { SiteAuthPayload } from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";

const ENCRYPTION_VERSION = "v1";
// Keep exact key salt so existing encrypted secrets migrated from user_credentials remain decryptable
const KEY_SALT = "privatedl-site-credentials-aes256gcm-v1";

let cachedKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  if (!cachedKey) {
    const secret =
      process.env.SITE_PROFILES_ENCRYPTION_KEY?.trim() ||
      process.env.CREDENTIALS_ENCRYPTION_KEY?.trim() ||
      CONFIG.JWT_SECRET;
    cachedKey = crypto.scryptSync(secret, KEY_SALT, 32);
  }
  return cachedKey;
}

export function encryptSiteAuthPayload(payload: SiteAuthPayload): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    ENCRYPTION_VERSION,
    iv.toString("base64"),
    authTag.toString("base64"),
    encrypted.toString("base64"),
  ].join(":");
}

export function decryptSiteAuthPayload(encoded: string): SiteAuthPayload {
  const parts = encoded.split(":");
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_VERSION) {
    throw new Error("Unsupported encrypted auth payload format");
  }

  const key = getEncryptionKey();
  const iv = Buffer.from(parts[1]!, "base64");
  const authTag = Buffer.from(parts[2]!, "base64");
  const ciphertext = Buffer.from(parts[3]!, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");

  return JSON.parse(decrypted) as SiteAuthPayload;
}
