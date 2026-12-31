import * as io from "@actions/io";
import * as tc from "@actions/tool-cache";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const releaseBaseUrl = "https://api.github.com/repos/subframe7536/maple-font/releases";
const releasePageBaseUrl = "https://github.com/subframe7536/maple-font/releases";
const releaseDownloadBaseUrl = `${releasePageBaseUrl}/download`;
const archiveName = "MapleMonoNormal-NF-CN.zip";
const checksumName = "MapleMonoNormal-NF-CN.sha256";

async function hashFile(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

function parseChecksum(text) {
  const line = text.trim().split(/\r?\n/u).find(Boolean);
  const match = line?.match(/^(?<hash>[a-f\d]{64})(?:\s+\*?(?<name>.+))?$/iu);
  if (!match) {
    throw new Error(`Invalid SHA-256 checksum file for ${archiveName}`);
  }
  const groups = match.groups ?? {};
  if (groups.name && path.basename(groups.name.trim()) !== archiveName) {
    throw new Error(`Checksum file does not name ${archiveName}`);
  }
  return (groups.hash ?? "").toLowerCase();
}

async function request(fetchImpl, url, { accept, githubToken } = {}) {
  const headers = {
    accept,
    "user-agent": "Mozilla/5.0",
  };
  if (githubToken && url.startsWith("https://api.github.com/")) {
    headers.authorization = `Bearer ${githubToken}`;
  }
  const response = await fetchImpl(url, { headers });
  if (!response.ok) {
    throw new Error(`Font release request failed (${response.status}): ${url}`);
  }
  return response;
}

export function selectFontEntry(files) {
  const matches = files.filter((entry) =>
    /(?:^|\/)MapleMonoNormal-NF-CN[^/]*\.(?:ttf|otf)$/iu.test(entry),
  );
  return (
    matches.find((entry) => /-Regular\.ttf$/iu.test(entry)) ??
    matches.find((entry) => /-Regular\.otf$/iu.test(entry)) ??
    matches[0]
  );
}

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const filePath = path.join(directory, entry.name);
      return entry.isDirectory() ? listFiles(filePath) : [filePath];
    }),
  );
  return files.flat();
}

export async function extractMapleFont(
  archivePath,
  outputDir,
  { extractZip = tc.extractZip } = {},
) {
  // @actions/tool-cache's extractZip runs unzip from a temporary directory, so a
  // Relative archive path would not resolve there.
  const extractedDir = await extractZip(path.resolve(archivePath));
  try {
    const files = (await listFiles(extractedDir)).map((file) => path.relative(extractedDir, file));
    const fontPath = selectFontEntry(files);
    if (!fontPath) {
      throw new Error("The verified font archive contains no MapleMonoNormal-NF-CN TTF or OTF");
    }

    await io.rmRF(outputDir);
    await io.mkdirP(outputDir);
    await io.cp(path.join(extractedDir, fontPath), path.join(outputDir, path.basename(fontPath)));
  } finally {
    await io.rmRF(extractedDir);
  }
}

const isInvalidRelease = (release) => Boolean(!release.tag_name || release.prerelease);

const assertValidTag = (tag) => {
  if (!/^[\w.-]+$/u.test(tag)) {
    throw new Error(`Unexpected Maple Font release tag: ${tag}`);
  }
};

const parseSha256Digest = (value) => {
  const match =
    typeof value === "string" ? value.trim().match(/^(?:sha256:)?(?<hash>[a-f\d]{64})$/iu) : null;
  if (!match?.groups?.hash) {
    throw new Error(`Invalid SHA-256 digest for ${archiveName}`);
  }
  return match.groups.hash.toLowerCase();
};

const validateArchiveAssets = (release) => {
  const archiveAsset = release.assets?.find(({ name }) => name === archiveName),
    checksumAsset = release.assets?.find(({ name }) => name === checksumName);
  if (!archiveAsset?.browser_download_url) {
    throw new Error(`Release ${release.tag_name} is missing ${archiveName}`);
  }
  return { archive: archiveAsset, checksum: checksumAsset };
};

const resolveFontAssets = async ({ fetchImpl, releaseTag, githubToken }) => {
  if (releaseTag) {
    // The workflow resolves the release tag via authenticated `github-script`.
    // Download from github.com so shared-IP REST API rate limits cannot fail the build.
    assertValidTag(releaseTag);
    const downloadBaseUrl = `${releaseDownloadBaseUrl}/${encodeURIComponent(releaseTag)}`;
    return {
      archiveUrl: `${downloadBaseUrl}/${archiveName}`,
      checksumUrl: `${downloadBaseUrl}/${checksumName}`,
      tag: releaseTag,
    };
  }

  const releaseResponse = await request(fetchImpl, `${releaseBaseUrl}/latest`, {
    accept: "application/vnd.github+json",
    githubToken,
  });
  const release = await releaseResponse.json();
  if (isInvalidRelease(release)) {
    throw new Error("Could not resolve a stable Maple Font release");
  }
  assertValidTag(release.tag_name);
  const { archive, checksum } = validateArchiveAssets(release);
  return {
    archiveDigest: archive.digest,
    archiveUrl: archive.browser_download_url,
    checksumUrl: checksum?.browser_download_url,
    tag: release.tag_name,
  };
};

const findExpandedAssetsDigest = (html) => {
  const items = String(html).match(/<li\b[^>]*>[\s\S]*?<\/li>/giu) ?? [],
    targetItemPattern = new RegExp(`>${archiveName.replaceAll(".", "\\.")}<`, "u");
  return items
    .filter((item) => targetItemPattern.test(item))
    .map((item) => /sha256:(?<hash>[a-f\d]{64})/iu.exec(item)?.groups?.hash)
    .find((hash) => typeof hash === "string");
};

const fetchExpandedAssetsDigest = async (fetchImpl, tag) => {
  try {
    const response = await request(
      fetchImpl,
      `${releasePageBaseUrl}/expanded_assets/${encodeURIComponent(tag)}`,
      { accept: "text/html" },
    );
    const hash = findExpandedAssetsDigest(await response.text());
    return hash ? parseSha256Digest(hash) : undefined;
  } catch {
    return undefined;
  }
};

const resolveExpectedHash = async ({
  archiveDigest,
  checksumUrl,
  expectedHash,
  fetchImpl,
  githubToken,
  tag,
}) => {
  if (expectedHash) {
    return parseSha256Digest(expectedHash);
  }
  if (archiveDigest) {
    return parseSha256Digest(archiveDigest);
  }
  if (checksumUrl) {
    const checksumResponse = await fetchImpl(checksumUrl, {
      headers: { accept: "text/plain", "user-agent": "Mozilla/5.0" },
    });
    if (checksumResponse.ok) {
      return parseChecksum(await checksumResponse.text());
    }
  }

  // Maple Font v8+ omits `.sha256`; GitHub's release asset listing on github.com publishes
  // per-asset SHA-256 digests without the shared-IP api.github.com rate limit.
  const listingHash = await fetchExpandedAssetsDigest(fetchImpl, tag);
  if (listingHash) {
    return listingHash;
  }

  // Last resort: the release asset `digest` from the GitHub REST API.
  const releaseResponse = await request(
    fetchImpl,
    `${releaseBaseUrl}/tags/${encodeURIComponent(tag)}`,
    { accept: "application/vnd.github+json", githubToken },
  );
  const release = await releaseResponse.json();
  const { archive } = validateArchiveAssets(release);
  if (!archive.digest) {
    throw new Error(`Release ${tag} does not publish a SHA-256 digest for ${archiveName}`);
  }
  return parseSha256Digest(archive.digest);
};

async function pathExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

const downloadArchiveIfNeeded = async (fetchImpl, archiveUrl, cachedArchive) => {
  if (await pathExists(cachedArchive)) {
    return true;
  }

  const archiveResponse = await request(fetchImpl, archiveUrl, {
    accept: "application/octet-stream",
  });
  const temporaryArchive = `${cachedArchive}.tmp-${process.pid}`;
  try {
    if (!archiveResponse.body) {
      throw new Error("Font archive response was empty for release");
    }
    await pipeline(archiveResponse.body, createWriteStream(temporaryArchive, { flags: "wx" }));
    await io.mv(temporaryArchive, cachedArchive);
  } catch (error) {
    await io.rmRF(temporaryArchive);
    throw error;
  }
  return false;
};

export async function prepareMapleFont({
  isGitHubActions = process.env.GITHUB_ACTIONS === "true",
  cacheDir = ".cache/maple-font",
  outputDir = path.join(cacheDir, "input"),
  releaseTag = process.env.MAPLE_FONT_RELEASE_TAG,
  expectedHash = process.env.MAPLE_FONT_SHA256,
  githubToken = process.env.GITHUB_TOKEN,
  fetchImpl = globalThis.fetch,
  extractArchive = extractMapleFont,
} = {}) {
  if (!isGitHubActions) {
    return { status: "skipped" };
  }

  const { tag, archiveUrl, archiveDigest, checksumUrl } = await resolveFontAssets({
    fetchImpl,
    githubToken,
    releaseTag,
  });

  const expected = await resolveExpectedHash({
    archiveDigest,
    checksumUrl,
    expectedHash,
    fetchImpl,
    githubToken,
    tag,
  });
  const releaseCacheDir = path.join(cacheDir, tag);
  const cachedArchive = path.join(releaseCacheDir, archiveName);
  await io.mkdirP(releaseCacheDir);

  const cached = await downloadArchiveIfNeeded(fetchImpl, archiveUrl, cachedArchive);

  const actualHash = await hashFile(cachedArchive);
  if (actualHash !== expected) {
    throw new Error(`SHA-256 checksum mismatch for ${archiveName} in release ${tag}`);
  }

  await extractArchive(cachedArchive, outputDir);
  return {
    archivePath: cachedArchive,
    cached,
    outputDir,
    status: "prepared",
    tag,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await prepareMapleFont();
  process.stdout.write(
    `${
      result.status === "skipped"
        ? "Maple font download skipped outside GitHub Actions."
        : `Prepared verified Maple Font ${result.tag}.`
    }\n`,
  );
}
