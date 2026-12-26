import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";

import {
  ensureTables,
  generateRssHash,
  GUESTBOOK_HANDLE_PATTERN,
  hashPassword,
  verifyPassword,
  getSession,
  getGuestbook,
  isSessionExpired,
  deleteSession,
  touchSession,
  invalidHandleResponse,
  parseBadWords,
  makeS3,
  ALLOWED_IMAGE_TYPES,
  detectImageType,
} from "../utils.js";

/**
 * @param {Request} request
 * @param {any} env
 */
export default async (request, env) => {
  try {
    await ensureTables(env);

    const url = new URL(request.url);
    const handle = url.pathname.split("/").filter(Boolean)[2];

    if (request.method === "GET") {
      if (!handle) {
        const { results } = await env.DB.prepare(
          `
            SELECT
            handle,
            theme,
            created_at
            FROM guestbooks ORDER BY created_at DESC`,
        ).all();
        return Response.json({
          guestbooks: results.map(
            /**
             * @param {any} guestbook
             */
            (guestbook) => ({
              ...guestbook,
              theme: JSON.parse(guestbook.theme || "{}"),
            }),
          ),
        });
      }

      const guestbook = await env.DB.prepare(
        `
          SELECT
          handle,
          theme,
          created_at
          FROM guestbooks WHERE handle = ?`,
      )
        .bind(handle)
        .first();

      if (!guestbook) {
        return Response.json({ error: "Guestbook not found" }, { status: 404 });
      }

      return Response.json({
        ...guestbook,
        theme: JSON.parse(guestbook.theme || "{}"),
      });
    }

    if (request.method === "POST") {
      if (!handle) {
        return new Response("Method Not Allowed", {
          status: 405,
          headers: { Allow: "GET" },
        });
      }

      const requestBody = await parseJsonBody(request);

      if (!GUESTBOOK_HANDLE_PATTERN.test(handle)) {
        return Response.json(
          { error: "Missing or invalid guestbook handle" },
          { status: 400 },
        );
      }

      const password = passwordFromRequest(request, requestBody);
      if (!password) {
        return Response.json(
          { error: "Missing guestbook password" },
          { status: 400 },
        );
      }

      if (password.length < 8) {
        return Response.json(
          { error: "The password is too short" },
          { status: 400 },
        );
      }

      const createdAt = new Date().toISOString();
      const passwordHash = await hashPassword(password);
      const rssHash = generateRssHash();

      try {
        await env.DB.prepare(
          `
            INSERT INTO guestbooks (
              handle,
              password_hash,
              theme,
              rss_hash,
              created_at
            ) VALUES (?, ?, ?, ?, ?)
          `,
        )
          .bind(handle, passwordHash, JSON.stringify({}), rssHash, createdAt)
          .run();
      } catch (error) {
        if (error instanceof Error && error.message.includes("UNIQUE")) {
          return Response.json(
            { error: "Handle already taken" },
            { status: 409 },
          );
        }

        throw error;
      }

      return Response.json(
        {
          guestbook: {
            handle,
            theme: {},
            created_at: createdAt,
          },
        },
        { status: 201 },
      );
    }

    if (request.method === "PUT") {
      if (!handle) {
        return Response.json(
          { error: "Missing guestbook handle" },
          { status: 400 },
        );
      }

      const cookieHeader = request.headers.get("cookie");
      const sessionToken = cookieHeader?.match(/cutebook_session=([^;]*)/)?.[1];

      const sessionRow = await getSession(env, sessionToken);

      if (!sessionRow) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      if (isSessionExpired(sessionRow) && sessionToken) {
        await deleteSession(env, sessionToken);
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      if (sessionToken) {
        await touchSession(env, sessionToken);
      }

      if (sessionRow.handle !== handle) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      /** @type {Record<string, any>} */
      let requestBody = {};

      /** @type {{ setting: string, file: File }[]} */
      let imageUploads = [];

      if (
        request.headers.get("content-type")?.includes("multipart/form-data")
      ) {
        const formData = await request.formData();

        const readJsonField =
          /**
           * @param {string} name
           * @param {any} fallback
           */
          (name, fallback) => {
            const value = formData.get(name);
            if (typeof value !== "string") return fallback;
            try {
              return JSON.parse(value);
            } catch {
              return fallback;
            }
          };

        requestBody = {
          theme: readJsonField("theme", null),
          badWords: readJsonField("badWords", undefined),
          clearImages: readJsonField("clearImages", []),
        };

        /** @type {Map<string, File>} */
        const uploadsBySetting = new Map();
        for (const [name, value] of formData.entries()) {
          const match = name.match(/^image:([A-Za-z][A-Za-z0-9]*)$/);
          if (match && value instanceof File) {
            uploadsBySetting.set(match[1], value);
          }
        }

        imageUploads = Array.from(uploadsBySetting, ([setting, file]) => ({
          setting,
          file,
        }));
      } else {
        requestBody = await parseJsonBody(request);
      }

      const guestbook = await getGuestbook(
        env,
        handle,
        "handle, password_hash, theme, bad_words, created_at",
      );

      if (!guestbook) {
        return Response.json({ error: "Guestbook not found" }, { status: 404 });
      }

      const newHandle =
        requestBody.newHandle == null ? handle : String(requestBody.newHandle);

      if (newHandle !== handle) {
        const invalidHandle = invalidHandleResponse(newHandle);
        if (invalidHandle) return invalidHandle;

        const guestbookAtNewHandle = await env.DB.prepare(
          `
            SELECT
            handle
            FROM guestbooks WHERE handle = ?
          `,
        )
          .bind(newHandle)
          .first();

        if (guestbookAtNewHandle) {
          return Response.json(
            { error: "Handle already taken" },
            { status: 409 },
          );
        }
      }

      const passwordHash =
        requestBody.newPassword == null
          ? guestbook.password_hash
          : await hashPassword(String(requestBody.newPassword));

      const inputTheme = requestBody.theme;
      if (
        !inputTheme ||
        typeof inputTheme !== "object" ||
        Array.isArray(inputTheme)
      ) {
        return Response.json({ error: "Invalid theme" }, { status: 400 });
      }

      const oldTheme = parseTheme(guestbook.theme);
      const updatedTheme = { ...inputTheme };
      const clearImages = requestBody.clearImages ?? [];

      if (
        !Array.isArray(clearImages) ||
        clearImages.some(
          (setting) =>
            typeof setting !== "string" ||
            !/^[A-Za-z][A-Za-z0-9]*$/.test(setting),
        )
      ) {
        return Response.json(
          { error: "Invalid image settings" },
          { status: 400 },
        );
      }

      for (const setting of clearImages) {
        updatedTheme[setting] = "";
      }

      /** @type {{ setting: string, buffer: Uint8Array, contentType: string, extension: string }[]} */
      const verifiedUploads = [];
      for (const { setting, file } of imageUploads) {
        if (!/^[A-Za-z][A-Za-z0-9]*$/.test(setting)) {
          return Response.json(
            { error: "Invalid image setting" },
            { status: 400 },
          );
        }

        if (file.size > 16 * 1024 * 1024) {
          return Response.json(
            { error: "Image must be 16 MiB or smaller" },
            { status: 413 },
          );
        }

        const buffer = new Uint8Array(await file.arrayBuffer());
        const detectedType = detectImageType(buffer);
        const extension = ALLOWED_IMAGE_TYPES[file.type];
        if (!extension || !detectedType || detectedType !== file.type) {
          return Response.json(
            {
              error: "Only valid PNG, JPEG, GIF, and WebP images are allowed.",
            },
            { status: 400 },
          );
        }

        verifiedUploads.push({
          setting,
          buffer,
          contentType: detectedType,
          extension,
        });
      }

      /** @type {string[]} */
      const uploadedImageKeys = [];

      let badWords = parseBadWords(guestbook.bad_words);
      if (requestBody.badWords !== undefined) {
        if (!Array.isArray(requestBody.badWords)) {
          return Response.json(
            { error: "Invalid bad words list" },
            { status: 400 },
          );
        }

        badWords = parseBadWords(requestBody.badWords);
      }

      const badWordsJson = JSON.stringify(badWords);

      try {
        for (const upload of verifiedUploads) {
          const key = `setting-${randomUUID()}.${upload.extension}`;
          await makeS3(env).send(
            new PutObjectCommand({
              Bucket: "cutebook",
              Key: key,
              Body: upload.buffer,
              ContentType: upload.contentType,
            }),
          );

          uploadedImageKeys.push(key);
          updatedTheme[upload.setting] = key;
        }
      } catch (error) {
        await Promise.allSettled(
          uploadedImageKeys.map((Key) =>
            makeS3(env).send(
              new DeleteObjectCommand({ Bucket: "cutebook", Key }),
            ),
          ),
        );

        throw error;
      }

      const theme = JSON.stringify(updatedTheme);
      const updateStatements = [
        env.DB.prepare(
          `
            UPDATE guestbooks SET
            handle = ?,
            password_hash = ?,
            theme = ?,
            bad_words = ?
            WHERE handle = ?
          `,
        ).bind(newHandle, passwordHash, theme, badWordsJson, handle),
      ];

      if (newHandle !== handle) {
        updateStatements.push(
          env.DB.prepare(
            `
              UPDATE messages SET
              guestbook = ?
              WHERE guestbook = ?
            `,
          ).bind(newHandle, handle),
        );

        updateStatements.push(
          env.DB.prepare(
            `
              UPDATE sessions SET
              handle = ?
              WHERE handle = ?
            `,
          ).bind(newHandle, handle),
        );
      }

      try {
        await env.DB.batch(updateStatements);
      } catch (error) {
        const s3 = makeS3(env);

        await Promise.allSettled(
          uploadedImageKeys.map((Key) =>
            s3.send(new DeleteObjectCommand({ Bucket: "cutebook", Key })),
          ),
        );

        throw error;
      }

      const changedImageSettings = new Set([
        ...clearImages,
        ...imageUploads.map(({ setting }) => setting),
      ]);

      const s3 = makeS3(env);

      await Promise.allSettled(
        Array.from(changedImageSettings)
          .map((setting) => oldTheme[setting])
          .filter(
            (Key) =>
              typeof Key === "string" &&
              /^setting-[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(Key) &&
              !uploadedImageKeys.includes(Key),
          )
          .map((Key) =>
            s3.send(new DeleteObjectCommand({ Bucket: "cutebook", Key })),
          ),
      );

      return Response.json({
        guestbook: {
          handle: newHandle,
          theme: updatedTheme,
          created_at: guestbook.created_at,
        },
      });
    }

    if (request.method === "DELETE") {
      if (!handle) {
        return Response.json(
          { error: "Missing guestbook handle" },
          { status: 400 },
        );
      }

      const requestBody = await parseJsonBody(request);

      const guestbook = await getGuestbook(
        env,
        handle,
        "handle, password_hash, theme, created_at",
      );

      if (!guestbook) {
        return Response.json({ error: "Guestbook not found" }, { status: 404 });
      }

      const password = passwordFromRequest(request, requestBody);
      if (
        !password ||
        !(await verifyPassword(password, guestbook.password_hash))
      ) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      await env.DB.batch([
        env.DB.prepare(
          `
            DELETE FROM messages
            WHERE guestbook = ?
          `,
        ).bind(handle),
        env.DB.prepare(
          `
            DELETE FROM guestbooks
            WHERE handle = ?
          `,
        ).bind(handle),
      ]);

      const guestbookTheme = parseTheme(guestbook.theme);
      const imgToDelete = new Set(
        Object.values(guestbookTheme).filter(
          (Key) =>
            typeof Key === "string" &&
            /^setting-[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(Key),
        ),
      );

      if (imgToDelete.size > 0) {
        const s3 = makeS3(env);

        await Promise.allSettled(
          Array.from(imgToDelete).map((Key) =>
            s3.send(new DeleteObjectCommand({ Bucket: "cutebook", Key })),
          ),
        );
      }

      return Response.json({ deleted: true, handle });
    }

    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, POST, PUT, DELETE" },
    });
  } catch (error) {
    console.error("Guestbook API error:", error);
    return Response.json({ error: "Internal Server Error" }, { status: 500 });
  }
};

/**
 * @param {string | null | undefined} value
 */
const parseTheme = (value) => {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
};

/**
 * @param {Request} request
 */
const parseJsonBody = async (request) => {
  try {
    const requestBody = await request.json();
    return requestBody && typeof requestBody === "object" ? requestBody : {};
  } catch {
    return {};
  }
};

/**
 * @param {Request} request
 * @param {any} requestBody
 */
const passwordFromRequest = (request, requestBody) => {
  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const bearerToken = authHeader.slice("bearer ".length).trim();
    if (bearerToken) return bearerToken;
  }

  return requestBody.password ? String(requestBody.password) : null;
};
