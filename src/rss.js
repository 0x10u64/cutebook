import {
  GUESTBOOK_HANDLE_PATTERN,
  RSS_HASH_PATTERN,
  ensureTables,
} from "./utils.js";

/** @param {string} unsafe */
const escapeXml = (unsafe) =>
  String(unsafe ?? "").replace(
    /[&<>"']/g,
    (char) =>
      /** @type {Object<string, string>} */
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[char],
  );

/**
 * Constant-time string comparison for equal-length ASCII tokens.
 * @param {string} a
 * @param {string} b
 */
const timingSafeEqual = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

/**
 * @param {Request} request
 * @param {any} env
 */
export default async (request, env) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  try {
    await ensureTables(env);

    const url = new URL(request.url);
    const match = url.pathname.match(/^\/rss\/(.+)-([0-9a-f]{8})\.xml$/);
    if (!match) {
      return new Response("Not Found", { status: 404 });
    }

    const handle = decodeURIComponent(match[1]);
    const hash = match[2];

    if (
      !GUESTBOOK_HANDLE_PATTERN.test(handle) ||
      !RSS_HASH_PATTERN.test(hash)
    ) {
      return new Response("Not Found", { status: 404 });
    }

    const guestbook = await env.DB.prepare(
      `
        SELECT handle, rss_hash
        FROM guestbooks
        WHERE handle = ?
      `,
    )
      .bind(handle)
      .first();

    if (
      !guestbook ||
      typeof guestbook.rss_hash !== "string" ||
      !timingSafeEqual(guestbook.rss_hash, hash)
    ) {
      return new Response("Not Found", { status: 404 });
    }

    const { results } = await env.DB.prepare(
      `
        SELECT id, guestbook, author, content, file_name, is_private, created_at
        FROM messages
        WHERE guestbook = ?
        ORDER BY created_at DESC
        LIMIT 16
      `,
    )
      .bind(handle)
      .all();

    const origin = url.origin;
    const guestbookUrl = `${origin}/b/${encodeURIComponent(handle)}`;
    const feedUrl = `${origin}/rss/${encodeURIComponent(handle)}-${hash}.xml`;

    const itemsXml = results
      .map(
        /** @param {any} message */
        (message) => {
          const author = message.author ?? "Anonymous";
          const title = message.is_private ? `${author} (PRIVATE!!!)` : author;

          const contentText = escapeXml(message.content).replace(
            /\r\n?|\n/g,
            "<br>",
          );
          const imageUrl = message.file_name
            ? `${origin}/user_image/${encodeURIComponent(message.file_name)}`
            : null;
          const descriptionHtml = (
            imageUrl
              ? `<p>${contentText}</p><p><img src="${escapeXml(imageUrl)}" alt="" /></p>`
              : `<p>${contentText}</p>`
          ).replace(/\]\]>/g, "]]]]><![CDATA[>");

          const pubDate = new Date(message.created_at).toUTCString();

          return [
            "    <item>",
            `      <title>${escapeXml(title)}</title>`,
            `      <link>${escapeXml(guestbookUrl)}</link>`,
            `      <guid isPermaLink="false">${escapeXml(message.id)}</guid>`,
            `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
            `      <description><![CDATA[${descriptionHtml}]]></description>`,
            "    </item>",
          ].join("\n");
        },
      )
      .join("\n");

    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
      "  <channel>",
      `    <title>${escapeXml(handle)} - Cutebook</title>`,
      `    <link>${escapeXml(guestbookUrl)}</link>`,
      `    <description>Messages for ${escapeXml(handle)}</description>`,
      `    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
      itemsXml,
      "  </channel>",
      "</rss>",
    ]
      .filter((line) => line !== "")
      .join("\n");

    return new Response(request.method === "HEAD" ? null : xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("RSS feed error:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
};
