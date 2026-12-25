import type { APIRoute } from "astro";
import { getCollection } from "astro:content";

import { buildSearchIndex } from "../lib/search";

export const prerender = true;

export const GET: APIRoute = async () => {
  const index = await buildSearchIndex(await getCollection("posts"));

  return Response.json(index);
};
