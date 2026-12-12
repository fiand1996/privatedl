import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "privatedl-api-test-"));
const dbPath = path.join(tempRoot, "test.db");
const downloadsDir = path.join(tempRoot, "downloads");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.DOWNLOADS_DIR = downloadsDir;
process.env.JWT_SECRET = "test_secret_key_for_privatedl_e2e_12345";

const { runMigrations, sqlite } = await import("../src/common/db/index.js");
const { default: app } = await import("../src/app.js");

runMigrations();

const server = http.createServer(app);
await new Promise<void>((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve());
});
const address = server.address();
assert.ok(address && typeof address === "object");
const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  sqlite.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

async function apiJson(
  urlPath: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json()) as { success: boolean; data?: unknown; error?: unknown };
  return { status: res.status, json };
}

test("Auth + File Manager CRUD, move/copy, ZIP, and path traversal protection", async () => {
  // 1. Register initial admin user
  const reg = await apiJson("/auth/register", {
    method: "POST",
    body: {
      username: "admin",
      password: "Password123!",
      email: "admin@privatedl.local",
    },
  });
  assert.equal(reg.status, 201);
  const regData = reg.json.data as { token: string; user: { id: string } };
  const token = regData.token;
  const userId = regData.user.id;
  assert.ok(token);

  // 2. Browse empty root (auto-creates <DOWNLOADS_DIR>/<userId>/)
  const emptyRoot = await apiJson("/files/browse", { token });
  assert.equal(emptyRoot.status, 200);
  const emptyData = emptyRoot.json.data as {
    currentPath: string;
    directories: unknown[];
    files: unknown[];
  };
  assert.equal(emptyData.currentPath, "");
  assert.equal(emptyData.directories.length, 0);
  assert.equal(emptyData.files.length, 0);

  // 3. Create folders
  const mkdir1 = await apiJson("/files/mkdir", {
    method: "POST",
    token,
    body: { parentPath: "", name: "YouTube" },
  });
  assert.equal(mkdir1.status, 201);

  const mkdir2 = await apiJson("/files/mkdir", {
    method: "POST",
    token,
    body: { parentPath: "", name: "Archive" },
  });
  assert.equal(mkdir2.status, 201);

  // Seed a sample file directly inside user's YouTube folder (simulating yt-dlp output)
  const sampleFileAbs = path.join(downloadsDir, userId, "YouTube", "clip.mp4");
  fs.writeFileSync(sampleFileAbs, Buffer.from("0123456789abcdef"));

  // 4. Browse YouTube folder
  const ytBrowse = await apiJson("/files/browse?path=YouTube", { token });
  assert.equal(ytBrowse.status, 200);
  const ytData = ytBrowse.json.data as {
    files: Array<{ name: string; path: string; sizeBytes: number; category: string }>;
  };
  assert.equal(ytData.files.length, 1);
  assert.equal(ytData.files[0].name, "clip.mp4");
  assert.equal(ytData.files[0].sizeBytes, 16);
  assert.equal(ytData.files[0].category, "video");

  // 5. Range download
  const rangeRes = await fetch(
    `${baseUrl}/files/download?path=${encodeURIComponent("YouTube/clip.mp4")}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Range: "bytes=0-3",
      },
    },
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(await rangeRes.text(), "0123");

  // 5b. Download file with Unicode / non-ASCII filename (e.g. from yt-dlp / gallery-dl)
  const unicodeName = "【MV】テスト 🎬｜clip.mp4";
  fs.writeFileSync(path.join(downloadsDir, userId, "YouTube", unicodeName), "unicode-ok");
  const unicodeRes = await fetch(
    `${baseUrl}/files/download?path=${encodeURIComponent(`YouTube/${unicodeName}`)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  assert.equal(unicodeRes.status, 200);
  assert.equal(await unicodeRes.text(), "unicode-ok");
  const cdHeader = unicodeRes.headers.get("content-disposition") ?? "";
  assert.ok(cdHeader.includes("filename*=UTF-8''"));

  // 5c. Thumbnail preview for SVG/image, ETag 304 caching, and non-media rejection
  const svgFile = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"></svg>';
  fs.writeFileSync(path.join(downloadsDir, userId, "YouTube", "cover.svg"), svgFile);
  const thumbRes = await fetch(
    `${baseUrl}/files/thumbnail?path=${encodeURIComponent("YouTube/cover.svg")}&size=128`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  assert.equal(thumbRes.status, 200);
  assert.equal(thumbRes.headers.get("content-type"), "image/svg+xml");
  const etag = thumbRes.headers.get("etag");
  assert.ok(etag);

  const thumb304 = await fetch(
    `${baseUrl}/files/thumbnail?path=${encodeURIComponent("YouTube/cover.svg")}&size=128`,
    { headers: { Authorization: `Bearer ${token}`, "If-None-Match": etag } },
  );
  assert.equal(thumb304.status, 304);

  // Non-media file should be rejected with 400
  fs.writeFileSync(path.join(downloadsDir, userId, "YouTube", "notes.txt"), "hello");
  const badThumb = await fetch(
    `${baseUrl}/files/thumbnail?path=${encodeURIComponent("YouTube/notes.txt")}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  assert.equal(badThumb.status, 400);

  // 6. Rename file
  const renamed = await apiJson("/files/rename", {
    method: "PATCH",
    token,
    body: { path: "YouTube/clip.mp4", newName: "episode-01.mp4" },
  });
  assert.equal(renamed.status, 200);

  // 7. Copy file to Archive
  const copied = await apiJson("/files/entries/copy", {
    method: "POST",
    token,
    body: { paths: ["YouTube/episode-01.mp4"], targetPath: "Archive" },
  });
  assert.equal(copied.status, 200);
  assert.equal((copied.json.data as { copiedCount: number }).copiedCount, 1);

  // 8. ZIP download
  const zipRes = await fetch(`${baseUrl}/files/entries/download-zip`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      paths: ["Archive/episode-01.mp4"],
      archiveName: "test-bundle",
    }),
  });
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.headers.get("content-type"), "application/zip");
  const zipBuf = Buffer.from(await zipRes.arrayBuffer());
  assert.equal(zipBuf[0], 0x50); // 'P'
  assert.equal(zipBuf[1], 0x4b); // 'K'

  // 9. Path traversal must be rejected
  const traversal = await apiJson("/files/browse?path=../../etc", { token });
  assert.equal(traversal.status, 400);

  // 10. Batch delete
  const deleted = await apiJson("/files/entries/delete", {
    method: "POST",
    token,
    body: { paths: ["YouTube", "Archive/episode-01.mp4"] },
  });
  assert.equal(deleted.status, 200);
  assert.equal((deleted.json.data as { deletedCount: number }).deletedCount, 2);
});
