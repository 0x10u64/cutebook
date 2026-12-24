import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";

import { randomUUID } from "node:crypto";

import {
  ensureTables,
  makeS3,
  getSession,
  getGuestbook,
  isSessionExpired,
  deleteSession,
  touchSession,
  invalidHandleResponse,
  parseBadWords,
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

    const invalidHandle = invalidHandleResponse(handle);
    if (invalidHandle) return invalidHandle;

    const guestbook = await getGuestbook(
      env,
      handle,
      "handle, password_hash, bad_words, created_at",
    );

    if (!guestbook) {
      return Response.json({ error: "Guestbook not found" }, { status: 404 });
    }

    if (request.method === "GET") {
      const authHeader = request.headers.get("authorization") ?? "";
      let sessionHandle = null;

      if (authHeader.toLowerCase().startsWith("bearer ")) {
        const token = authHeader.slice("bearer ".length).trim();

        if (token) {
          const sessionRow = await getSession(env, token);

          if (!sessionRow) {
            return Response.json({ error: "Unauthorized" }, { status: 401 });
          }

          if (isSessionExpired(sessionRow)) {
            await deleteSession(env, token);
            return Response.json({ error: "Unauthorized" }, { status: 401 });
          }

          await touchSession(env, token);
          sessionHandle = sessionRow.handle;
        }
      }

      const isOwner = !!sessionHandle && sessionHandle === handle;

      const { results } = await env.DB.prepare(
        `
          SELECT id, guestbook, author, content, file_name, is_private, created_at
          FROM messages
          WHERE guestbook = ? ${isOwner ? "" : "AND is_private = 0"}
          ORDER BY created_at DESC
          LIMIT 16
        `,
      )
        .bind(handle)
        .all();

      const messages = results.map(
        /**
         * @param {any} message
         */
        (message) => ({
          ...message,
          file_url: message.file_name
            ? `/user_image/${encodeURIComponent(message.file_name)}`
            : null,
        }),
      );

      return Response.json(
        { isOwner, messages },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    if (request.method === "DELETE") {
      const cookieHeader = request.headers.get("cookie");
      const encodedToken = cookieHeader?.match(
        /(?:^|;\s*)cutebook_session=([^;]*)/,
      )?.[1];
      let token = null;

      try {
        token = encodedToken ? decodeURIComponent(encodedToken) : null;
      } catch {
        token = null;
      }

      const sessionRow = await getSession(env, token);
      if (!sessionRow) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      if (isSessionExpired(sessionRow)) {
        if (token) await deleteSession(env, token);
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      if (sessionRow.handle !== handle) {
        return Response.json({ error: "Unauthorized" }, { status: 403 });
      }

      if (token) await touchSession(env, token);

      const messageId = url.searchParams.get("id");
      if (!messageId) {
        return Response.json({ error: "Missing message ID" }, { status: 400 });
      }

      const message = await env.DB.prepare(
        `
          SELECT file_name
          FROM messages
          WHERE id = ? AND guestbook = ?
        `,
      )
        .bind(messageId, handle)
        .first();

      if (!message) {
        return Response.json({ error: "Message not found" }, { status: 404 });
      }

      await env.DB.prepare(
        `
          DELETE FROM messages
          WHERE id = ? AND guestbook = ?
        `,
      )
        .bind(messageId, handle)
        .run();

      if (message.file_name) {
        try {
          await makeS3(env).send(
            new DeleteObjectCommand({
              Bucket: "cutebook",
              Key: message.file_name,
            }),
          );
        } catch (error) {
          console.error("Message image cleanup error:", error);
        }
      }

      return Response.json({ deleted: true, id: messageId });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, POST, DELETE" },
      });
    }

    const formData = await request.formData();

    const rawAuthor = formData.get("author");
    const trimmedAuthor =
      typeof rawAuthor === "string" ? rawAuthor.trim() : null;
    const author = trimmedAuthor || null;

    const rawContent = formData.get("content");
    const content = typeof rawContent === "string" ? rawContent.trim() : null;

    const messageFile = formData.get("file");

    const rawIsPrivate = formData.get("is_private");
    const isPrivate =
      typeof rawIsPrivate === "string" &&
      ["1", "true", "on"].includes(rawIsPrivate.trim().toLowerCase())
        ? 1
        : 0;

    if (!content) {
      return Response.json(
        { error: "Message must have content" },
        { status: 400 },
      );
    }

    const badWords = parseBadWords(guestbook.bad_words);
    const hasBadWord = badWords.some((word) => {
      const pattern = new RegExp(
        `(?<![A-Za-z0-9_])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`,
        "i",
      );

      return (author && pattern.test(author)) || pattern.test(content);
    });
    if (hasBadWord) {
      return Response.json(
        { error: "Message contains a blocked word." },
        { status: 400 },
      );
    }

    let fileName = null;
    if (messageFile && typeof messageFile === "object" && messageFile.name) {
      if (messageFile.size > 16 * 1024 * 1024) {
        return Response.json(
          { error: "Image must be 16 MiB or smaller" },
          { status: 413 },
        );
      }

      /** @type {Object<string, string>} */
      const ALLOWED_TYPES = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/gif": "gif",
        "image/webp": "webp",
      };

      if (!ALLOWED_TYPES[messageFile.type]) {
        return Response.json(
          { error: "Only PNG, JPEG, GIF, and WebP formats are allowed." },
          { status: 400 },
        );
      }

      const buffer = new Uint8Array(await messageFile.arrayBuffer());

      let detectedType = null;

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
      )
        detectedType = "image/png";

      if (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      )
        detectedType = "image/jpeg";

      if (
        buffer.length >= 6 &&
        buffer[0] === 0x47 &&
        buffer[1] === 0x49 &&
        buffer[2] === 0x46 &&
        buffer[3] === 0x38 &&
        (buffer[4] === 0x37 || buffer[4] === 0x39) &&
        buffer[5] === 0x61
      )
        detectedType = "image/gif";

      if (
        buffer.length >= 12 &&
        buffer[0] === 0x52 &&
        buffer[1] === 0x49 &&
        buffer[2] === 0x46 &&
        buffer[3] === 0x46 &&
        buffer[8] === 0x57 &&
        buffer[9] === 0x45 &&
        buffer[10] === 0x42 &&
        buffer[11] === 0x50
      )
        detectedType = "image/webp";

      if (!detectedType || detectedType !== messageFile.type) {
        return Response.json(
          { error: "File content doesn't match an allowed image type" },
          { status: 400 },
        );
      }

      fileName = `${randomUUID()}.${ALLOWED_TYPES[detectedType]}`;

      await makeS3(env).send(
        new PutObjectCommand({
          Bucket: "cutebook",
          Key: fileName,
          Body: buffer,
          ContentType: detectedType,
        }),
      );
    }

    const id = randomUUID();
    const createdAt = new Date().toISOString();

    const messageInsertResult = await env.DB.prepare(
      `
        INSERT INTO messages (id, guestbook, author, content, file_name, is_private, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
    )
      .bind(id, handle, author, content, fileName, isPrivate, createdAt)
      .run();

    return Response.json({ message: messageInsertResult }, { status: 201 });
  } catch (error) {
    console.error("Messages API error:", error);
    return Response.json({ error: "Internal Server Error" }, { status: 500 });
  }
};
