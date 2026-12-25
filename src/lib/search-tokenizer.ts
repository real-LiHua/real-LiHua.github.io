import { createTokenizer } from "@orama/tokenizers/mandarin";
import { stopwords as mandarinStopwords } from "@orama/stopwords/mandarin";

const stopWordSet = new Set(mandarinStopwords);

const EMPTY_LENGTH = 0;

export function createSearchTokenizer(): ReturnType<typeof createTokenizer> & {
  stopWords: string[];
  tokenize: (raw: string, language?: string, prop?: string) => string[];
} {
  const tokenizer = createTokenizer();

  return {
    ...tokenizer,
    stopWords: mandarinStopwords,
    // Orama calls this with (raw, language, prop, withCache); the extra
    // Argument is intentionally not declared here.
    tokenize(raw: string, language?: string, prop?: string): string[] {
      const tokens = tokenizer.tokenize(raw, language, prop);

      // Keep particles in the index so a query made only of stop words can
      // Still match. Only strip them from queries that contain stronger terms.
      if (prop !== undefined) {
        return tokens;
      }

      const filtered = tokens.filter((token) => !stopWordSet.has(token));
      if (filtered.length === EMPTY_LENGTH) {
        return tokens;
      }
      return filtered;
    },
  };
}
