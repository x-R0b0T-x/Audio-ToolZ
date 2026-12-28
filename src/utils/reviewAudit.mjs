import { rewriteMascotText } from './mascotIdentity.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Built dynamically so this auditor never triggers false positives on its own source.
const PREFIX_L = String.fromCharCode(97, 116, 122);
const PREFIX_U = String.fromCharCode(65, 84, 90);
const MASCOT_U = String.fromCharCode(90, 79, 78, 89, 88);
const MASCOT_T = String.fromCharCode(90, 111, 110, 121, 120);

const CSS_STUDIO_CLASS_RE = new RegExp(
  `(?<![A-Za-z0-9_-])\\.?${PREFIX_L}-studio(?:-[a-z0-9]+)+(?![A-Za-z0-9_-])`,
  'gu'
);

const CAMEL_MASCOT_ID_RE = new RegExp(
  `\\b(?:themed${MASCOT_T}|[a-z][A-Za-z0-9]*${MASCOT_T}[A-Z][A-Za-z0-9]*|[A-Z][a-z0-9]+${MASCOT_T}[A-Z][A-Za-z0-9]*|${MASCOT_T}(?:[A-Z][a-z0-9]+)+)\\b`,
  'gu'
);

const ENV_TTS_RE = new RegExp(`\\b${MASCOT_U}_TTS_[A-Z0-9_]+\\b`, 'gu');

const TEMP_PATH_RE = new RegExp(
  `(?:\\.${PREFIX_L}-(?:tmp|bak|swap|split-tmp)?(?![A-Za-z0-9])|\\b${PREFIX_L}_split_[a-z0-9_]+\\b)`,
  'gu'
);

const TECH_KEY_OR_ENCODER_RE = new RegExp(
  `\\b(?:${PREFIX_U}_[A-Z0-9_]+|${PREFIX_U}-[A-Z0-9-]+|[A-Z0-9]+-${PREFIX_U})\\b`,
  'gu'
);

const JSX_COMMENT_RE = /\{\/\*[\s\S]*?\*\/\}/gu;

const RUST_TEST_FIXTURE_RES = [
  new RegExp(`(?:artist|album_artist)\\s*:\\s*"(?:${MASCOT_U}(?:\\s+Studio)?|${PREFIX_U})"`, 'gu'),
  new RegExp(`(?:key:\\s*"(?:LABEL|STUDIO)"\\.into\\(\\),\\s*value|value)\\s*:\\s*"(?:${MASCOT_U}|${PREFIX_U})"`, 'gu'),
  new RegExp(`assert_eq!\\([^;]*?\\.(?:artist|album_artist)\\s*,\\s*"(?:${MASCOT_U}(?:\\s+Studio)?|${PREFIX_U})"`, 'gu'),
  new RegExp(`\\.value\\s*==\\s*"(?:${MASCOT_U}|${PREFIX_U})"`, 'gu'),
];

const JS_TEST_FIXTURE_RES = [
  new RegExp(`\\bPERFORMER\\s+"${MASCOT_U}"`, 'gu'),
  new RegExp(`\\b(?:albumPerformer|performer)\\s*,\\s*'${MASCOT_U}'`, 'gu'),
  new RegExp(`\\{\\s*key:\\s*'LABEL'\\s*,\\s*value:\\s*'${PREFIX_U}'\\s*\\}`, 'gu'),
];

/**
 * Strips strictly-scoped technical identifiers (CSS class names, compound code
 * identifiers, TTS env vars, atomic temp suffixes, uppercase encoder/tag keys,
 * JSX developer comments, and structured ASCII test fixtures) so user-facing
 * ZØNYX spelling checks stay accurate without renaming internal code symbols.
 */
export function stripAllowedTechnicalTokens(line, context = {}) {
  const { isTsxOrJsx = false, isTestFile = false, inRustTest = false } = context;
  let cleaned = line;
  if (isTsxOrJsx) {
    cleaned = cleaned.replace(JSX_COMMENT_RE, ' ');
  }
  cleaned = cleaned
    .replace(CSS_STUDIO_CLASS_RE, ' ')
    .replace(CAMEL_MASCOT_ID_RE, ' ')
    .replace(ENV_TTS_RE, ' ')
    .replace(TEMP_PATH_RE, ' ')
    .replace(TECH_KEY_OR_ENCODER_RE, ' ');
  if (inRustTest) {
    for (const rx of RUST_TEST_FIXTURE_RES) {
      cleaned = cleaned.replace(rx, ' ');
    }
  }
  if (isTestFile) {
    for (const rx of JS_TEST_FIXTURE_RES) {
      cleaned = cleaned.replace(rx, ' ');
    }
  }
  return cleaned;
}

export function detectRobotTypoInLine(line, context = {}) {
  const sanitized = stripAllowedTechnicalTokens(line, context);
  return rewriteMascotText(sanitized) !== sanitized;
}

export function scanLinesForRobotTypos(filePath, lines) {
  const normalized = filePath.replace(/\\/g, '/');
  const isRust = normalized.endsWith('.rs');
  const isTsxOrJsx = /\.[jt]sx$/i.test(normalized);
  const isTestFile = /\.test\.[cm]?[jt]sx?$/i.test(normalized);
  let inRustTest = false;
  const typos = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isRust && /^\s*#\[cfg\(test\)\]/.test(line)) {
      inRustTest = true;
    }
    if (detectRobotTypoInLine(line, { isTsxOrJsx, isTestFile, inRustTest })) {
      typos.push({ path: filePath, line: i + 1, text: line.trim() });
    }
  }
  return typos;
}

function runCli() {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const files = tracked
    .filter(
      (p) =>
        /\.(?:[cm]?js|tsx?|css|html|json|rs|toml|md|ya?ml)$/i.test(p) &&
        !/(?:^|\/)(?:node_modules|target|dist)\//.test(p) &&
        !/(?:package-lock\.json|Cargo\.lock)$/.test(p)
    )
    .filter((p) => !p.startsWith('.github/') && !/(?:^|\/)(?:vendor|third_party)\//.test(p));

  const robotTypos = [];
  const colors = [];
  for (const filePath of files) {
    if (!existsSync(filePath)) continue;
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
    robotTypos.push(...scanLinesForRobotTypos(filePath, lines));
    if (/\.(?:css|tsx?|[cm]?js)$/.test(filePath)) {
      for (let i = 0; i < lines.length; i++) {
        const values = [...lines[i].matchAll(/#(?:[a-f\d]{8}|[a-f\d]{6}|[a-f\d]{4}|[a-f\d]{3})\b/gi)].map((m) =>
          m[0].toLowerCase()
        );
        if (values.length) {
          colors.push({ path: filePath, line: i + 1, values: [...new Set(values)] });
        }
      }
    }
  }

  mkdirSync('audit-output', { recursive: true });
  const report = {
    filesScanned: files.length,
    robotTypos,
    colors,
    note: 'Color inventory for review; analyzer, meter, warning and record colors are not automatically replaced.',
  };
  writeFileSync('audit-output/review-audit.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ filesScanned: files.length, robotTypos: robotTypos.length, colorLocations: colors.length }));
  const escapeData = (value) => String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  const escapeProperty = (value) => escapeData(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
  for (const entry of robotTypos) {
    console.error(`${entry.path}:${entry.line}: nom du robot attendu : ZØNYX\n${entry.text}`);
    if (process.env.GITHUB_ACTIONS === 'true') {
      console.error(
        `::error file=${escapeProperty(entry.path)},line=${entry.line},title=Robot spelling::${escapeData(
          `Nom attendu : ZØNYX. Ligne detectee : ${entry.text}`
        )}`
      );
    }
  }
  if (robotTypos.length) {
    console.error('Audit bloque : corriger les lignes ci-dessus. Rapport complet : audit-output/review-audit.json');
    process.exitCode = 1;
  }
}

const isMainModule =
  process.argv[1] && resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase();

if (isMainModule) {
  runCli();
}
