import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { extractMapleFont, prepareMapleFont, selectFontEntry } from "./prepare-maple-font.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import { test } from "vite-plus/test";
import { tmpdir } from "node:os";

const archive = Buffer.from("verified font archive"),
  archiveHash = createHash("sha256").update(archive).digest("hex"),
  checksum = "MapleMonoNormal-NF-CN.zip",
  release = {
    assets: [
      { browser_download_url: "https://example.test/font.zip", name: checksum },
      {
        browser_download_url: "https://example.test/font.sha256",
        name: "MapleMonoNormal-NF-CN.sha256",
      },
    ],
    prerelease: false,
    tag_name: "v7.9",
  };

/**
 * @param {{ checksumValue?: string, onArchive?: () => void }} [options] - Fetch factory options.
 * @returns {(url: string) => Response} - A fetch implementation.
 */
function createFetch({ checksumValue = "valid", onArchive } = {}) {
  const hash = checksumValue === "valid" ? archiveHash : checksumValue;
  return (url) => {
    if (url.endsWith("/releases/latest")) {
      return Response.json(release);
    }
    if (url.endsWith("font.sha256")) {
      return new Response(`${hash}  ${checksum}\n`);
    }
    if (url.endsWith("font.zip")) {
      onArchive?.();
      return new Response(archive);
    }
    throw new Error(`Unexpected request: ${url}`);
  };
}

test("local builds do not resolve or download the font release", async () => {
  let requests = 0;
  const result = await prepareMapleFont({
    fetchImpl: () => {
      requests += 1;
      throw new Error("local font setup must not make network requests");
    },
    isGitHubActions: false,
  });

  assert.equal(result.status, "skipped");
  assert.equal(requests, 0);
});

test("a provided release tag downloads assets without calling the GitHub REST API", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "maple-font-test-")),
    requestedUrls = [];
  const downloadBase = "https://github.com/subframe7536/maple-font/releases/download/v7.9",
    checksumUrl = `${downloadBase}/MapleMonoNormal-NF-CN.sha256`,
    archiveUrl = `${downloadBase}/MapleMonoNormal-NF-CN.zip`,
    responses = new Map([
      [checksumUrl, () => new Response(`${archiveHash}  ${checksum}\n`)],
      [archiveUrl, () => new Response(archive)],
    ]);
  try {
    const result = await prepareMapleFont({
      cacheDir: path.join(directory, "cache"),
      extractArchive: () => {},
      fetchImpl: (url) => {
        requestedUrls.push(url);
        const makeResponse = responses.get(url);
        assert.ok(makeResponse, `Unexpected request: ${url}`);
        return makeResponse();
      },
      isGitHubActions: true,
      outputDir: path.join(directory, "fonts"),
      releaseTag: "v7.9",
    });
    assert.equal(result.status, "prepared");
    assert.equal(result.tag, "v7.9");
    assert.equal(result.cached, false);
    assert.deepEqual(requestedUrls.toSorted(), [checksumUrl, archiveUrl].toSorted());
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("a missing checksum file falls back to the release asset digest", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "maple-font-test-")),
    requestedUrls = [];
  const downloadBase = "https://github.com/subframe7536/maple-font/releases/download/v8.0",
    checksumUrl = `${downloadBase}/MapleMonoNormal-NF-CN.sha256`,
    archiveUrl = `${downloadBase}/MapleMonoNormal-NF-CN.zip`,
    releaseApiUrl = "https://api.github.com/repos/subframe7536/maple-font/releases/tags/v8.0",
    responses = new Map([
      [checksumUrl, () => new Response("Not Found", { status: 404 })],
      [archiveUrl, () => new Response(archive)],
      [
        releaseApiUrl,
        () =>
          Response.json({
            assets: [
              {
                browser_download_url: archiveUrl,
                digest: `sha256:${archiveHash}`,
                name: checksum,
              },
            ],
            prerelease: false,
            tag_name: "v8.0",
          }),
      ],
    ]);
  try {
    const result = await prepareMapleFont({
      cacheDir: path.join(directory, "cache"),
      extractArchive: () => {},
      fetchImpl: (url) => {
        requestedUrls.push(url);
        const makeResponse = responses.get(url);
        assert.ok(makeResponse, `Unexpected request: ${url}`);
        return makeResponse();
      },
      isGitHubActions: true,
      outputDir: path.join(directory, "fonts"),
      releaseTag: "v8.0",
    });
    assert.equal(result.status, "prepared");
    assert.equal(result.tag, "v8.0");
    assert.deepEqual(requestedUrls.toSorted(), [archiveUrl, checksumUrl, releaseApiUrl].toSorted());
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("an invalid release tag is rejected before making network requests", async () => {
  await assert.rejects(
    prepareMapleFont({
      fetchImpl: () => {
        throw new Error("invalid tag must not make network requests");
      },
      isGitHubActions: true,
      releaseTag: "v7.9/../../other",
    }),
    /Unexpected Maple Font release tag/u,
  );
});

test("resolving the latest release sends GITHUB_TOKEN only to api.github.com", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "maple-font-test-")),
    seenAuth = [];
  const baseFetch = createFetch();
  try {
    await prepareMapleFont({
      cacheDir: path.join(directory, "cache"),
      extractArchive: () => {},
      fetchImpl: (url, init) => {
        seenAuth.push([url, init?.headers?.authorization]);
        return baseFetch(url);
      },
      githubToken: "test-token",
      isGitHubActions: true,
      outputDir: path.join(directory, "fonts"),
      releaseTag: "",
    });
    const apiCalls = seenAuth.filter(([url]) => url.startsWith("https://api.github.com/"));
    const assetCalls = seenAuth.filter(([url]) => !url.startsWith("https://api.github.com/"));
    assert.deepEqual(apiCalls, [
      ["https://api.github.com/repos/subframe7536/maple-font/releases/latest", "Bearer test-token"],
    ]);
    assert.ok(assetCalls.length >= 2);
    assert.ok(assetCalls.every(([, auth]) => auth === undefined));
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("a font archive with a mismatched release checksum is rejected", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "maple-font-test-")),
    mismatchedHash = "0".repeat(64);
  let extracted = false;
  try {
    await assert.rejects(
      prepareMapleFont({
        cacheDir: path.join(directory, "cache"),
        extractArchive: () => {
          extracted = true;
        },
        fetchImpl: createFetch({ checksumValue: mismatchedHash }),
        isGitHubActions: true,
        outputDir: path.join(directory, "fonts"),
      }),
      /SHA-256 checksum mismatch/u,
    );
    assert.equal(extracted, false);
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("a verified archive is reused for repeated builds of the same release tag", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "maple-font-test-"));
  let archiveDownloads = 0,
    extractions = 0;
  const options = {
    cacheDir: path.join(directory, "cache"),
    extractArchive: () => {
      extractions += 1;
    },
    fetchImpl: createFetch({
      onArchive: () => {
        archiveDownloads += 1;
      },
    }),
    isGitHubActions: true,
    outputDir: path.join(directory, "fonts"),
  };

  try {
    await prepareMapleFont(options);
    await prepareMapleFont(options);
    assert.equal(archiveDownloads, 1);
    assert.equal(extractions, 2);
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("extraction prefers the Regular weight of the font family", () => {
  const files = [
    "MapleMonoNormal-NF-CN-Bold.ttf",
    "MapleMonoNormal-NF-CN-Italic.ttf",
    "MapleMonoNormal-NF-CN-Regular.ttf",
  ];
  assert.equal(selectFontEntry(files), "MapleMonoNormal-NF-CN-Regular.ttf");
});

test("extraction falls back to the first matching font entry", () => {
  const files = ["docs/readme.txt", "MapleMonoNormal-NF-CN-Medium.otf"];
  assert.equal(selectFontEntry(files), "MapleMonoNormal-NF-CN-Medium.otf");
});

test("extraction returns undefined when the archive has no usable font", () => {
  assert.equal(selectFontEntry(["readme.md"]), undefined);
});

test("extraction resolves relative archive paths before delegating to extractZip", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "maple-font-test-")),
    outputDir = path.join(directory, "fonts");
  let receivedPath;
  try {
    await extractMapleFont(
      path.join(".cache", "maple-font", "v7.9", "MapleMonoNormal-NF-CN.zip"),
      outputDir,
      {
        extractZip: async (archivePath) => {
          receivedPath = archivePath;
          const extractedDir = path.join(directory, "extracted");
          await mkdir(extractedDir, { recursive: true });
          await writeFile(path.join(extractedDir, "MapleMonoNormal-NF-CN-Regular.ttf"), "font");
          return extractedDir;
        },
      },
    );
    assert.equal(path.isAbsolute(receivedPath), true);
    assert.equal(path.basename(receivedPath), "MapleMonoNormal-NF-CN.zip");
    assert.equal(
      await readFile(path.join(outputDir, "MapleMonoNormal-NF-CN-Regular.ttf"), "utf8"),
      "font",
    );
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
