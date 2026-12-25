"use strict";

/**
 * Dependencies that parse data from a source that can be untrusted: one list for each kind and ecosystem. The
 * dependency-parser step (cross-unit.cjs --dep-parsers) and advise.cjs read it. The names are as the lockfiles name
 * them (deps/scan-deps.cjs). A Go entry is a module path: it also matches each module below it (`.../v2`).
 */

const PARSERS = Object.freeze([
  ["mail and MIME", {
    cargo: ["mailparse", "mail-parser"],
    go: ["github.com/emersion/go-message", "github.com/jhillyerd/enmime", "github.com/emersion/go-imap", "github.com/emersion/go-smtp"],
    hex: ["mail"],
    maven: ["com.sun.mail:jakarta.mail", "org.eclipse.angus:angus-mail", "com.sun.mail:javax.mail"],
    npm: ["mailparser", "postal-mime", "mailsplit", "libmime", "emailjs-mime-parser", "mimetext", "eml-parser"],
    nuget: ["MimeKit"],
    packagist: ["php-mime-mail-parser/php-mime-mail-parser", "zbateson/mail-mime-parser", "symfony/mime"],
    pub: ["mime"],
    pypi: ["flanker", "mail-parser", "eml-parser"],
    rubygems: ["mail"],
  }],
  ["XML", {
    cargo: ["quick-xml", "xml-rs", "roxmltree", "xmltree"],
    go: ["github.com/beevik/etree", "github.com/antchfx/xmlquery", "github.com/russellhaering/goxmldsig", "github.com/crewjam/saml"],
    hex: ["sweet_xml", "saxy", "samly"],
    maven: ["org.dom4j:dom4j", "xerces:xercesImpl", "com.fasterxml.jackson.dataformat:jackson-dataformat-xml", "org.opensaml:opensaml-core"],
    npm: ["xml2js", "fast-xml-parser", "@xmldom/xmldom", "xmldom", "sax", "libxmljs", "libxmljs2", "xml-crypto", "txml", "xpath", "xml-js"],
    nuget: ["System.Security.Cryptography.Xml"],
    packagist: ["onelogin/php-saml", "sabre/xml"],
    pub: ["xml"],
    pypi: ["lxml", "xmltodict", "defusedxml", "python3-saml", "xmlsec"],
    rubygems: ["nokogiri", "rexml", "ox", "ruby-saml"],
  }],
  ["HTML and Markdown", {
    cargo: ["html5ever", "scraper", "ammonia", "pulldown-cmark", "comrak"],
    go: ["golang.org/x/net", "github.com/PuerkitoBio/goquery", "github.com/microcosm-cc/bluemonday", "github.com/yuin/goldmark", "github.com/gomarkdown/markdown"],
    hex: ["floki", "earmark", "html_sanitize_ex"],
    maven: ["org.jsoup:jsoup", "org.owasp.antisamy:antisamy", "org.commonmark:commonmark"],
    npm: ["htmlparser2", "parse5", "cheerio", "jsdom", "linkedom", "node-html-parser", "sanitize-html", "dompurify", "isomorphic-dompurify", "marked", "markdown-it", "turndown", "remark-parse", "micromark"],
    nuget: ["HtmlAgilityPack", "AngleSharp", "HtmlSanitizer", "Markdig"],
    packagist: ["ezyang/htmlpurifier", "league/commonmark", "erusev/parsedown", "masterminds/html5"],
    pub: ["html", "markdown"],
    pypi: ["beautifulsoup4", "html5lib", "bleach", "markdown", "mistune", "nh3"],
    rubygems: ["loofah", "sanitize", "kramdown", "redcarpet", "commonmarker"],
  }],
  ["YAML", {
    cargo: ["serde_yaml", "yaml-rust", "yaml-rust2"], go: ["gopkg.in/yaml.v2", "gopkg.in/yaml.v3", "sigs.k8s.io/yaml", "github.com/goccy/go-yaml", "go.yaml.in/yaml"], hex: ["yaml_elixir", "yamerl"], maven: ["org.yaml:snakeyaml", "com.fasterxml.jackson.dataformat:jackson-dataformat-yaml"], npm: ["js-yaml", "yaml"], nuget: ["YamlDotNet"], packagist: ["symfony/yaml"], pub: ["yaml"], pypi: ["pyyaml", "ruamel.yaml"], rubygems: ["psych"],
  }],
  ["JSON5, TOML, and other config formats", {
    cargo: ["toml", "json5"],
    go: ["github.com/BurntSushi/toml", "github.com/pelletier/go-toml", "github.com/tidwall/gjson", "github.com/buger/jsonparser", "github.com/valyala/fastjson"],
    hex: ["toml"],
    maven: ["com.fasterxml.jackson.core:jackson-databind", "com.google.code.gson:gson"],
    npm: ["json5", "@iarna/toml", "toml", "smol-toml", "hjson", "jsonc-parser", "ini"],
    nuget: ["Newtonsoft.Json"],
    pypi: ["toml", "tomli", "json5"],
    rubygems: ["toml-rb"],
  }],
  ["image", {
    cargo: ["image", "png", "jpeg-decoder", "kamadak-exif"],
    go: ["golang.org/x/image", "github.com/disintegration/imaging", "github.com/rwcarlsen/goexif"],
    maven: ["com.twelvemonkeys.imageio:imageio-core", "com.drewnoakes:metadata-extractor"],
    npm: ["sharp", "jimp", "image-size", "exifr", "pngjs", "jpeg-js", "exif-parser", "probe-image-size"],
    nuget: ["SixLabors.ImageSharp", "Magick.NET-Q16-AnyCPU"],
    packagist: ["intervention/image"],
    pub: ["image"],
    pypi: ["pillow", "imageio", "wand"],
    rubygems: ["mini_magick", "rmagick", "image_processing"],
  }],
  ["archive and compression", {
    cargo: ["zip", "tar", "flate2", "zstd", "xz2"],
    go: ["github.com/mholt/archiver", "github.com/klauspost/compress", "github.com/ulikunitz/xz", "github.com/nwaples/rardecode", "github.com/mholt/archives"],
    maven: ["org.apache.commons:commons-compress", "net.lingala.zip4j:zip4j"],
    npm: ["tar", "tar-stream", "tar-fs", "adm-zip", "yauzl", "unzipper", "jszip", "decompress", "node-stream-zip", "extract-zip", "fflate", "pako"],
    nuget: ["SharpZipLib", "SharpCompress"],
    pub: ["archive"],
    pypi: ["py7zr", "rarfile", "zipfile36"],
    rubygems: ["rubyzip", "minitar"],
  }],
  ["PDF and documents", {
    cargo: ["lopdf", "pdf", "calamine"], go: ["github.com/ledongthuc/pdf", "github.com/pdfcpu/pdfcpu", "github.com/xuri/excelize"], maven: ["org.apache.pdfbox:pdfbox", "org.apache.tika:tika-core", "org.apache.poi:poi"], npm: ["pdfjs-dist", "pdf-parse", "pdf-lib", "mammoth", "xlsx", "exceljs"], nuget: ["PdfPig", "itext7"], packagist: ["smalot/pdfparser", "phpoffice/phpspreadsheet"], pypi: ["pypdf", "pypdf2", "pdfminer.six", "pymupdf", "openpyxl", "python-docx"], rubygems: ["pdf-reader", "roo"],
  }],
  ["regular expression engines", {
    cargo: ["regex", "fancy-regex", "onig"], go: ["github.com/dlclark/regexp2", "github.com/wasilibs/go-re2"], npm: ["re2", "xregexp"], pypi: ["regex", "google-re2"], rubygems: ["re2"],
  }],
  ["URL, path, and request parsers", {
    cargo: ["url", "httparse", "http", "hyper", "matchit", "multer", "cookie"],
    go: ["github.com/caddyserver/caddy", "github.com/gorilla/mux", "github.com/go-chi/chi", "github.com/julienschmidt/httprouter", "github.com/gorilla/schema", "github.com/labstack/echo", "github.com/gin-gonic/gin", "github.com/gofiber/fiber", "github.com/valyala/fasthttp"],
    hex: ["plug"],
    npm: ["url-parse", "whatwg-url", "qs", "query-string", "path-to-regexp", "ipaddr.js", "ip", "tough-cookie", "cookie", "content-disposition", "content-type", "busboy", "formidable", "multer", "uri-js", "tldts", "psl", "ua-parser-js", "find-my-way", "router"],
    packagist: ["guzzlehttp/psr7", "symfony/http-foundation", "league/uri"],
    pypi: ["urllib3", "yarl", "furl", "python-multipart", "multipart", "werkzeug", "starlette"],
    rubygems: ["addressable", "rack", "multipart-post"],
  }],
  ["protocol and token decoders", {
    cargo: ["prost", "rmp-serde", "ciborium", "serde_cbor", "tungstenite", "jsonwebtoken", "async-graphql", "der", "asn1-rs"],
    go: ["github.com/gorilla/websocket", "nhooyr.io/websocket", "github.com/coder/websocket", "google.golang.org/protobuf", "github.com/golang/protobuf", "github.com/vmihailenco/msgpack", "github.com/fxamacker/cbor", "go.mongodb.org/mongo-driver", "github.com/go-jose/go-jose", "github.com/golang-jwt/jwt", "github.com/lestrrat-go/jwx", "github.com/graph-gophers/graphql-go", "github.com/99designs/gqlgen", "github.com/miekg/dns"],
    hex: ["joken", "msgpax", "protobuf", "absinthe"],
    maven: ["com.google.protobuf:protobuf-java", "com.nimbusds:nimbus-jose-jwt", "io.jsonwebtoken:jjwt-api", "org.bouncycastle:bcprov-jdk18on"],
    npm: ["ws", "protobufjs", "msgpackr", "@msgpack/msgpack", "cbor", "cbor-x", "bson", "avsc", "graphql", "jsonwebtoken", "jose", "jwt-decode", "csv-parse", "papaparse", "fast-csv", "asn1.js", "node-forge"],
    nuget: ["System.IdentityModel.Tokens.Jwt", "Google.Protobuf", "MessagePack", "GraphQL"],
    packagist: ["firebase/php-jwt", "lcobucci/jwt", "webonyx/graphql-php"],
    pub: ["protobuf", "dart_jsonwebtoken", "csv"],
    pypi: ["msgpack", "protobuf", "cbor2", "pyjwt", "python-jose", "graphql-core", "asn1crypto", "dnspython"],
    rubygems: ["msgpack", "google-protobuf", "jwt", "graphql"],
  }],
]),

// The name that the code imports, where it is not the name of the package.
 IMPORT_NAMES = Object.freeze({
  pypi: { beautifulsoup4: "bs4", dnspython: "dns", "eml-parser": "eml_parser", "google-re2": "re2", "graphql-core": "graphql", "mail-parser": "mailparser", "pdfminer.six": "pdfminer", pillow: "PIL", protobuf: "google.protobuf", pyjwt: "jwt", pymupdf: "fitz", pypdf2: "PyPDF2", "python-docx": "docx", "python-jose": "jose", "python-multipart": "multipart", "python3-saml": "onelogin", pyyaml: "yaml", "ruamel.yaml": "ruamel.yaml" },
}),

// One map for each ecosystem: lower-case name -> kind.
 BY_ECOSYSTEM = new Map();
for (const [kind, lists] of PARSERS) {for (const [ecosystem, names] of Object.entries(lists)) {
  if (!BY_ECOSYSTEM.has(ecosystem)) {BY_ECOSYSTEM.set(ecosystem, new Map());}
  for (const name of names) {BY_ECOSYSTEM.get(ecosystem).set(name.toLowerCase(), kind);}
}}

/** The kind of parser that a locked package is, or null. A Go module matches an entry and each module below it. */
function parserKind(ecosystem, name) {
  const map = BY_ECOSYSTEM.get(ecosystem);
  if (!map || typeof name !== "string") {return null;}
  const key = name.toLowerCase();
  if (map.has(key)) {return map.get(key);}
  if (ecosystem === "go") {for (const [entry, kind] of map) {if (key.startsWith(`${entry}/`)) return kind;}}
  return null;
}

/** The module name that source code imports for a package: the name of IMPORT_NAMES, else the package name with `_` for `-`. */
function importName(ecosystem, name) {
  const map = IMPORT_NAMES[ecosystem] || {};
  return map[String(name).toLowerCase()] || String(name).replaceAll('-', "_");
}

module.exports = { IMPORT_NAMES, PARSERS, importName, parserKind };
