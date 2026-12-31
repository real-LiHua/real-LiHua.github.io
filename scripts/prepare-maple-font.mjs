import * as io from "@actions/io";
import * as tc from "@actions/tool-cache";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const releaseBaseUrl = "https://api.github.com/repos/subframe7536/maple-font/releases";
const releaseDownloadBaseUrl = "https://github.com/subframe7536/maple-font/releases/download";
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

const validateArchiveAssets = (release) => {
  const { assets } = release,
    archiveAsset = assets.find(({ name }) => name === archiveName),
    checksumAsset = assets.find(({ name }) => name === checksumName);
  if (!archiveAsset?.browser_download_url || !checksumAsset?.browser_download_url) {
    throw new Error(`Release ${release.tag_name} is missing ${archiveName} or ${checksumName}`);
  }
  return { archive: archiveAsset, checksum: checksumAsset };
};

const digestHash = (digest) => {
  const match = typeof digest === "string" ? digest.match(/^sha256:([a-f\d]{64})$/iu) : null;
  return match ? match[1].toLowerCase() : undefined;
};

const releaseByTag = async ({ fetchImpl, githubToken, releaseTag }) => {
  const response = await request(
    fetchImpl,
    `${releaseBaseUrl}/tags/${encodeURIComponent(releaseTag)}`,
    { accept: "application/vnd.github+json", githubToken },
  );
  const release = await response.json();
  if (isInvalidRelease(release) || release.tag_name !== releaseTag) {
    throw new Error(`Could not resolve Maple Font release ${releaseTag}`);
  }
  return release;
};

const resolveFontAssets = async ({ fetchImpl, releaseTag, githubToken }) => {
  if (releaseTag) {
    // The workflow resolves a stable release tag via authenticated `github-script` first.
    // Download assets straight from github.com so a shared runner IP's unauthenticated
    // `api.github.com` rate limit (60 requests/hour) cannot fail the build.
    assertValidTag(releaseTag);
    const downloadBaseUrl = `${releaseDownloadBaseUrl}/${encodeURIComponent(releaseTag)}`;
    return {
      archiveUrl: `${downloadBaseUrl}/${archiveName}`,
      checksumUrl: `${downloadBaseUrl}/${checksumName}`,
      expectedHash: undefined,
      releaseTag,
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
    archiveUrl: archive.browser_download_url,
    checksumUrl: checksum.browser_download_url,
    expectedHash: digestHash(archive.digest),
    releaseTag: release.tag_name,
    tag: release.tag_name,
  };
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
  githubToken = process.env.GITHUB_TOKEN,
  fetchImpl = globalThis.fetch,
  extractArchive = extractMapleFont,
} = {}) {
  if (!isGitHubActions) {
    return { status: "skipped" };
  }

  const resolved = await resolveFontAssets({
    fetchImpl,
    githubToken,
    releaseTag,
  });
  const { tag, archiveUrl, checksumUrl, releaseTag: resolvedTag } = resolved;
  let { expectedHash } = resolved;

  if (!expectedHash) {
    try {
      const checksumResponse = await request(fetchImpl, checksumUrl, { accept: "text/plain" });
      expectedHash = parseChecksum(await checksumResponse.text());
    } catch (error) {
      const missingChecksum = error instanceof Error && /Font release request failed \(404\):/u.test(error.message);
      if (!missingChecksum) {
        throw error;
      }
      const release = await releaseByTag({ fetchImpl, githubToken, releaseTag: resolvedTag });
      const archive = release.assets?.find(({ name }) => name === archiveName);
      if (!archive?.browser_download_url) {
        throw new Error(`Release ${tag} is missing ${archiveName}`, { cause: error });
      }
      expectedHash = digestHash(archive.digest);
      if (!expectedHash) {
        throw new Error(`Release ${tag} is missing ${checksumName} and a SHA-256 asset digest`, {
          cause: error,
        });
      }
    }
  }

  const releaseCacheDir = path.join(cacheDir, tag);
  const cachedArchive = path.join(releaseCacheDir, archiveName);
  await io.mkdirP(releaseCacheDir);

  const cached = await downloadArchiveIfNeeded(fetchImpl, archiveUrl, cachedArchive);

  const actualHash = await hashFile(cachedArchive);
  if (actualHash !== expectedHash) {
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
