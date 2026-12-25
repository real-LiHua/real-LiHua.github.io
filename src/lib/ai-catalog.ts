import type { InstalledSkill } from "./skills";

interface Publisher {
  identifier: string;
  displayName: string;
}

interface McpServerCard {
  $schema: string;
  name: string;
  title: string;
  description: string;
  version: string;
  websiteUrl: string;
  remotes?: { type: string; url: string }[];
  packages?: Record<string, unknown>[];
  _meta: Record<string, unknown>;
}

interface McpServerDefinition {
  /** Last URN segment; catalog entry IDs are `urn:air:<site host>:mcp:<slug>`. */
  slug: string;
  displayName: string;
  description: string;
  representativeQueries: string[];
  tags: string[];
  publisher: Publisher;
  card: Omit<McpServerCard, "$schema" | "_meta">;
}

interface CatalogEntryBase {
  identifier: string;
  displayName: string;
  description: string;
  representativeQueries: readonly string[];
  tags: string[];
  updatedAt: string;
  publisher: Publisher;
}

interface McpCatalogEntry extends CatalogEntryBase {
  type: "application/mcp-server-card+json";
  data: McpServerCard;
}

interface SkillCatalogEntry extends CatalogEntryBase {
  type: "application/agent-skills+md";
  url: string;
}

export type AiCatalogEntry = McpCatalogEntry | SkillCatalogEntry;

export interface AiCatalog {
  specVersion: string;
  host: Publisher & { documentationUrl: string };
  entries: AiCatalogEntry[];
}

const DOCUMENTATION_URL = "https://github.com/real-LiHua/real-LiHua.github.io",
  HOST_DISPLAY_NAME = "李华的博客",
  MCP_SERVER_CARD_SCHEMA =
    "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
  MCP_SERVER_CARD_TYPE = "application/mcp-server-card+json",
  SKILL_TYPE = "application/agent-skills+md",
  SKILL_TAGS = ["agent-skill"],
  // These cards are operator-written snapshots: the upstream projects publish no
  // Server card, so `_meta` records where the metadata came from.
  ORIGIN_META = {
    "io.github.real-lihua.catalog/origin": {
      note: "Server card assembled by the catalog operator from this repository's .mcp.json; the upstream project publishes no card.",
      source: ".mcp.json",
    },
  },
  MCP_SERVERS: McpServerDefinition[] = [
    {
      card: {
        description: "Search and read the official Astro documentation over MCP.",
        name: "io.github.real-lihua/astro-docs-mcp",
        remotes: [{ type: "streamable-http", url: "https://mcp.docs.astro.build/mcp" }],
        title: "Astro Docs server",
        version: "1.0.0",
        websiteUrl: "https://docs.astro.build/",
      },
      description: "Search and read the official Astro documentation over MCP.",
      displayName: "Astro Docs Server",
      publisher: { displayName: "Astro", identifier: "astro.build" },
      representativeQueries: [
        "How do I configure content collections in Astro?",
        "What is the Astro view transitions API?",
        "How do I add an integration in astro.config?",
      ],
      slug: "astro-docs",
      tags: ["mcp", "astro", "docs", "search"],
    },
    {
      card: {
        description:
          "Search and fetch authoritative MDN documentation for web platform features over MCP.",
        name: "io.github.real-lihua/mdn-web-docs-mcp",
        remotes: [{ type: "streamable-http", url: "https://mcp.mdn.mozilla.net/" }],
        title: "MDN Web Docs",
        version: "0.0.1",
        websiteUrl: "https://developer.mozilla.org/",
      },
      description:
        "Search and fetch authoritative MDN documentation for web platform features over MCP.",
      displayName: "MDN Web Docs",
      publisher: { displayName: "MDN Web Docs", identifier: "mozilla.org" },
      representativeQueries: [
        "What are the CSS container query units?",
        "How does Array.prototype.toSorted work?",
        "Which browsers support the Web Share API?",
      ],
      slug: "mdn-web-docs",
      tags: ["mcp", "mdn", "web", "docs", "search"],
    },
    {
      card: {
        description:
          "Browser automation and page inspection tools from Playwright, exposed over MCP.",
        name: "io.github.real-lihua/playwright-mcp",
        packages: [
          {
            identifier: "@playwright/mcp",
            registryType: "npm",
            transport: { type: "stdio" },
            version: "0.0.85",
          },
        ],
        title: "Playwright Tools for MCP",
        version: "0.0.85",
        websiteUrl: "https://playwright.dev/",
      },
      description:
        "Browser automation and page inspection tools from Playwright, exposed over MCP.",
      displayName: "Playwright Tools for MCP",
      publisher: { displayName: "Microsoft", identifier: "microsoft.com" },
      representativeQueries: [
        "Open example.com and take a screenshot",
        "How do I test a login form with Playwright MCP?",
        "Emulate a mobile viewport in the browser",
      ],
      slug: "playwright",
      tags: ["mcp", "playwright", "browser", "automation"],
    },
    {
      card: {
        description: "Browse registries, search components, and add shadcn/ui components over MCP.",
        name: "io.github.real-lihua/shadcn-mcp",
        packages: [
          {
            identifier: "shadcn",
            packageArguments: [{ type: "positional", value: "mcp" }],
            registryType: "npm",
            transport: { type: "stdio" },
            version: "4.23.0",
          },
        ],
        title: "shadcn",
        version: "4.23.0",
        websiteUrl: "https://ui.shadcn.com/",
      },
      description: "Browse registries, search components, and add shadcn/ui components over MCP.",
      displayName: "shadcn",
      publisher: { displayName: "shadcn", identifier: "ui.shadcn.com" },
      representativeQueries: [
        "Add a dialog component to my project",
        "Search the shadcn registry for a data table",
        "How do I install a shadcn block?",
      ],
      slug: "shadcn",
      tags: ["mcp", "shadcn", "ui", "components", "registry"],
    },
  ];

/**
 * Build the ARD catalog for the domain the site is served from.
 *
 * Identifiers, host identity, and the catalog URL all derive from `site`, so a mirror deployed
 * under another domain (e.g. `SITE_URL`) publishes its own catalog instead of claiming the GitHub
 * Pages namespace.
 *
 * @param {URL} site - The site URL the catalog is served from.
 * @param {string} updatedAt - The ISO timestamp when the catalog was last updated.
 * @param {readonly InstalledSkill[]} skills - The installed skills to include in the catalog.
 * @returns {AiCatalog} The ARD catalog object.
 */
export function buildAiCatalog(
  site: URL,
  updatedAt: string,
  skills: readonly InstalledSkill[],
): AiCatalog {
  const host = site.hostname;

  return {
    entries: [
      ...MCP_SERVERS.map((server): AiCatalogEntry => ({
        data: {
          $schema: MCP_SERVER_CARD_SCHEMA,
          ...server.card,
          _meta: ORIGIN_META,
        },
        description: server.description,
        displayName: server.displayName,
        identifier: `urn:air:${host}:mcp:${server.slug}`,
        publisher: server.publisher,
        representativeQueries: server.representativeQueries,
        tags: server.tags,
        type: MCP_SERVER_CARD_TYPE,
        updatedAt,
      })),
      ...skills.map((skill): AiCatalogEntry => ({
        description: skill.description,
        displayName: skill.displayName,
        identifier: `urn:air:${host}:skill:${skill.name}`,
        publisher: skill.publisher,
        representativeQueries: skill.representativeQueries,
        tags: SKILL_TAGS,
        type: SKILL_TYPE,
        updatedAt,
        url: skill.url,
      })),
    ],
    host: {
      displayName: HOST_DISPLAY_NAME,
      documentationUrl: DOCUMENTATION_URL,
      identifier: host,
    },
    specVersion: "1.0",
  };
}
