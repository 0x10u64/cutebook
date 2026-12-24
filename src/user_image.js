import { GetObjectCommand } from "@aws-sdk/client-s3";
import { makeS3 } from "./utils.js";

/**
 * @param {Request} request
 * @param {any} env
 */
export default async (request, env) => {
  if (request.method !== "GET") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "GET" },
    });
  }

  const pathSegments = new URL(request.url).pathname.split("/");
  if (pathSegments.length !== 3) {
    return new Response("Not Found", { status: 404 });
  }

  let fileName;
  try {
    fileName = decodeURIComponent(pathSegments[2]);
  } catch {
    return new Response("Not Found", { status: 404 });
  }

  if (!fileName || fileName.includes("/") || fileName.includes("..")) {
    return new Response("Not Found", { status: 404 });
  }

  try {
    const s3Object = await makeS3(env).send(
      new GetObjectCommand({ Bucket: "cutebook", Key: fileName }),
    );

    if (s3Object.Body === undefined) {
      return new Response("Internal Server Error", { status: 500 });
    }

    return new Response(s3Object.Body.transformToWebStream(), {
      headers: {
        "Content-Type": s3Object.ContentType ?? "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "NoSuchKey") {
      return new Response("Not Found", { status: 404 });
    }

    return new Response("Internal Server Error", { status: 500 });
  }
};
