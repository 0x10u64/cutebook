import { S3Client } from "@aws-sdk/client-s3";

export const GUESTBOOK_HANDLE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const RSS_HASH_PATTERN = /^[0-9a-f]{8}$/;
export const SESSION_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * @returns {string}
 */
export const generateRssHash = () => {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

/**
 * @param {any} env
 * @param {string} handle
 */
export const ensureGuestbookRssHash = async (env, handle) => {
  const row = await env.DB.prepare(
    `
      SELECT rss_hash
      FROM guestbooks
      WHERE handle = ?
    `,
  )
    .bind(handle)
    .first();

  if (!row) {
    return null;
  }

  if (typeof row.rss_hash === "string" && RSS_HASH_PATTERN.test(row.rss_hash)) {
    return row.rss_hash;
  }

  const rssHash = generateRssHash();
  await env.DB.prepare(
    `
      UPDATE guestbooks
      SET rss_hash = ?
      WHERE handle = ?
    `,
  )
    .bind(rssHash, handle)
    .run();

  return rssHash;
};

/**
 * @param {any} env
 * @param {string | null | undefined} token
 */
export const getSession = async (env, token) => {
  if (!token) return null;

  return env.DB.prepare(
    `
      SELECT
      handle,
      last_accessed_at
      FROM sessions
      WHERE token = ?
    `,
  )
    .bind(token)
    .first();
};

/**
 * @param {any} sessionRow
 */
export const isSessionExpired = (sessionRow) =>
  !!sessionRow &&
  Date.now() - new Date(sessionRow.last_accessed_at).getTime() >
    SESSION_MAX_AGE_MS;

/**
 * @param {any} env
 * @param {string} token
 */
export const deleteSession = async (env, token) => {
  await env.DB.prepare(
    `
      DELETE FROM sessions
      WHERE token = ?
    `,
  )
    .bind(token)
    .run();
};

/**
 * @param {any} env
 * @param {string} token
 */
export const touchSession = async (env, token) => {
  await env.DB.prepare(
    `
      UPDATE sessions
      SET last_accessed_at = ?
      WHERE token = ?
    `,
  )
    .bind(new Date().toISOString(), token)
    .run();
};

/**
 * @param {any} env
 * @param {string} handle
 * @param {string} fields
 */
export const getGuestbook = async (
  env,
  handle,
  fields = "handle, password_hash, created_at",
) =>
  env.DB.prepare(
    `
      SELECT
      ${fields}
      FROM guestbooks
      WHERE handle = ?
    `,
  )
    .bind(handle)
    .first();

/**
 * @param {any} env
 * @param {string} handle
 */
export const getGuestbookTheme = async (env, handle) => {
  const themeString = await env.DB.prepare(
    `
      SELECT
      theme
      FROM guestbooks
      WHERE handle = ?
    `,
  )
    .bind(handle)
    .first("theme");

  const parsedTheme = JSON.parse(themeString || "{}");
  return parsedTheme &&
    typeof parsedTheme === "object" &&
    !Array.isArray(parsedTheme)
    ? parsedTheme
    : {};
};

/**
 * @param {string | null | undefined} handle
 */
export const invalidHandleResponse = (handle) =>
  !handle || !GUESTBOOK_HANDLE_PATTERN.test(handle)
    ? Response.json(
        { error: "Missing or invalid guestbook handle" },
        { status: 400 },
      )
    : null;

/**
 * @param {string} match
 */
export const parseTemplateArgs = (match) =>
  match.split(",").map((arg) => arg.trim());

/**
 * @param {string} password
 */
export const hashPassword = async (password) => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));

  const result = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt,
        iterations: 100000,
      },
      key,
      256,
    ),
  );

  const toHex =
    /**
     * @param {Uint8Array} bytes
     */
    (bytes) =>
      [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

  return `pbkdf2-sha256$100000$${toHex(salt)}$${toHex(result)}`;
};

/**
 * @param {string} password
 * @param {string} storedHash
 */
export const verifyPassword = async (password, storedHash) => {
  let result;
  let expectedHash;

  const parts = storedHash.split("$");

  if (parts.length === 4 && parts[0] === "pbkdf2-sha256") {
    const iterations = Number(parts[1]);
    if (
      !Number.isSafeInteger(iterations) ||
      iterations < 1 ||
      iterations > 100000 ||
      !/^[0-9a-f]{32}$/i.test(parts[2]) ||
      !/^[0-9a-f]{64}$/i.test(parts[3])
    ) {
      return false;
    }

    const salt = new Uint8Array(16);
    for (let i = 0; i < salt.length; i++) {
      salt[i] = parseInt(parts[2].slice(i * 2, i * 2 + 2), 16);
    }

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );

    result = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations },
        key,
        256,
      ),
    );

    expectedHash = new Uint8Array(32);
    for (let i = 0; i < expectedHash.length; i++) {
      expectedHash[i] = parseInt(parts[3].slice(i * 2, i * 2 + 2), 16);
    }
  } else {
    return false;
  }

  if (result.length !== expectedHash.length) {
    return false;
  }

  let difference = 0;
  for (let i = 0; i < result.length; i++) {
    difference |= result[i] ^ expectedHash[i];
  }

  return difference === 0;
};

/**
 * @param {unknown} value
 * @returns {string[]}
 */
export const parseBadWords = (value) => {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw || "[]");
    } catch {
      return [];
    }
  }

  if (!Array.isArray(raw)) {
    return [];
  }

  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const words = [];

  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    words.push(trimmed);
  }

  return words;
};

/**
 * @param {any} env
 */
export const ensureTables = async (env) => {
  await env.DB.batch([
    env.DB.prepare(
      `
      CREATE TABLE IF NOT EXISTS guestbooks (
        handle TEXT PRIMARY KEY,
        password_hash TEXT NOT NULL,
        theme TEXT NOT NULL,
        bad_words TEXT NOT NULL DEFAULT '[]',
        rss_hash TEXT,
        created_at TEXT NOT NULL
      );
    `,
    ),
    env.DB.prepare(
      `
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        guestbook TEXT NOT NULL,
        author TEXT,
        content TEXT NOT NULL,
        file_name TEXT,
        is_private INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
    `,
    ),
    env.DB.prepare(
      `
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        handle TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_accessed_at TEXT NOT NULL
      );
    `,
    ),
  ]);
};

/**
 * @param {any} env
 * @returns {S3Client}
 */
export const makeS3 = (env) =>
  new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    credentials: {
      accessKeyId: env.S3_KEY_ID,
      secretAccessKey: env.S3_APPLICATION_KEY,
    },
  });

/** @type {Record<string, string>} */
export const ALLOWED_IMAGE_TYPES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/**
 * @param {Uint8Array} buffer
 */
export const detectImageType = (buffer) => {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  } else if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  } else if (
    buffer.length >= 6 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return "image/gif";
  } else if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
};
