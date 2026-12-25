import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeCueSplitRanges,
  parseCueTimecodeStrict,
  parseDetailedCueSheet,
  secondsToCueTimecode,
} from '../audio/cueSheet';
import {
  buildSplitterPreviewPlan,
  formatSplitTrackFileName,
  resolveSplitterOutputExtension,
} from './zSplitterApi';

const SIMPLE_CUE = `REM GENRE Electronic
REM DATE 2026
REM DISCNUMBER 2
REM TOTALDISCS 3
PERFORMER "ZONYX"
TITLE "Studio Sessions"
FILE "album.flac" WAVE
  TRACK 01 AUDIO
    TITLE "Opening"
    PERFORMER "Artist A"
    INDEX 01 00:00:00
  TRACK 02 AUDIO
    TITLE "Deep Groove"
    PERFORMER "Artist B"
    INDEX 00 03:18:00
    INDEX 01 03:20:00
  TRACK 03 AUDIO
    TITLE "Finale"
    INDEX 01 07:00:00
`;

test('Z-Splitter: CUE simple + multi-disques + INDEX 00/01 et politiques de pregap', () => {
  const parsed = parseDetailedCueSheet(SIMPLE_CUE, 600);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.albumTitle, 'Studio Sessions');
  assert.equal(parsed.albumPerformer, 'ZONYX');
  assert.equal(parsed.genre, 'Electronic');
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.discNumber, 2);
  assert.equal(parsed.discTotal, 3);
  assert.equal(parsed.primaryFileRef, 'album.flac');
  assert.equal(parsed.tracks.length, 3);
  assert.equal(parsed.tracks[1].index00Sec, 198);
  assert.equal(parsed.tracks[1].index01Sec, 200);
  // Piste 3 hérite du PERFORMER album quand absent
  assert.equal(parsed.tracks[2].performer, 'ZONYX');

  // Politique append-prev : piste 1 va jusqu'à INDEX 01 de piste 2 (200s)
  const rAppend = computeCueSplitRanges(parsed.tracks, 600, {
    pregapPolicy: 'append-prev',
    includeHiddenTrack: false,
  });
  assert.equal(rAppend[0].endSec, 200);
  assert.equal(rAppend[1].startSec, 200);
  assert.equal(rAppend[1].pregapSec, 2);

  // Politique skip : piste 1 s'arrête à INDEX 00 de piste 2 (198s) et piste 2 commence à 200s
  const rSkip = computeCueSplitRanges(parsed.tracks, 600, {
    pregapPolicy: 'skip',
    includeHiddenTrack: false,
  });
  assert.equal(rSkip[0].endSec, 198);
  assert.equal(rSkip[1].startSec, 200);

  // Politique prepend-next : piste 1 s'arrête à 198s et piste 2 commence à 198s
  const rPrepend = computeCueSplitRanges(parsed.tracks, 600, {
    pregapPolicy: 'prepend-next',
    includeHiddenTrack: false,
  });
  assert.equal(rPrepend[0].endSec, 198);
  assert.equal(rPrepend[1].startSec, 198);
});

test('Z-Splitter: détection et extraction piste cachée (HTOA)', () => {
  const htoaCue = `TITLE "Secret Album"
PERFORMER "Band"
FILE "cd.wav" WAVE
  TRACK 01 AUDIO
    TITLE "Track One"
    INDEX 00 00:00:00
    INDEX 01 00:35:00
  TRACK 02 AUDIO
    TITLE "Track Two"
    INDEX 01 04:00:00
`;
  const parsed = parseDetailedCueSheet(htoaCue, 500);
  assert.equal(parsed.errors.length, 0);
  assert.ok(parsed.hiddenTrack);
  assert.equal(parsed.hiddenTrack!.startSec, 0);
  assert.equal(parsed.hiddenTrack!.endSec, 35);

  const withHidden = computeCueSplitRanges(parsed.tracks, 500, {
    pregapPolicy: 'append-prev',
    includeHiddenTrack: true,
    hiddenTrack: parsed.hiddenTrack,
  });
  assert.equal(withHidden.length, 3);
  assert.equal(withHidden[0].isHiddenTrack, true);
  assert.equal(withHidden[0].trackNumber, 0);
  assert.equal(withHidden[0].durationSec, 35);
});

test('Z-Splitter: détection CUE invalide, timecodes hors bornes et incohérences temporelles', () => {
  assert.equal(parseCueTimecodeStrict('01:65:00'), null);
  assert.equal(parseCueTimecodeStrict('01:00:75'), null);
  assert.equal(secondsToCueTimecode(125), '02:05:00');

  // CUE vide
  assert.ok(parseDetailedCueSheet('   ').errors.length > 0);

  // Incohérences : INDEX 00 > INDEX 01, piste 2 avant piste 1, dépassement durée audio
  const badCue = `FILE "broken.wav" WAVE
  TRACK 01 AUDIO
    TITLE "T1"
    INDEX 00 02:00:00
    INDEX 01 01:00:00
  TRACK 02 AUDIO
    TITLE "T2"
    INDEX 01 00:30:00
  TRACK 03 AUDIO
    TITLE "T3"
    INDEX 01 10:00:00
`;
  const parsed = parseDetailedCueSheet(badCue, 300);
  assert.ok(parsed.errors.some((e) => e.includes('postérieur')));
  assert.ok(parsed.errors.some((e) => e.includes('Incohérence temporelle')));
  assert.ok(parsed.errors.some((e) => e.includes('dépasse la durée')));
});

test('Z-Splitter: nommage, extensions réelles, collisions et noms réservés Windows', () => {
  assert.equal(resolveSplitterOutputExtension('wav', 'auto'), 'wav');
  assert.equal(resolveSplitterOutputExtension('aiff', 'auto'), 'aiff');
  assert.equal(resolveSplitterOutputExtension('flac', 'auto'), 'flac');
  assert.equal(resolveSplitterOutputExtension('mp3', 'auto'), 'mp3');
  assert.equal(resolveSplitterOutputExtension('m4a', 'auto'), 'wav');
  assert.equal(resolveSplitterOutputExtension('ogg', 'flac'), 'flac');

  assert.equal(
    formatSplitTrackFileName(
      '{track} - {artist} - {title}',
      { trackNumber: 1, title: 'A/B:C?', performer: 'Artist' },
      'Album',
      'wav'
    ),
    '01 - Artist - A_B_C_.wav'
  );
  assert.equal(
    formatSplitTrackFileName('{track} - {title}', { trackNumber: 2, title: 'Intro', performer: '' }, 'Album', 'flac'),
    '02 - Intro.flac'
  );

  // Collisions intra-lot détectées dans le plan de prévisualisation
  const dupTracks = computeCueSplitRanges(
    [
      {
        trackNumber: 1,
        title: 'Same',
        performer: 'A',
        fileRef: 'x.wav',
        index00Timecode: null,
        index01Timecode: '00:00:00',
        index00Sec: null,
        index01Sec: 0,
        pregapCmdSec: 0,
        postgapCmdSec: 0,
      },
      {
        trackNumber: 2,
        title: 'Same',
        performer: 'A',
        fileRef: 'x.wav',
        index00Timecode: null,
        index01Timecode: '01:00:00',
        index00Sec: null,
        index01Sec: 60,
        pregapCmdSec: 0,
        postgapCmdSec: 0,
      },
    ],
    120,
    { pregapPolicy: 'append-prev', includeHiddenTrack: false }
  );
  const plan = buildSplitterPreviewPlan(dupTracks, '{artist} - {title}', 'Album', 'wav');
  assert.equal(plan.hasBlockingErrors, true);
  assert.equal(plan.collisionNames.length, 1);
  assert.equal(plan.items[0].collision, true);
  assert.equal(plan.items[1].collision, true);
});

test('Z-Splitter: câblage complet UI, menu Outils et commandes Rust', () => {
  const repoRoot = path.resolve(process.cwd());
  const topMenu = fs.readFileSync(path.join(repoRoot, 'src/components/TopMenuBar.tsx'), 'utf8');
  const appTsx = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  const mainRs = fs.readFileSync(path.join(repoRoot, 'src-tauri/src/main.rs'), 'utf8');

  assert.ok(topMenu.includes('onOpenZSplitter'), 'TopMenuBar doit exposer onOpenZSplitter');
  assert.ok(appTsx.includes('<ZSplitterModal'), 'App.tsx doit monter ZSplitterModal');
  assert.ok(mainRs.includes('splitter::zsplitter_execute'), 'main.rs doit enregistrer zsplitter_execute');
});
