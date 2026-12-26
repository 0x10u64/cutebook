import {
  themeDefaults,
  themeStringDefaults,
  themeBooleanDefaults,
  themeToCss,
} from "../public/js/theme.js";
import {
  ensureTables,
  ensureGuestbookRssHash,
  getGuestbookTheme,
  getGuestbook,
  GUESTBOOK_HANDLE_PATTERN,
  getSession,
  isSessionExpired,
  deleteSession,
  touchSession,
  parseTemplateArgs,
  parseBadWords,
} from "./utils";

import layoutPage from "../pages/layout.html";
import notFoundPage from "../pages/404.html";

import messageComponent from "../components/message.html";
import manageNumberComponent from "../components/manage_number.html";
import manageColorComponent from "../components/manage_color.html";
import manageStringComponent from "../components/manage_string.html";
import manageImageComponent from "../components/manage_image.html";
import manageBooleanComponent from "../components/manage_boolean.html";
import manageBadWordComponent from "../components/manage_bad_word.html";

import indexPage from "../pages/index.html";
import registerPage from "../pages/register.html";
import loginPage from "../pages/login.html";
import guestbookPage from "../pages/guestbook.html";
import managePage from "../pages/manage.html";

import messagesApiRoute from "./api/messages.js";
import guestbookApiRoute from "./api/guestbook.js";
import userImageRoute from "./user_image.js";
import sessionsApiRoute from "./api/sessions.js";
import rssRoute from "./rss.js";

/** @type {Object<string, string>} */
const pages = {
  "/": indexPage,
  "/register": registerPage,
  "/login": loginPage,
  "/b": guestbookPage,
  "/manage": managePage,
};

/** @type {Object<string, function>} */
const routes = {
  "/api/messages": messagesApiRoute,
  "/api/guestbook": guestbookApiRoute,
  "/api/sessions": sessionsApiRoute,
  "/user_image": userImageRoute,
  "/rss/": rssRoute,
};

/** @param {string} unsafe */
const escapeHtml = (unsafe) =>
  String(unsafe ?? "").replace(
    /[&<>"']/g,
    (char) =>
      /** @type {Object<string, string>} */
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );

export default {
  /**
   * @param {Request} request
   * @param {any} env
   */
  async fetch(request, env) {
    const clientIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success: rlSuccess } = await env.RL.limit({ key: clientIp });
    if (!rlSuccess) {
      return new Response("Too Many Requests", { status: 429 });
    }

    const pathname = new URL(request.url).pathname;

    for (const [routePath, route] of Object.entries(routes)) {
      if (pathname.startsWith(routePath)) {
        return route(request, env);
      }
    }

    let pageContent = null;

    for (const [page, pageContentV] of Object.entries(pages)) {
      if (pathname.startsWith(page)) {
        pageContent = pageContentV;
      }
    }

    const cookieHeader = request.headers.get("cookie");
    let sessionToken = null;

    if (cookieHeader) {
      sessionToken = cookieHeader.match(/cutebook_session=([^;]*)/)?.[1];
    }

    try {
      await ensureTables(env);
    } catch {
      return new Response("Internal Server Error", { status: 500 });
    }

    const sessionRow = await getSession(env, sessionToken);

    let authorized = Boolean(sessionRow);

    if (sessionRow) {
      if (isSessionExpired(sessionRow) && sessionToken) {
        await deleteSession(env, sessionToken);
        authorized = false;
      } else if (sessionToken) {
        await touchSession(env, sessionToken);
      }
    }

    const handle = authorized ? sessionRow?.handle : null;

    if (pathname === "/manage" && !handle) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: `/login`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    if (pathname === "/me") {
      if (!handle) {
        return new Response("Not Found", {
          status: 404,
          headers: { "Cache-Control": "private, no-store" },
        });
      }

      return new Response(null, {
        status: 302,
        headers: {
          Location: `/b/${encodeURIComponent(handle)}`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    const isIndexPage = pageContent == indexPage;
    let isGuestbookPage = pageContent == guestbookPage;
    const isManagePage = pageContent == managePage;
    let guestbookThemeCss = null;

    if (isGuestbookPage && pageContent) {
      const url = new URL(request.url);
      const requestedHandle = url.pathname.split("/").filter(Boolean)[1];
      const guestbook = GUESTBOOK_HANDLE_PATTERN.test(requestedHandle ?? "")
        ? await getGuestbook(env, requestedHandle, "handle")
        : null;

      if (!guestbook) {
        pageContent = notFoundPage;
        isGuestbookPage = false;
      } else {
        const theme = await getGuestbookTheme(env, requestedHandle);
        guestbookThemeCss = themeToCss(theme);

        /** @type {Object<string, string>} */
        const messageHeaders = {};
        if (authorized && sessionToken) {
          messageHeaders.authorization = `bearer ${sessionToken}`;
        }

        const response = await messagesApiRoute(
          new Request(
            `http://localhost/api/messages/${encodeURIComponent(requestedHandle)}`,
            {
              headers: messageHeaders,
            },
          ),
          env,
        );

        if (!response.ok) {
          console.error(
            "Failed to load messages for guestbook page:",
            requestedHandle,
            response.status,
          );
          return new Response("Internal Server Error", {
            status: 500,
            headers: { "Cache-Control": "private, no-store" },
          });
        }

        const data = await response.json();

        const messagesHtml = (data.messages ?? [])
          .map(
            /** @param {any} message */
            (message) => {
              const image = message.file_url
                ? `<img src="${escapeHtml(message.file_url)}" alt="" />`
                : "";

              return messageComponent
                .replace(
                  /\{author\}/g,
                  escapeHtml(message.author) || "Anonymous",
                )
                .replace(
                  /\{private\}/g,
                  message.is_private
                    ? '<span class="note">(PRIVATE!!!)</span>'
                    : "",
                )
                .replace(
                  /\{deleteButton\}/g,
                  handle == requestedHandle
                    ? `<button type="button" class="danger delete-button" data-message="${escapeHtml(message.id)}">Delete</button>`
                    : "",
                )
                .replace(/\{image\}/g, image)
                .replace(/\{content\}/g, escapeHtml(message.content));
            },
          )
          .join("");

        let rssFeedHtml = "";
        let ownerTipHtml = "";
        if (handle == requestedHandle) {
          const meUrl = `${url.origin}/me`;
          ownerTipHtml = [
            `<section id="owner-bookmark-tip">`,
            `  <p class="title">Tip!!!!!</p>`,
            `  <div class="content">`,
            `    <p>Bookmark this link to quickly return to your guestbook:</p>`,
            `    <p><a href="${escapeHtml(meUrl)}">${escapeHtml(meUrl)}</a></p>`,
            `    <p><button type="button" id="bookmark-link-copy" data-bookmark-url="${escapeHtml(meUrl)}">Copy bookmark link</button></p>`,
            `  </div>`,
            `</section>`,
          ].join("\n");

          const rssHash = await ensureGuestbookRssHash(env, requestedHandle);
          if (rssHash) {
            const rssPath = `/rss/${encodeURIComponent(requestedHandle)}-${rssHash}.xml`;
            const rssUrl = `${url.origin}${rssPath}`;
            rssFeedHtml = [
              `<section id="rss-feed">`,
              `  <p class="title">RSS Feed</p>`,
              `  <div class="content">`,
              `    <p>`,
              `      <button type="button" id="rss-link-toggle">Reveal RSS link</button>`,
              `      <button type="button" id="rss-link-copy" data-rss-url="${escapeHtml(rssUrl)}">Copy RSS link</button>`,
              `    </p>`,
              `    <p id="rss-link-container" hidden>`,
              `      <a id="rss-link" href="${escapeHtml(rssPath)}" target="_blank" rel="noopener noreferrer">${escapeHtml(rssUrl)}</a>`,
              `      <br />`,
              `      Keep this link in secret! Anyone who has it can see your private messages.`,
              `    </p>`,
              `  </div>`,
              `</section>`,
            ].join("\n");
          }
        }

        pageContent = pageContent
          .replace(/\{handle\}/g, escapeHtml(requestedHandle))
          .replace(/\{messages\}/g, messagesHtml)
          .replace(/\{rssFeed\}/g, rssFeedHtml)
          .replace(/\{ownerTip\}/g, ownerTipHtml);

        const description = String(
          theme.description ?? "This guestbook has no description",
        ).trim();

        const descriptionHtml = escapeHtml(description).replace(
          /\r\n?|\n/g,
          "<br>",
        );

        pageContent = pageContent
          .replace(
            /\{description\}/g,
            description
              ? `<p id="guestbook-description">${descriptionHtml}</p>`
              : "",
          )
          .replace(
            /\{banner\}/g,
            theme.banner
              ? `<img src="/user_image/${escapeHtml(encodeURIComponent(String(theme.banner)))}" alt="" class="guestbook-banner" />`
              : "",
          );

        const link = String(theme.link ?? themeStringDefaults.link).trim();
        let linkHtml = "";

        if (link) {
          try {
            const rawUrl = /^https?:\/\//i.test(link)
              ? link
              : `https://${link}`;
            const parsedUrl = new URL(rawUrl);
            if (
              (parsedUrl.protocol === "http:" ||
                parsedUrl.protocol === "https:") &&
              parsedUrl.hostname &&
              !parsedUrl.username &&
              !parsedUrl.password
            ) {
              const safeHref = escapeHtml(parsedUrl.href);
              const safeText = escapeHtml(link);
              linkHtml = `<p><a target="_blank" rel="noopener noreferrer" href="${safeHref}">${safeText}</a></p>`;
            }
          } catch {
            linkHtml = "";
          }
        }

        pageContent = pageContent.replace(/\{link\}/g, linkHtml);
      }
    }

    if (pageContent == managePage) {
      try {
        const guestbookRow = await env.DB.prepare(
          `
            SELECT
            theme,
            bad_words
            FROM guestbooks
            WHERE handle = ?
          `,
        )
          .bind(handle)
          .first();

        if (!guestbookRow) {
          if (sessionToken) {
            await deleteSession(env, sessionToken);
          }

          return new Response(null, {
            status: 302,
            headers: {
              Location: `/login`,
              "Cache-Control": "private, no-store",
            },
          });
        }

        const theme = JSON.parse(guestbookRow.theme || "{}");
        const badWords = parseBadWords(guestbookRow?.bad_words);

        pageContent = pageContent.replace(
          /\{manageColor\(([^\)]*)\)\}/g,
          /**
           * @param {string} match
           */
          (_, match) => {
            const args = parseTemplateArgs(match);

            return manageColorComponent
              .replace(/\{name\}/g, args[0])
              .replace(/\{camelName\}/g, args[1])
              .replace(/\{label\}/g, args[2]);
          },
        );

        pageContent = pageContent.replace(
          /\{manageNumber\(([^\)]*)\)\}/g,
          /**
           * @param {string} match
           */
          (_, match) => {
            const args = parseTemplateArgs(match);

            return manageNumberComponent
              .replace(/\{name\}/g, args[0])
              .replace(/\{camelName\}/g, args[1])
              .replace(/\{label\}/g, args[2])
              .replace(/\{min\}/g, args[3])
              .replace(/\{max\}/g, args[4])
              .replace(/\{step\}/g, args[5])
              .replace(/\{value\}/g, theme[args[1]] ?? themeDefaults[args[1]])
              .replace(/\{compactClass\}/g, args[6] == "true" ? "compact" : "");
          },
        );

        pageContent = pageContent.replace(
          /\{manageString\(([^\)]*)\)\}/g,
          /**
           * @param {string} match
           */
          (_, match) => {
            const args = parseTemplateArgs(match);

            return manageStringComponent
              .replace(/\{name\}/g, args[0])
              .replace(/\{camelName\}/g, args[1])
              .replace(/\{label\}/g, args[2])
              .replace(
                /\{value\}/g,
                escapeHtml(
                  theme[args[1]] ?? themeStringDefaults[args[1]] ?? "",
                ),
              );
          },
        );

        pageContent = pageContent.replace(
          /\{manageImage\(([^\)]*)\)\}/g,
          /**
           * @param {string} match
           */
          (_, match) => {
            const args = parseTemplateArgs(match);
            const value = String(theme[args[1]] ?? "");
            const preview = value
              ? `/user_image/${encodeURIComponent(value)}`
              : "";

            return manageImageComponent
              .replace(/\{name\}/g, args[0])
              .replace(/\{camelName\}/g, args[1])
              .replace(/\{label\}/g, args[2])
              .replace(/\{value\}/g, escapeHtml(value))
              .replace(/\{preview\}/g, escapeHtml(preview))
              .replace(/\{hidden\}/g, value ? "" : "hidden");
          },
        );

        pageContent = pageContent.replace(
          /\{manageBoolean\(([^\)]*)\)\}/g,
          /**
           * @param {string} match
           */
          (_, match) => {
            const args = parseTemplateArgs(match);
            const defaultValue = themeBooleanDefaults[args[1]] ?? false;
            const value =
              typeof theme[args[1]] === "boolean"
                ? theme[args[1]]
                : defaultValue;

            return manageBooleanComponent
              .replace(/\{name\}/g, args[0])
              .replace(/\{camelName\}/g, args[1])
              .replace(/\{label\}/g, args[2])
              .replace(/\{defaultChecked\}/g, String(defaultValue))
              .replace(/\{checked\}/g, value ? "checked" : "");
          },
        );

        const badWordsHtml = badWords
          .map((word) =>
            manageBadWordComponent.replace(/\{value\}/g, escapeHtml(word)),
          )
          .join("");

        pageContent = pageContent.replace(/\{badWords\}/g, badWordsHtml);
      } catch {
        return new Response("Internal Server Error", { status: 500 });
      }
    }

    if (!pageContent) {
      pageContent = notFoundPage;
    }

    let pageHtml = layoutPage.replace("{body}", pageContent);

    if (guestbookThemeCss !== null) {
      pageHtml = pageHtml.replace(
        "</head>",
        `<style>${guestbookThemeCss}</style></head>`,
      );
    }

    pageHtml = pageHtml.replace(
      /\{guestbookButton\}/,
      handle
        ? `<a href="/b/${handle}" class="{header-link-/b/${handle}}">${handle} (You!!!)</a>`
        : '<a href="/register" class="{header-link-/register}">Sign up</a>',
    );

    pageHtml = pageHtml.replace(
      /\{loginButton\}/,
      handle ? "" : '<a href="/login" class="{header-link-/login}">Log in</a>',
    );

    pageHtml = pageHtml.replace(
      /\{manageButton\}/,
      handle
        ? '<a href="/manage" class="{header-link-/manage}">Manage</a>'
        : "",
    );

    pageHtml = pageHtml
      .replace(/\{header-link-([^}]+)\}/g, (_, match) => {
        if (match === pathname) {
          return "active";
        } else {
          return "";
        }
      })
      .replace(
        /\{logOutButton\}/g,
        authorized ? '<a href="#" id="log-out">Log out</a>' : "",
      );

    if (isIndexPage) {
      pageHtml = pageHtml.replace(/<body>/, '<body class="index">');
    }

    if (isGuestbookPage) {
      const url = new URL(request.url);
      const requestedHandle = url.pathname.split("/").filter(Boolean)[1];
      if (handle == requestedHandle) {
        pageHtml = pageHtml.replace(/<main>/, '<main data-is-owner="true">');
      } else {
        pageHtml = pageHtml.replace(/<header>[\s\S]*?<\/header>/g, "");
      }
    }

    if (isManagePage && handle) {
      pageHtml = pageHtml.replace(/<main>/, `<main data-handle="${handle}">`);
    }

    return new Response(pageHtml, {
      status: pageContent === notFoundPage ? 404 : 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
      },
    });
  },
};
