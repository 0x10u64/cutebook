import {
  ensureTables,
  verifyPassword,
  getGuestbook,
  deleteSession,
} from "../utils.js";

/**
 * @param {Request} request
 * @param {any} env
 */
export default async (request, env) => {
  await ensureTables(env);

  if (request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const { handle, password } = body;

    if (!handle || !password) {
      return Response.json(
        { error: "Missing handle or password" },
        { status: 400 },
      );
    }

    const guestbook = await getGuestbook(
      env,
      handle,
      "handle, password_hash",
    );

    if (!guestbook) {
      return Response.json({ error: "Guestbook not found" }, { status: 404 });
    }

    if (!(await verifyPassword(password, guestbook.password_hash))) {
      return Response.json({ error: "Invalid password" }, { status: 401 });
    }

    const token = crypto.randomUUID();
    const now = new Date().toISOString();
    await env.DB.prepare(
      `
        INSERT INTO sessions (
          token,
          handle,
          created_at,
          last_accessed_at
        )
        VALUES (?, ?, ?, ?)
      `,
    )
      .bind(token, handle, now, now)
      .run();

    const response = Response.json({ created: true }, { status: 201 });
    response.headers.append(
      "Set-Cookie",
      `cutebook_session=${encodeURIComponent(token)}; Path=/; Max-Age=${3 * 24 * 60 * 60}; HttpOnly; Secure; SameSite=Strict`,
    );
    return response;
  }

  if (request.method === "DELETE") {
    const cookieHeader = request.headers.get("cookie");
    const token = cookieHeader?.match(/cutebook_session=([^;]*)/)?.[1];

    if (!token) {
      return Response.json({ error: "Missing session token" }, { status: 400 });
    }

    await deleteSession(env, decodeURIComponent(token));

    const response = Response.json({ deleted: true });
    response.headers.append(
      "Set-Cookie",
      "cutebook_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
    );
    return response;
  }

  return new Response("Method Not Allowed", { status: 405 });
};
