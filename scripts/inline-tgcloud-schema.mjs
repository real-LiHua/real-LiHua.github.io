// Tgcloud's `POST /migrate` compiles tgcloud/schema.js under the canonical name `schema`.
// Relative imports from schema.js to hashed `lib/` chunks fail with "Cannot find module by name".
// Inline the shared schema chunk so schema.js only imports `sdk/db`, while other modules share it.
const RE_EXPORT = /^export\{(?<specifiers>[^}]+)\}from"(?<path>\.\/lib\/schema-[^"]+\.js)";\s*$/u;
const EXPORTS = /export\{(?<specifiers>[^}]*)\};?\s*$/u;

export function inlineTgcloudSchemaPlugin() {
  return {
    generateBundle(_options, bundle) {
      const schema = bundle["schema.js"];
      if (schema?.type !== "chunk" || typeof schema.code !== "string") {
        return;
      }
      const reExport = RE_EXPORT.exec(schema.code);
      if (!reExport) {
        return;
      }
      const chunk = bundle[reExport.groups.path.slice(2)];
      if (chunk?.type !== "chunk" || typeof chunk.code !== "string") {
        return;
      }

      const chunkExports = new Map();
      const exportedChunk = EXPORTS.exec(chunk.code)?.groups?.specifiers ?? "";
      for (const part of exportedChunk.split(",").filter(Boolean)) {
        const [local, exported] = part.split(" as ");
        chunkExports.set(exported ?? local, local);
      }
      const publicExports = reExport.groups.specifiers.split(",").map((part) => {
        const [imported, exported] = part.split(" as ");
        const local = chunkExports.get(imported);
        if (!local) {
          throw new Error(`Missing schema export ${imported} in ${reExport.groups.path}`);
        }
        return `${local} as ${exported ?? imported}`;
      });

      schema.code = `${chunk.code.replace(EXPORTS, "")}export{${publicExports.join(",")}};\n`;
    },
    name: "inline-tgcloud-schema",
  };
}
