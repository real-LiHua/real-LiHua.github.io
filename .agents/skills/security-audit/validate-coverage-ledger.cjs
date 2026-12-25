#!/usr/bin/env node

/**
 * Validates coverage-ledger.json and its canonical coverage IDs.
 * Usage: node validate-coverage-ledger.cjs [options] <path-to-coverage-ledger.json>
 *
 * Each local check artifact must be an existing regular file. The validator
 * resolves artifact paths against the directory of the ledger file.
 */

const fs = require("node:fs");
const path = require("node:path");
const { TextDecoder } = require("node:util");
const { SafeOpenError: SafeInputError, openWithoutFollowing } = require("./safe-open.cjs"),

// Conservative bounds apply before JSON.parse and again to the parsed document.
 LIMITS = Object.freeze({
  collectionItems: 1000,
  inputBytes: 5 * 1024 * 1024,
  nestingDepth: 64,
  objectFields: 1000,
  preflightValues: 500_000,
  units: 10_000,
  validationErrors: 100,
}),
 MAX_INPUT_BYTES = LIMITS.inputBytes,
 MAX_UNITS = LIMITS.units,
 MAX_LIST_ITEMS = LIMITS.collectionItems,
 MAX_TEXT_LENGTH = 4096,
 REQUIRED_FIELDS = [
  "coverage_id",
  "canonical_refs",
  "surface",
  "boundary",
  "subsystem",
  "attack_class",
  "starting_paths",
  "ordinary_attack_class_block",
  "selected_companion_blocks",
  "excluded_blocks",
  "prior_status",
  "attempts",
  "wave",
  "status",
  "agent_id",
  "reviewed_paths",
  "local_checks",
  "result_fingerprints",
  "unresolved",
],
 REF_FIELDS = ["surface", "boundary", "subsystem", "attack_class"],
 STATUSES = new Set([
  "planned",
  "not_applicable",
  "out_of_scope",
  "in_progress",
  "covered",
  "candidate",
  "blocked",
  "deferred",
]),
 ATTEMPT_STATUSES = new Set(["covered", "candidate", "blocked"]),
 ASSIGNED_STATUSES = new Set(["in_progress", "covered", "candidate", "blocked"]),
 ATTEMPT_FIELDS = [
  "wave",
  "status",
  "agent_id",
  "reviewed_paths",
  "local_checks",
  "result_fingerprints",
  "unresolved",
  "reassignment_reason",
],
 PRIOR_STATUSES = new Set([
  "new",
  "prior_confirmed_same_source",
  "prior_confirmed_changed_source",
  "prior_needs_validation",
  "prior_deferred",
  "prior_blocked",
  "prior_out_of_scope",
  "prior_covered_same_source",
  "prior_covered_changed_source",
  "prior_rejected_claim_changed",
  "none",
]),
 AGENT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/,
 FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/,
 PATH_FORBIDDEN_CHARACTER = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u,
 VISIBLE_CONTENT = /[^\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u,
 WINDOWS_RESERVED_AGENT_ID = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/,
 WINDOWS_RESERVED_COMPONENT = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[1-9\u00B9\u00B2\u00B3]|lpt[1-9\u00B9\u00B2\u00B3])(?:\.|$)/iu;

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }),
 MAX_DIAGNOSTIC_STRING_LENGTH = 256,
 UNSAFE_DIAGNOSTIC_CHARACTER = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu,
 USAGE = [
  "Usage: node validate-coverage-ledger.cjs <path-to-coverage-ledger.json>",
  "  Options: [--repo <checkout>] [--findings <findings.json>] [--parent <agent-id>] [--skill <dir>] [--unsafe-open]",
  "  --repo: every starting and reviewed path exists. --findings: the candidate fingerprints and the records match.",
  "  --parent: no live unit or check is owned by the parent agent. Block names are always checked against the skill files.",
  "  --unsafe-open: read a symlink input through its target, and run on a platform other than Windows that cannot",
  "  open files without following links (no O_NOFOLLOW). Both use a weaker check; use at your own risk.",
  "  SECURITY_AUDIT_UNSAFE_OPEN=1 has the same effect.",
  "  Each local check artifact must be an existing regular file. The validator",
  "  resolves artifact paths against the directory of the ledger file.",
  "  It checks the coverage ledger of a six-phase audit. A unit review writes no coverage ledger.",
].join("\n"),

 hasOwn = (value, key) => Object.hasOwn(value, key);

class JsonStructureError extends Error {}

function escapeUnsafeDiagnosticCharacters(value) {
  return String(value).replaceAll(UNSAFE_DIAGNOSTIC_CHARACTER, (character) => {
    const codePoint = character.codePointAt(0);
    return codePoint <= 0xFF_FF
      ? `\\u${codePoint.toString(16).padStart(4, "0")}`
      : `\\u{${codePoint.toString(16)}}`;
  });
}

function safeQuote(value) {
  let serialized;
  if (typeof value === "string") {
    const clipped = value.length > MAX_DIAGNOSTIC_STRING_LENGTH
      ? `${value.slice(0, MAX_DIAGNOSTIC_STRING_LENGTH)}...`
      : value;
    serialized = JSON.stringify(clipped);
  } else if (value === null || typeof value === "boolean") {
    serialized = String(value);
  } else if (typeof value === "number" && Number.isFinite(value)) {
    serialized = String(value);
  } else {
    serialized = `"<${Array.isArray(value) ? "array" : typeof value}>"`;
  }
  return escapeUnsafeDiagnosticCharacters(serialized);
}

function createErrorList() {
  const errors = [];
  Object.defineProperty(errors, "push", {
    value(...messages) {
      const remaining = LIMITS.validationErrors - this.length;
      if (remaining > 0) {
        Array.prototype.push.apply(this, messages.slice(0, remaining).map(escapeUnsafeDiagnosticCharacters));
      }
      return this.length;
    },
  });
  return errors;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function preflightJsonText(contents) {
  const containers = [];
  let escaped = false,
   inString = false,
   rootState = "value",
   totalValues = 0,
   keyStart = -1;

  function fail(message) {
    throw new JsonStructureError(`input ${message}`);
  }

  function currentContainer() {
    return containers.at(-1);
  }

  function countValue() {
    totalValues++;
    if (totalValues > LIMITS.preflightValues) {
      fail(`exceeds ${LIMITS.preflightValues} total value limit`);
    }
  }

  function beginValue() {
    const container = currentContainer();
    if (!container) {
      if (rootState !== "value") {fail("has malformed JSON structure");}
      rootState = "end";
    } else if (container.type === "array") {
      if (container.state !== "firstValueOrEnd" && container.state !== "value") {
        fail("has malformed JSON array structure");
      }
      container.items++;
      const limit = container.topLevel ? MAX_UNITS : LIMITS.collectionItems;
      if (container.items > limit) {
        fail(container.topLevel
          ? `exceeds ${limit} top-level unit limit`
          : `exceeds ${limit} item array limit`);
      }
      container.state = "commaOrEnd";
    } else {
      if (container.state !== "value") {fail("has malformed JSON object structure");}
      container.state = "commaOrEnd";
    }
    countValue();
  }

  function beginString(quoteIndex) {
    const container = currentContainer();
    if (container?.type === "object" &&
        (container.state === "firstKeyOrEnd" || container.state === "key")) {
      container.fields++;
      if (container.fields > LIMITS.objectFields) {
        fail(`exceeds ${LIMITS.objectFields} field object limit`);
      }
      container.state = "colon";
      keyStart = quoteIndex + 1;
    } else {
      beginValue();
    }
    inString = true;
  }

  function endKey(end) {
    let key;
    try {
      key = JSON.parse(`"${contents.slice(keyStart, end)}"`);
    } catch {
      return;
    }
    const container = currentContainer();
    if (container.keys.has(key)) {fail(`has duplicate object key ${safeQuote(key)}`);}
    container.keys.add(key);
  }

  function beginContainer(type) {
    beginValue();
    if (containers.length >= LIMITS.nestingDepth) {
      fail(`exceeds nesting depth limit ${LIMITS.nestingDepth}`);
    }
    containers.push(type === "array"
      ? { items: 0, state: "firstValueOrEnd", topLevel: containers.length === 0, type }
      : { fields: 0, keys: new Set(), state: "firstKeyOrEnd", type });
  }

  function closeContainer(type) {
    const container = currentContainer();
    if (!container || container.type !== type) {fail("has mismatched JSON containers");}
    const canClose = type === "array"
      ? container.state === "firstValueOrEnd" || container.state === "commaOrEnd"
      : container.state === "firstKeyOrEnd" || container.state === "commaOrEnd";
    if (!canClose) {fail(`has malformed JSON ${type} structure`);}
    containers.pop();
  }

  function isWhitespace(character) {
    return character === " " || character === "\t" || character === "\r" || character === "\n";
  }

  function isTokenDelimiter(character) {
    return isWhitespace(character) || character === "," || character === ":" ||
      character === "[" || character === "]" || character === "{" ||
      character === "}" || character === "\"";
  }

  for (let index = 0; index < contents.length; index++) {
    const character = contents[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === "\"") {
        inString = false;
        if (keyStart !== -1) {
          endKey(index);
          keyStart = -1;
        }
      }
      continue;
    }
    if (isWhitespace(character)) {continue;}

    if (character === "\"") {
      beginString(index);
    } else if (character === "[") {
      beginContainer("array");
    } else if (character === "{") {
      beginContainer("object");
    } else if (character === "]") {
      closeContainer("array");
    } else if (character === "}") {
      closeContainer("object");
    } else if (character === ":") {
      const container = currentContainer();
      if (container?.type !== "object" || container.state !== "colon") {
        fail("has malformed JSON object structure");
      }
      container.state = "value";
    } else if (character === ",") {
      const container = currentContainer();
      if (container?.state !== "commaOrEnd") {fail("has malformed JSON collection structure");}
      container.state = container.type === "array" ? "value" : "key";
    } else {
      beginValue();
      while (index + 1 < contents.length && !isTokenDelimiter(contents[index + 1])) {index++;}
    }
  }

  if (inString) {fail("has an unterminated JSON string");}
  if (containers.length > 0) {fail("has truncated JSON structure");}
  if (rootState !== "end") {fail("has no JSON value");}
}

function preflightDocument(root) {
  const errors = createErrorList(),
   stack = [{ depth: 0, location: "$", value: root }];
  let visited = 0;

  while (stack.length > 0) {
    const { value, depth, location } = stack.pop();
    visited++;
    if (visited > LIMITS.preflightValues) {
      errors.push(`$: exceeds ${LIMITS.preflightValues} total values`);
      return errors;
    }
    if (value === null || typeof value !== "object") {continue;}
    if (depth >= LIMITS.nestingDepth) {
      errors.push(`${location}: exceeds nesting depth limit ${LIMITS.nestingDepth}`);
      return errors;
    }

    if (Array.isArray(value)) {
      const limit = location === "$" ? MAX_UNITS : MAX_LIST_ITEMS;
      if (value.length > limit) {
        errors.push(`${location}: exceeds ${limit} entries`);
        return errors;
      }
      for (let index = value.length - 1; index >= 0; index--) {
        stack.push({ depth: depth + 1, location: `${location}[${index}]`, value: value[index] });
      }
      continue;
    }

    const keys = Object.keys(value);
    if (keys.length > LIMITS.objectFields) {
      errors.push(`${location}: exceeds ${LIMITS.objectFields} object fields`);
      return errors;
    }
    for (let index = keys.length - 1; index >= 0; index--) {
      const key = keys[index];
      stack.push({ depth: depth + 1, location: `${location}{${index}}`, value: value[key] });
    }
  }

  return errors;
}

function hasValidUnicodeScalarValues(value) {
  let index = 0;
  while (index < value.length) {
    const first = value.charCodeAt(index++);
    if (first >= 0xD8_00 && first <= 0xDB_FF) {
      if (index >= value.length) {return false;}
      const second = value.charCodeAt(index++);
      if (second < 0xDC_00 || second > 0xDF_FF) {return false;}
    } else if (first >= 0xDC_00 && first <= 0xDF_FF) {
      return false;
    }
  }
  return true;
}

function hasVisibleProse(value) {
  return hasValidUnicodeScalarValues(value) && VISIBLE_CONTENT.test(value);
}

function isVisibleText(value, maxLength = MAX_TEXT_LENGTH) {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim() === value &&
    hasVisibleProse(value);
}

function isCanonicalRef(value) {
  return isVisibleText(value, 1024) &&
    !PATH_FORBIDDEN_CHARACTER.test(value) &&
    value.normalize("NFC") === value;
}

function encodeCanonicalRef(value) {
  if (!isCanonicalRef(value)) {throw new TypeError("invalid canonical reference");}
  let encoded = "";
  for (const byte of Buffer.from(value, "utf8")) {
    const unreserved =
      (byte >= 0x41 && byte <= 0x5A) ||
      (byte >= 0x61 && byte <= 0x7A) ||
      (byte >= 0x30 && byte <= 0x39) ||
      byte === 0x2D || byte === 0x2E || byte === 0x5F || byte === 0x7E;
    encoded += unreserved ? String.fromCharCode(byte) : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return encoded;
}

function canonicalCoverageId(refs) {
  if (!isObject(refs)) {throw new TypeError("canonical_refs must be an object");}
  const fields = hasOwn(refs, "lifecycle") ? [...REF_FIELDS, "lifecycle"] : REF_FIELDS;
  if (Object.keys(refs).length !== fields.length || fields.some((field) => !hasOwn(refs, field))) {
    throw new TypeError("canonical_refs has missing or unexpected fields");
  }
  return fields.map((field) => encodeCanonicalRef(refs[field])).join("::");
}

function isSafeRelativePath(value) {
  if (typeof value !== "string" || value.length === 0 || !hasValidUnicodeScalarValues(value) || value.trim() !== value || PATH_FORBIDDEN_CHARACTER.test(value) || value.includes("\\") || value.includes(":")) {return false;}
  if (path.posix.isAbsolute(value) || path.win32.isAbsolute(value) || /^[A-Za-z]:/.test(value) || value.startsWith("~")) {return false;}
  return value.split("/").every((segment) =>
    segment !== "" &&
    segment !== "." &&
    segment !== ".." &&
    !/[ .]$/u.test(segment) &&
    !WINDOWS_RESERVED_COMPONENT.test(segment));
}

function isSafeAgentId(value) {
  return typeof value === "string" &&
    AGENT_ID_PATTERN.test(value) &&
    !WINDOWS_RESERVED_AGENT_ID.test(value);
}

function isOwnedArtifactPath(value, agentId) {
  if (!isSafeAgentId(agentId) || !isSafeRelativePath(value)) {return false;}
  const prefix = `agents/${agentId}/artifacts/`;
  return value.startsWith(prefix) && value.length > prefix.length;
}

// Returns null when the artifact is a regular file below the artifact root, or the
// Reason it is not. The root is the directory of the ledger file. No component
// Below the root may be a symlink.
function artifactFileProblem(artifact, artifactRoot) {
  const label = `artifact file ${safeQuote(artifact)}`;
  if (typeof artifactRoot !== "string" || artifactRoot.length === 0) {
    return `${label} cannot be checked without the ledger directory`;
  }
  const segments = artifact.split("/");
  let current = artifactRoot;
  for (let index = 0; index < segments.length; index++) {
    current = path.join(current, segments[index]);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch (error) {
      const missing = error && (error.code === "ENOENT" || error.code === "ENOTDIR");
      return missing ? `${label} does not exist in the ledger directory` : `${label} could not be checked`;
    }
    if (stat.isSymbolicLink()) {return `${label} must not be or pass through a symlink`;}
    if (index === segments.length - 1 && !stat.isFile()) {return `${label} must be a regular file`;}
  }
  return null;
}

function validateStringArray(value, location, errors, options = {}) {
  const { allowEmpty = true, fingerprint = false, pathValue = false } = options;
  if (!Array.isArray(value)) {
    errors.push(`${location}: expected array`);
    return;
  }
  if (!allowEmpty && value.length === 0) {errors.push(`${location}: must not be empty`);}
  if (value.length > MAX_LIST_ITEMS) {errors.push(`${location}: exceeds ${MAX_LIST_ITEMS} entries`);}
  const seen = new Set();
  value.slice(0, MAX_LIST_ITEMS).forEach((entry, index) => {
    const entryLocation = `${location}[${index}]`,
     valid = pathValue ? isSafeRelativePath(entry) : isVisibleText(entry);
    if (!valid) {errors.push(`${entryLocation}: invalid ${pathValue ? "repository-relative path" : "text"}`);}
    if (fingerprint && typeof entry === "string" && !FINGERPRINT_PATTERN.test(entry)) {
      errors.push(`${entryLocation}: invalid fingerprint`);
    }
    if (typeof entry === "string" && seen.has(entry)) {errors.push(`${entryLocation}: duplicate entry`);}
    if (typeof entry === "string") {seen.add(entry);}
  });
}

function validateChecks(value, location, errors, artifactRoot) {
  if (!Array.isArray(value)) {
    errors.push(`${location}: expected array`);
    return;
  }
  if (value.length > MAX_LIST_ITEMS) {errors.push(`${location}: exceeds ${MAX_LIST_ITEMS} entries`);}
  value.slice(0, MAX_LIST_ITEMS).forEach((check, index) => {
    const base = `${location}[${index}]`;
    if (!isObject(check)) {
      errors.push(`${base}: expected object`);
      return;
    }
    for (const field of ["agent_id", "reviewed_paths", "invariant", "method", "result", "artifact"]) {
      if (!hasOwn(check, field)) {errors.push(`${base}: missing required field ${safeQuote(field)}`);}
    }
    if (!isSafeAgentId(check.agent_id)) {errors.push(`${base}.agent_id: expected a canonical lowercase agent ID`);}
    validateStringArray(check.reviewed_paths, `${base}.reviewed_paths`, errors, { allowEmpty: false, pathValue: true });
    if (!isVisibleText(check.invariant)) {errors.push(`${base}.invariant: invalid text`);}
    if (check.method !== "source" && check.method !== "local") {errors.push(`${base}.method: expected "source" or "local"`);}
    if (!isVisibleText(check.result)) {errors.push(`${base}.result: invalid text`);}
    if (check.method === "source" && check.artifact !== null) {
      errors.push(`${base}.artifact: source-only check must use null`);
    } else if (check.method === "local") {
      if (!isOwnedArtifactPath(check.artifact, check.agent_id)) {
        errors.push(`${base}.artifact: local check requires an artifact owned by agent ${safeQuote(isSafeAgentId(check.agent_id) ? check.agent_id : "<agent-id>")}`);
      } else if (errors.length < LIMITS.validationErrors) {
        const problem = artifactFileProblem(check.artifact, artifactRoot);
        if (problem !== null) {errors.push(`${base}.artifact: ${problem}`);}
      }
    } else if (check.method !== "source" && check.method !== "local" && check.artifact !== null && !isSafeRelativePath(check.artifact)) {
      errors.push(`${base}.artifact: expected null or a safe output-relative path`);
    }
  });
}

function validateReviewedPathOwnership(unit, base, errors) {
  if (!Array.isArray(unit.reviewed_paths) || !Array.isArray(unit.local_checks)) {return;}
  const aggregatePaths = new Set(unit.reviewed_paths.filter((value) => typeof value === "string")),
   ownedPaths = new Set();
  for (const check of unit.local_checks) {
    if (!isObject(check) || !Array.isArray(check.reviewed_paths)) {continue;}
    for (const reviewedPath of check.reviewed_paths) {
      if (typeof reviewedPath === "string") {ownedPaths.add(reviewedPath);}
    }
  }
  for (const reviewedPath of aggregatePaths) {
    if (!ownedPaths.has(reviewedPath)) {errors.push(`${base}.reviewed_paths: ${safeQuote(reviewedPath)} has no check owner`);}
  }
  for (const reviewedPath of ownedPaths) {
    if (!aggregatePaths.has(reviewedPath)) {errors.push(`${base}.local_checks: owned path ${safeQuote(reviewedPath)} is absent from aggregate reviewed_paths`);}
  }
}

function validateExcludedBlocks(value, location, errors) {
  if (!Array.isArray(value)) {
    errors.push(`${location}: expected array`);
    return;
  }
  if (value.length > MAX_LIST_ITEMS) {errors.push(`${location}: exceeds ${MAX_LIST_ITEMS} entries`);}
  const seen = new Set();
  value.slice(0, MAX_LIST_ITEMS).forEach((entry, index) => {
    const base = `${location}[${index}]`;
    if (!isObject(entry)) {
      errors.push(`${base}: expected object`);
      return;
    }
    if (!isVisibleText(entry.block)) {errors.push(`${base}.block: invalid text`);}
    if (!isVisibleText(entry.reason)) {errors.push(`${base}.reason: invalid text`);}
    if (typeof entry.block === "string" && seen.has(entry.block)) {errors.push(`${base}.block: duplicate entry`);}
    if (typeof entry.block === "string") {seen.add(entry.block);}
  });
}

function semanticKey(unit) {
  return JSON.stringify([
    unit.surface,
    unit.boundary,
    unit.subsystem,
    unit.attack_class,
    hasOwn(unit, "lifecycle") ? unit.lifecycle : null,
  ]);
}

function hasValidSemanticFields(unit) {
  return ["surface", "boundary", "subsystem", "attack_class"].every((field) => isVisibleText(unit[field])) &&
    (!hasOwn(unit, "lifecycle") || isVisibleText(unit.lifecycle));
}

function requireEmptyArray(unit, field, base, errors) {
  if (Array.isArray(unit[field]) && unit[field].length > 0) {
    errors.push(`${base}.${field}: unit with status ${safeQuote(unit.status)} must keep this array empty`);
  }
}

function requireNonemptyArray(unit, field, base, errors) {
  if (!Array.isArray(unit[field]) || unit[field].length === 0) {
    errors.push(`${base}.${field}: unit with status ${safeQuote(unit.status)} requires entries`);
  }
}

function validateStateInvariants(unit, base, errors) {
  if (ASSIGNED_STATUSES.has(unit.status) && isObject(unit.canonical_refs)) {
    const attackClass = unit.canonical_refs.attack_class;
    if (typeof attackClass === "string" && attackClass.startsWith("ATTACK-CLASSES.md#") &&
        unit.ordinary_attack_class_block !== attackClass) {
      errors.push(`${base}.ordinary_attack_class_block: must match canonical_refs.attack_class for an assigned ordinary attack class`);
    }
  }

  const emptyEvidence = () => {
    requireEmptyArray(unit, "reviewed_paths", base, errors);
    requireEmptyArray(unit, "local_checks", base, errors);
  },
   requireOwner = () => {
    if (!isSafeAgentId(unit.agent_id)) {errors.push(`${base}.agent_id: unit with status ${safeQuote(unit.status)} requires a canonical lowercase agent ID`);}
  };

  if (unit.status !== "candidate") {requireEmptyArray(unit, "result_fingerprints", base, errors);}

  switch (unit.status) {
    case "planned": {
      if (unit.agent_id !== null) {errors.push(`${base}.agent_id: planned unit must be unassigned`);}
      emptyEvidence();
      requireEmptyArray(unit, "unresolved", base, errors);
      break;
    }
    case "not_applicable":
    case "out_of_scope":
    case "deferred": {
      if (unit.agent_id !== null) {errors.push(`${base}.agent_id: unit with status ${safeQuote(unit.status)} must be unassigned`);}
      emptyEvidence();
      requireNonemptyArray(unit, "unresolved", base, errors);
      break;
    }
    case "in_progress": {
      requireOwner();
      emptyEvidence();
      requireEmptyArray(unit, "unresolved", base, errors);
      break;
    }
    case "blocked": {
      requireOwner();
      requireNonemptyArray(unit, "reviewed_paths", base, errors);
      requireNonemptyArray(unit, "local_checks", base, errors);
      requireNonemptyArray(unit, "unresolved", base, errors);
      break;
    }
    case "covered": {
      requireOwner();
      requireNonemptyArray(unit, "reviewed_paths", base, errors);
      requireNonemptyArray(unit, "local_checks", base, errors);
      requireEmptyArray(unit, "unresolved", base, errors);
      break;
    }
    case "candidate": {
      requireOwner();
      requireNonemptyArray(unit, "reviewed_paths", base, errors);
      requireNonemptyArray(unit, "local_checks", base, errors);
      requireNonemptyArray(unit, "result_fingerprints", base, errors);
      break;
    }
  }
}

function validateAttempts(value, unit, base, errors, artifactRoot) {
  if (!Array.isArray(value)) {
    errors.push(`${base}.attempts: expected array`);
    return;
  }
  if (value.length > MAX_LIST_ITEMS) {errors.push(`${base}.attempts: exceeds ${MAX_LIST_ITEMS} entries`);}

  const priorOwners = new Set(),
   priorCheckOwners = new Set(),
   priorArtifacts = new Set();
  let previousWave = 0;
  value.slice(0, MAX_LIST_ITEMS).forEach((attempt, index) => {
    const attemptBase = `${base}.attempts[${index}]`;
    if (!isObject(attempt)) {
      errors.push(`${attemptBase}: expected object`);
      return;
    }
    for (const field of ATTEMPT_FIELDS) {
      if (!hasOwn(attempt, field)) {errors.push(`${attemptBase}: missing required field ${safeQuote(field)}`);}
    }
    if (!Number.isInteger(attempt.wave) || attempt.wave < 1) {
      errors.push(`${attemptBase}.wave: expected a positive integer`);
    } else {
      if (attempt.wave <= previousWave) {errors.push(`${attemptBase}.wave: archived attempt waves must be strictly increasing`);}
      if (Number.isInteger(unit.wave) && attempt.wave >= unit.wave) {
        errors.push(`${attemptBase}.wave: archived attempt wave must precede current wave ${safeQuote(unit.wave)}`);
      }
      previousWave = attempt.wave;
    }
    if (!ATTEMPT_STATUSES.has(attempt.status)) {
      errors.push(`${attemptBase}.status: expected "covered", "candidate", or "blocked"`);
    }
    let hasFreshOwner = false;
    if (!isSafeAgentId(attempt.agent_id)) {
      errors.push(`${attemptBase}.agent_id: archived attempt requires a canonical lowercase agent ID`);
    } else if (priorOwners.has(attempt.agent_id)) {
      errors.push(`${attemptBase}.agent_id: assignment owner must be fresh for each attempt`);
    } else if (priorCheckOwners.has(attempt.agent_id)) {
      errors.push(`${attemptBase}.agent_id: prior verifier owner evidence must remain in its earlier attempt`);
    } else {
      hasFreshOwner = true;
    }
    validateStringArray(attempt.reviewed_paths, `${attemptBase}.reviewed_paths`, errors, { pathValue: true });
    validateChecks(attempt.local_checks, `${attemptBase}.local_checks`, errors, artifactRoot);
    validateReviewedPathOwnership(attempt, attemptBase, errors);
    validateStringArray(attempt.result_fingerprints, `${attemptBase}.result_fingerprints`, errors, { fingerprint: true });
    validateStringArray(attempt.unresolved, `${attemptBase}.unresolved`, errors);
    if (!isVisibleText(attempt.reassignment_reason)) {errors.push(`${attemptBase}.reassignment_reason: invalid text`);}
    validateStateInvariants(attempt, attemptBase, errors);

    if (Array.isArray(attempt.local_checks)) {
      const attemptArtifacts = new Set(),
       currentCheckOwners = new Set();
      attempt.local_checks.forEach((check, checkIndex) => {
        if (!isObject(check)) {return;}
        if (priorOwners.has(check.agent_id)) {
          errors.push(`${attemptBase}.local_checks[${checkIndex}].agent_id: prior assignment owner evidence must remain in its earlier attempt`);
        } else if (priorCheckOwners.has(check.agent_id)) {
          errors.push(`${attemptBase}.local_checks[${checkIndex}].agent_id: prior verifier owner evidence must remain in its earlier attempt`);
        }
        if (typeof check.artifact === "string" && priorArtifacts.has(check.artifact)) {
          errors.push(`${attemptBase}.local_checks[${checkIndex}].artifact: artifact from an earlier attempt cannot be reused`);
        }
        if (isSafeAgentId(check.agent_id)) {currentCheckOwners.add(check.agent_id);}
        if (check.method === "local" && typeof check.artifact === "string") {attemptArtifacts.add(check.artifact);}
      });
      // Register artifacts and owners after validation so checks in this attempt can share them.
      for (const artifact of attemptArtifacts) {priorArtifacts.add(artifact);}
      for (const owner of currentCheckOwners) {priorCheckOwners.add(owner);}
    }
    if (hasFreshOwner) {priorOwners.add(attempt.agent_id);}
  });

  if (isSafeAgentId(unit.agent_id) && priorOwners.has(unit.agent_id)) {
    errors.push(`${base}.agent_id: current assignment owner must be fresh after reassignment`);
  } else if (isSafeAgentId(unit.agent_id) && priorCheckOwners.has(unit.agent_id)) {
    errors.push(`${base}.agent_id: current assignment owner must be fresh after reassignment`);
  }
  if (Array.isArray(unit.local_checks)) {
    unit.local_checks.forEach((check, index) => {
      if (!isObject(check)) {return;}
      if (priorOwners.has(check.agent_id)) {
        errors.push(`${base}.local_checks[${index}].agent_id: prior assignment owner evidence must remain in its archived attempt`);
      } else if (priorCheckOwners.has(check.agent_id)) {
        errors.push(`${base}.local_checks[${index}].agent_id: prior verifier owner evidence must remain in its archived attempt`);
      }
      if (typeof check.artifact === "string" && priorArtifacts.has(check.artifact)) {
        errors.push(`${base}.local_checks[${index}].artifact: artifact from an archived attempt cannot be reused`);
      }
    });
  }
}

function collectUnitErrors(unit, index, artifactRoot) {
  const errors = createErrorList(),
   base = `$[${index}]`;
  if (!isObject(unit)) {return [`${base}: expected object`];}

  for (const field of REQUIRED_FIELDS) {
    if (!hasOwn(unit, field)) {errors.push(`${base}: missing required field ${safeQuote(field)}`);}
  }
  for (const field of ["surface", "boundary", "subsystem", "attack_class"]) {
    if (!isVisibleText(unit[field])) {errors.push(`${base}.${field}: invalid text`);}
  }
  if (hasOwn(unit, "lifecycle") && !isVisibleText(unit.lifecycle)) {errors.push(`${base}.lifecycle: invalid text`);}

  let expectedId = null;
  if (isObject(unit.canonical_refs)) {
    const expectedFields = hasOwn(unit.canonical_refs, "lifecycle") ? [...REF_FIELDS, "lifecycle"] : REF_FIELDS;
    for (const field of expectedFields) {
      if (!hasOwn(unit.canonical_refs, field)) {
        errors.push(`${base}.canonical_refs: missing required field ${safeQuote(field)}`);
      } else if (!isCanonicalRef(unit.canonical_refs[field])) {
        errors.push(`${base}.canonical_refs.${field}: invalid canonical reference`);
      }
    }
    if (Object.keys(unit.canonical_refs).some((field) => !expectedFields.includes(field))) {
      errors.push(`${base}.canonical_refs: contains unexpected fields`);
    }
    if (hasOwn(unit, "lifecycle") !== hasOwn(unit.canonical_refs, "lifecycle")) {
      errors.push(`${base}: lifecycle and canonical_refs.lifecycle must appear together`);
    }
    try {
      expectedId = canonicalCoverageId(unit.canonical_refs);
    } catch {
      // The specific reference errors above are more useful.
    }
  } else {
    errors.push(`${base}.canonical_refs: expected object`);
  }
  if (!isVisibleText(unit.coverage_id, 65_536)) {
    errors.push(`${base}.coverage_id: invalid text`);
  } else if (expectedId !== null && unit.coverage_id !== expectedId) {
    errors.push(`${base}.coverage_id: expected canonical ID ${safeQuote(expectedId)}`);
  }

  validateStringArray(unit.starting_paths, `${base}.starting_paths`, errors, { allowEmpty: false, pathValue: true });
  if (unit.ordinary_attack_class_block !== null && !isVisibleText(unit.ordinary_attack_class_block)) {
    errors.push(`${base}.ordinary_attack_class_block: expected null or non-empty text`);
  }
  validateStringArray(unit.selected_companion_blocks, `${base}.selected_companion_blocks`, errors);
  validateExcludedBlocks(unit.excluded_blocks, `${base}.excluded_blocks`, errors);
  if (Array.isArray(unit.selected_companion_blocks) && Array.isArray(unit.excluded_blocks)) {
    const selected = new Set(unit.selected_companion_blocks);
    unit.excluded_blocks.forEach((entry, blockIndex) => {
      if (isObject(entry) && selected.has(entry.block)) {
        errors.push(`${base}.excluded_blocks[${blockIndex}].block: block is also selected`);
      }
    });
  }
  if (typeof unit.ordinary_attack_class_block === "string" && Array.isArray(unit.excluded_blocks)) {
    unit.excluded_blocks.forEach((entry, blockIndex) => {
      if (isObject(entry) && entry.block === unit.ordinary_attack_class_block) {
        errors.push(`${base}.excluded_blocks[${blockIndex}].block: block is also the ordinary attack-class block`);
      }
    });
  }

  if (!PRIOR_STATUSES.has(unit.prior_status)) {errors.push(`${base}.prior_status: invalid value ${safeQuote(unit.prior_status)}`);}
  if (!STATUSES.has(unit.status)) {errors.push(`${base}.status: invalid value ${safeQuote(unit.status)}`);}
  if (!Number.isInteger(unit.wave) || unit.wave < 1) {errors.push(`${base}.wave: expected a positive integer`);}
  if (unit.agent_id !== null && !isSafeAgentId(unit.agent_id)) {errors.push(`${base}.agent_id: expected null or a safe agent ID`);}

  validateAttempts(unit.attempts, unit, base, errors, artifactRoot);
  validateStringArray(unit.reviewed_paths, `${base}.reviewed_paths`, errors, { pathValue: true });
  validateChecks(unit.local_checks, `${base}.local_checks`, errors, artifactRoot);
  validateReviewedPathOwnership(unit, base, errors);
  validateStringArray(unit.result_fingerprints, `${base}.result_fingerprints`, errors, { fingerprint: true });
  validateStringArray(unit.unresolved, `${base}.unresolved`, errors);

  validateStateInvariants(unit, base, errors);

  return errors;
}

// UnsafeOpen: see safe-open.cjs. label names the file in refusals.
function readFileWithinLimit(file, unsafeOpen = false, label = "input") {
  const descriptor = openWithoutFollowing(file, { label, unsafeOpen });
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile()) {throw new SafeInputError(`${label} must be a regular file`);}
    if (stat.size > MAX_INPUT_BYTES) {throw new SafeInputError(`${label} exceeds ${MAX_INPUT_BYTES} byte limit`);}

    const chunks = [],
     buffer = Buffer.allocUnsafe(64 * 1024);
    let bytesRead = 0;
    while (true) {
      const count = fs.readSync(descriptor, buffer, 0, buffer.length, null);
      if (count === 0) {break;}
      bytesRead += count;
      if (bytesRead > MAX_INPUT_BYTES) {throw new SafeInputError(`${label} exceeds ${MAX_INPUT_BYTES} byte limit`);}
      chunks.push(Buffer.from(buffer.subarray(0, count)));
    }
    try {
      return UTF8_DECODER.decode(Buffer.concat(chunks, bytesRead));
    } catch {
      throw new SafeInputError(`${label} is not valid UTF-8`);
    }
  } finally {
    fs.closeSync(descriptor);
  }
}

function validateDocument(ledger, artifactRoot) {
  const errors = createErrorList();
  if (!Array.isArray(ledger)) {
    errors.push("$: expected a top-level array");
    return errors;
  }
  if (ledger.length > MAX_UNITS) {
    errors.push(`$: exceeds ${MAX_UNITS} coverage units`);
    return errors;
  }

  errors.push(...preflightDocument(ledger));
  if (errors.length > 0) {return errors;}

  const ids = new Map(),
   semantics = new Map();
  let previousId = null;
  for (let index = 0; index < ledger.length && errors.length < LIMITS.validationErrors; index++) {
    const unit = ledger[index];
    errors.push(...collectUnitErrors(unit, index, artifactRoot));
    if (errors.length >= LIMITS.validationErrors) {break;}
    if (!isObject(unit) || typeof unit.coverage_id !== "string") {continue;}

    const key = hasValidSemanticFields(unit) ? semanticKey(unit) : null;
    if (ids.has(unit.coverage_id)) {
      const previous = ids.get(unit.coverage_id),
       qualifier = key !== null && previous.key !== null && previous.key !== key
        ? "canonical identity collision with different semantic fields"
        : "duplicate coverage ID";
      errors.push(`$[${index}].coverage_id: ${qualifier} at $[${previous.index}]`);
    } else {
      ids.set(unit.coverage_id, { index, key });
    }
    if (key !== null && semantics.has(key) && semantics.get(key).id !== unit.coverage_id) {
      const previous = semantics.get(key);
      errors.push(`$[${index}].canonical_refs: semantic tuple already uses coverage ID ${safeQuote(previous.id)} at $[${previous.index}]`);
    } else if (key !== null) {
      semantics.set(key, { id: unit.coverage_id, index });
    }
    if (previousId !== null && previousId > unit.coverage_id) {
      errors.push(`$[${index}].coverage_id: units must be sorted lexicographically`);
    }
    previousId = unit.coverage_id;
  }
  return errors;
}

/**
 * Checks that need more than the ledger: the block names exist in the class files of the skill, the paths exist in
 * the checkout, the candidate fingerprints match findings.json, and no live unit or check is owned by the parent.
 */
function crossChecks(ledger, opts) {
  const errors = [],
   fileCache = new Map(),
   blockExists = (ref) => {
    const at = ref.indexOf("#");
    if (at < 1) {return false;}
    const file = ref.slice(0, at),
     name = ref.slice(at + 1).trim();
    if (!/^[A-Z0-9-]+\.md$/.test(file)) {return false;}
    if (!fileCache.has(file)) {
      let text = null;
      try { text = fs.readFileSync(path.join(opts.skill, file), "utf8"); } catch { /* No such file */ }
      fileCache.set(file, text);
    }
    const text = fileCache.get(file);
    if (!text || !name) {return false;}
    return text.split("\n").some((line) => {
      const t = line.trim();
      return (/^#{1,6} /.test(t) && t.replace(/^#+ /, "").startsWith(name)) || t.startsWith(`**${name}**`) || t.startsWith(`- **${name}`) || t.includes(`**${name}**`);
    });
  },
   exists = (rel) => {
    try { return fs.existsSync(path.join(opts.repo, rel)); } catch { return false; }
  },
   live = new Set(),
   any = new Set();
  ledger.forEach((unit, index) => {
    if (!unit || typeof unit !== "object") {return;}
    const base = `$[${index}]`,
     refs = [unit.ordinary_attack_class_block, ...(unit.selected_companion_blocks || []), ...(unit.excluded_blocks || []).map((e) => e?.block)];
    for (const ref of refs) {if (typeof ref === "string" && !blockExists(ref)) {errors.push(`${base}: block ${safeQuote(ref)} is not a heading or a bold class name in the skill files`);}}
    if (opts.repo) {
      for (const rel of [...(unit.starting_paths || []), ...(unit.reviewed_paths || [])]) {
        if (typeof rel === "string" && !exists(rel.replace(/:\d+(-\d+)?$/, ""))) {errors.push(`${base}: path ${safeQuote(rel)} is not in the checkout`);}
      }
    }
    if (opts.parent) {
      if (unit.agent_id === opts.parent) {errors.push(`${base}.agent_id: the parent owns this unit; a delegated agent must own it`);}
      for (const check of unit.local_checks || []) {if (check && check.agent_id === opts.parent) {errors.push(`${base}.local_checks: a check is owned by the parent`);}}
    }
    for (const fp of unit.result_fingerprints || []) { live.add(fp); any.add(fp); }
    for (const attempt of unit.attempts || []) {for (const fp of (attempt?.result_fingerprints) || []) {any.add(fp);}}
  });
  if (opts.findings) {
    let records = [];
    try {
      records = JSON.parse(readFileWithinLimit(opts.findings, opts.unsafeOpen === true, "--findings"));
    } catch (error) {
      errors.push(error instanceof SafeInputError ? error.message : `--findings: cannot read ${safeQuote(opts.findings)}`);
    }
    const inFindings = new Set((Array.isArray(records) ? records : []).map((r) => r?.fingerprint).filter(Boolean));
    for (const fp of live) {if (!inFindings.has(fp)) {errors.push(`fingerprint ${safeQuote(fp)} of a candidate unit has no record in findings.json`);}}
    for (const fp of inFindings) {if (!any.has(fp)) {errors.push(`fingerprint ${safeQuote(fp)} of findings.json is in no unit or archived attempt of the ledger`);}}
  }
  return errors;
}

function run(argv) {
  const opts = { findings: null, parent: null, repo: null, skill: __dirname, unsafeOpen: false },
   positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--unsafe-open") { opts.unsafeOpen = true; continue; }
    const key = { "--findings": "findings", "--parent": "parent", "--repo": "repo", "--skill": "skill" }[argv[i]];
    if (key && i + 1 < argv.length) { opts[key] = argv[i + 1]; i += 1; continue; }
    positional.push(argv[i]);
  }
  if (positional.length !== 1 || positional[0]?.startsWith("-")) {
    console.error(USAGE);
    return 1;
  }
  const file = positional[0];

  let contents;
  try {
    contents = readFileWithinLimit(file, opts.unsafeOpen);
  } catch (error) {
    const reason = error instanceof SafeInputError ? error.message : "input could not be opened or read safely";
    console.error(`Failed to read coverage ledger: ${reason}`);
    return 1;
  }

  let ledger;
  try {
    preflightJsonText(contents);
  } catch (error) {
    const reason = error instanceof JsonStructureError ? error.message : "invalid JSON structure";
    console.error(`Failed to parse coverage ledger: ${reason}`);
    return 1;
  }
  try {
    ledger = JSON.parse(contents);
  } catch {
    console.error("Failed to parse coverage ledger: invalid JSON syntax");
    return 1;
  }

  let errors;
  try {
    errors = validateDocument(ledger, path.dirname(path.resolve(file)));
    if (Array.isArray(ledger) && errors.length === 0) {errors = crossChecks(ledger, opts).slice(0, LIMITS.validationErrors);}
  } catch {
    console.error("Failed to validate coverage ledger: unexpected validation error");
    return 1;
  }
  for (const message of errors) {console.error("ERROR:", message);}
  if (errors.length > 0) {
    const cap = errors.length === LIMITS.validationErrors ? `; output capped at ${LIMITS.validationErrors}` : "";
    console.error(`FAIL: ${errors.length} validation error(s)${cap}`);
    return 1;
  }
  console.log(`PASS: ${ledger.length} coverage units valid`);
  return 0;
}

module.exports = {
  LIMITS,
  PATH_FORBIDDEN_CHARACTER,
  UNSAFE_DIAGNOSTIC_CHARACTER,
  VISIBLE_CONTENT,
  WINDOWS_RESERVED_COMPONENT,
  canonicalCoverageId,
  crossChecks,
  encodeCanonicalRef,
  hasVisibleProse,
  isSafeAgentId,
  isSafeRelativePath,
  preflightJsonText,
  readFileWithinLimit,
  safeQuote,
  validateDocument,
};

if (require.main === module) {process.exit(run(process.argv.slice(2)));}
