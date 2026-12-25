import test from 'node:test';
import assert from 'node:assert/strict';
import { detectRobotTypoInLine, scanLinesForRobotTypos } from './reviewAudit.mjs';

const PREFIX_L = String.fromCharCode(97, 116, 122);
const PREFIX_U = String.fromCharCode(65, 84, 90);
const OLD_U = String.fromCharCode(65, 84, 88);
const MASCOT_U = String.fromCharCode(90, 79, 78, 89, 88);
const MASCOT_0 = String.fromCharCode(90, 48, 78, 89, 88);
const MASCOT_T = String.fromCharCode(90, 111, 110, 121, 120);

test('reviewAudit ignores scoped technical identifiers', () => {
  const technicalLines = [
    `.${PREFIX_L}-studio-topbar { display: flex; }`,
    `<div className="${PREFIX_L}-studio-badge is-violet">`,
    `className={\`${PREFIX_L}-studio-toggle\${active ? ' is-on' : ''}\`}`,
    `$pref = $env:${MASCOT_U}_TTS_LANG`,
    `.env("${MASCOT_U}_TTS_TEXT", &clean)`,
    `class ${MASCOT_T}DelayProcessor extends AudioWorkletProcessor {`,
    `class ${MASCOT_T}LimiterProcessor extends AudioWorkletProcessor {`,
    `import { Control${MASCOT_T}Vibe } from './Control${MASCOT_T}Vibe';`,
    `['disable${MASCOT_T}Animations', t('settings.disable${MASCOT_T}Anim')],`,
    `import welcome${MASCOT_T}Image from '../medias/lang-zonyx-welcome.png?url';`,
    `"settings.disable${MASCOT_T}Anim": "Désactiver les animations de ZØNYX",`,
    `const tmp = '.a.${PREFIX_L}-tmp.wav';`,
    `const bak = '.a.${PREFIX_L}-bak';`,
    `const swp = '.a.${PREFIX_L}-swap';`,
    `const splitTmp = '.${PREFIX_L}-split-tmp.';`,
    `const splitDir = '${PREFIX_L}_split_v21_test';`,
    `const key = '${PREFIX_U}_MOOD';`,
    `const enc = '${PREFIX_U}-FLAC-ENC';`,
    `const lame = 'LAME-${PREFIX_U}';`,
  ];
  for (const line of technicalLines) {
    assert.equal(detectRobotTypoInLine(line), false, `Expected no typo for technical line: ${line}`);
  }
});

test('reviewAudit ignores JSX developer comments only inside tsx/jsx files', () => {
  const line = `{/* MAIN VIEWPORT: ${MASCOT_U} SPLASH */}`;
  assert.equal(detectRobotTypoInLine(line, { isTsxOrJsx: true }), false);
  assert.equal(detectRobotTypoInLine(line, { isTsxOrJsx: false }), true);
});

test('reviewAudit ignores structured ASCII metadata fixtures only in test contexts', () => {
  const rustFixtureLines = [
    '#[cfg(test)]',
    'mod tests {',
    `  let a = Rec { artist: "${MASCOT_U} Studio".into(), album_artist: "${MASCOT_U}".into() };`,
    `  let b = Field { key: "LABEL".into(), value: "${PREFIX_U}".into() };`,
    `  assert_eq!(rec.fields.album_artist, "${MASCOT_U}");`,
    `  assert!(items.iter().any(|c| c.value == "${MASCOT_U}"));`,
    '}',
  ];
  assert.deepEqual(scanLinesForRobotTypos('src-tauri/src/tags.rs', rustFixtureLines), []);

  const outsideCfgTest = scanLinesForRobotTypos('src-tauri/src/tags.rs', [
    `let a = Rec { artist: "${MASCOT_U} Studio".into() };`,
  ]);
  assert.equal(outsideCfgTest.length, 1);

  const jsTestLines = [
    `PERFORMER "${MASCOT_U}"`,
    `assert.equal(parsed.albumPerformer, '${MASCOT_U}');`,
    `assert.equal(parsed.tracks[2].performer, '${MASCOT_U}');`,
    `{ key: 'LABEL', value: '${PREFIX_U}' },`,
  ];
  assert.deepEqual(scanLinesForRobotTypos('src/utils/zSplitter.test.ts', jsTestLines), []);
  assert.equal(scanLinesForRobotTypos('src/utils/zSplitter.ts', jsTestLines).length, 4);
});

test('reviewAudit still catches genuine user-facing mascot spelling errors', () => {
  const realTypos = [
    `"Bienvenue sur ${MASCOT_U}"`,
    `"Aide ${MASCOT_0}"`,
    `"${MASCOT_T} est prêt"`,
    `"${PREFIX_U} Studio"`,
    `"${OLD_U}"`,
    `"settings.disable${MASCOT_T}Anim": "Désactiver les animations de ${MASCOT_U}",`,
    `<span>${MASCOT_T}</span>`,
    `title="Aide ${MASCOT_U}"`,
    `<div className="${PREFIX_L}-studio-badge">${MASCOT_U}</div>`,
    `let msg = "${MASCOT_U}";`,
  ];
  for (const line of realTypos) {
    assert.equal(detectRobotTypoInLine(line, { isTsxOrJsx: true }), true, `Expected typo detection for: ${line}`);
  }

  const testUiTypo = scanLinesForRobotTypos('src/utils/example.test.ts', [`const uiLabel = "Bonjour ${MASCOT_U}";`]);
  assert.equal(testUiTypo.length, 1);
});
