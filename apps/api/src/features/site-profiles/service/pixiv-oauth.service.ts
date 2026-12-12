import crypto from "node:crypto";
import type {
  PixivOAuthExchangeResult,
  PixivOAuthStartResult,
} from "@repo/contracts";
import { BadRequestError } from "../../../common/errors/index.js";

const PIXIV_CLIENT_ID = "MOBrBDS8blbauoSck0ZfDbtuzpyT";
const PIXIV_CLIENT_SECRET = "lsACyCD94FhDUtGTXi3QzcFE2uU1hqtDaKeqrdwj";
const PIXIV_LOGIN_URL = "https://app-api.pixiv.net/web/v1/login";
const PIXIV_TOKEN_URL = "https://oauth.secure.pixiv.net/auth/token";
const PIXIV_REDIRECT_URI =
  "https://app-api.pixiv.net/web/v1/users/auth/pixiv/callback";
const PIXIV_USER_AGENT = "PixivAndroidApp/5.0.234 (Android 11; Pixel 5)";
const PKCE_TTL_MS = 10 * 60 * 1000;

interface PendingPkceSession {
  userId: string;
  codeVerifier: string;
  expiresAt: number;
}

const pendingSessions = new Map<string, PendingPkceSession>();

function pruneExpired(): void {
  const now = Date.now();
  for (const [id, session] of pendingSessions.entries()) {
    if (session.expiresAt <= now) {
      pendingSessions.delete(id);
    }
  }
}

export function extractPixivCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";

  if (trimmed.includes("://") || trimmed.includes("code=")) {
    const match = trimmed.match(/[?&]code=([^&\s#]+)/i);
    if (match?.[1]) {
      return decodeURIComponent(match[1]);
    }
  }

  return trimmed;
}

export class PixivOAuthService {
  static start(userId: string): PixivOAuthStartResult {
    pruneExpired();

    const codeVerifier = crypto.randomBytes(32).toString("base64url");
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");
    const stateId = crypto.randomUUID();

    pendingSessions.set(stateId, {
      userId,
      codeVerifier,
      expiresAt: Date.now() + PKCE_TTL_MS,
    });

    const authUrl = new URL(PIXIV_LOGIN_URL);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("client", "pixiv-android");

    return {
      stateId,
      authUrl: authUrl.toString(),
      expiresInSeconds: Math.floor(PKCE_TTL_MS / 1000),
    };
  }

  static async exchange(
    userId: string,
    stateId: string,
    rawCode: string,
  ): Promise<PixivOAuthExchangeResult> {
    pruneExpired();
    const session = pendingSessions.get(stateId);
    if (!session || session.userId !== userId) {
      throw new BadRequestError(
        "Pixiv OAuth session expired or invalid. Generate a new login link and try again.",
      );
    }

    const code = extractPixivCode(rawCode);
    if (!code) {
      throw new BadRequestError("Authorization code could not be parsed");
    }

    const form = new URLSearchParams({
      client_id: PIXIV_CLIENT_ID,
      client_secret: PIXIV_CLIENT_SECRET,
      code,
      code_verifier: session.codeVerifier,
      grant_type: "authorization_code",
      include_policy: "true",
      redirect_uri: PIXIV_REDIRECT_URI,
    });

    const response = await fetch(PIXIV_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": PIXIV_USER_AGENT,
      },
      body: form.toString(),
    });

    const json = (await response.json().catch(() => null)) as {
      refresh_token?: string;
      user?: { name?: string; account?: string };
      errors?: { system?: { message?: string } };
      error?: string;
    } | null;

    if (!response.ok || !json?.refresh_token) {
      const detail =
        json?.errors?.system?.message ||
        json?.error ||
        `HTTP ${response.status}`;
      throw new BadRequestError(`Pixiv OAuth token exchange failed: ${detail}`);
    }

    pendingSessions.delete(stateId);

    return {
      refreshToken: json.refresh_token,
      accountName: json.user?.name || json.user?.account || null,
    };
  }
}
