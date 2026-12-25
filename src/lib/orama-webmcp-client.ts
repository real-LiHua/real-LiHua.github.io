import { createSearchTokenizer } from "./search-tokenizer";
import { create as oramaCreate } from "@orama/orama-real";

export {
  AnswerSession,
  count,
  deletePin,
  getAllPins,
  getByID,
  getPin,
  insert,
  insertMultiple,
  insertPin,
  load,
  remove,
  removeMultiple,
  save,
  search,
  searchVector,
  update,
  updateMultiple,
  updatePin,
  upsert,
  upsertMultiple,
} from "@orama/orama-real";
export type { RawData } from "@orama/orama-real";

/**
 * Client-side Orama entry used by the WebMCP client.
 *
 * `astro-webmcp` loads the serialized index with a default English tokenizer, which cannot segment
 * Mandarin queries. Inject the same tokenizer that built the index so agent searches match the
 * site's own search results.
 *
 * @param {Parameters<typeof oramaCreate>[0]} options - Orama create options.
 * @returns {ReturnType<typeof oramaCreate>} An Orama database instance.
 */
export function create(options: Parameters<typeof oramaCreate>[0]): ReturnType<typeof oramaCreate> {
  return oramaCreate({
    ...options,
    components: options.components ?? { tokenizer: createSearchTokenizer() },
  });
}
