import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  autoNumberDrafts,
  cloneTagFields,
  computeBatchDiffPreview,
  convertTagCase,
  detectBatchRenameCollisions,
  extractArtistTitleFromFilename,
  formatFilenameFromTags,
  isReservedWindowsFileName,
  parseTagsFromFilename,
  previewFilenameToTagsBatch,
  previewTagsToFilenameBatch,
  removeCustomFieldKey,
  sanitizeWindowsFileName,
  summarizeMultiCustomFields,
  upsertCustomFieldKey,
  type ZTagDraftItem,
} from './zTagTransforms';
import type { ZTagFields, ZTagFileRecord } from './zTagApi';
import { searchHdCovers, validateCoverImageBytes } from '../audio/cdMetadata';

function makeBaseFields(overrides: Partial<ZTagFields> = {}): ZTagFields {
  return {
    title: 'la morale',
    artist: 'ibra aka laristo',
    album: 'classiques',
    albumArtist: 'ibra',
    trackNumber: 1,
    trackTotal: 10,
    discNumber: 1,
    discTotal: 1,
    year: 2024,
    genre: 'rap',
    composer: '',
    comment: '',
    lyrics: '',
    customFields: [],
    ...overrides,
  };
}

function makeRecord(overrides: Partial<ZTagFileRecord> = {}): ZTagFileRecord {
  return {
    path: 'C:\\Music\\01 - track.wav',
    fileName: '01 - track.wav',
    extension: 'wav',
    formatLabel: 'WAV',
    writable: true,
    readOnlyFs: false,
    formatNote: 'WAV test',
    tagTypes: ['Id3v2'],
    id3v2Version: 3,
    durationSecs: 185,
    sampleRate: 44100,
    channels: 2,
    bitrateKbps: 1411,
    overallBitrateKbps: 1411,
    fields: makeBaseFields(),
    cover: null,
    error: null,
    ...overrides,
  };
}

test('Z-Tag: convertTagCase gère title, upper, lower et sentence avec accents FR', () => {
  assert.equal(convertTagCase('la morale (édition studio)', 'title'), 'La Morale (Édition Studio)');
  assert.equal(convertTagCase('été indien', 'upper'), 'ÉTÉ INDIEN');
  assert.equal(convertTagCase('AUDIO TOOLZ', 'lower'), 'audio toolz');
  assert.equal(convertTagCase('UN MATIN D’ÉTÉ', 'sentence'), 'Un matin d’été');
});

test('Z-Tag: formatFilenameFromTags et sanitizeWindowsFileName nettoient les caractères interdits', () => {
  assert.equal(sanitizeWindowsFileName('A/B:C*D?"E<F>G|...'), 'A_B_C_D__E_F_G_');
  const fields = makeBaseFields({
    trackNumber: 3,
    artist: 'Art:B / Guest',
    title: 'Morale?',
    album: 'Studio 2026',
    year: 2026,
  });
  const name = formatFilenameFromTags('%n - %a - %t', fields, 'flac');
  assert.equal(name, '03 - Art_B _ Guest - Morale_.flac');
});

test('Z-Tag: parseTagsFromFilename extrait correctement piste, artiste, album, année et titre', () => {
  const parsed = parseTagsFromFilename('%n - %a - %t', '04 - ZØNYX - Groove Session.mp3');
  assert.equal(parsed.trackNumber, 4);
  assert.equal(parsed.artist, 'ZØNYX');
  assert.equal(parsed.title, 'Groove Session');

  const parsedFull = parseTagsFromFilename('%a - %b (%y) - %n - %t', 'Daft Punk - Discovery (2001) - 01 - One More Time.flac');
  assert.equal(parsedFull.artist, 'Daft Punk');
  assert.equal(parsedFull.album, 'Discovery');
  assert.equal(parsedFull.year, 2001);
  assert.equal(parsedFull.trackNumber, 1);
  assert.equal(parsedFull.title, 'One More Time');

  assert.deepEqual(parseTagsFromFilename('%n - %a - %t', 'sans_correspondance.wav'), {});
});

test('Z-Tag: autoNumberDrafts numérote 1..N et renseigne trackTotal', () => {
  const drafts: ZTagDraftItem[] = [
    { path: 'a.wav', fields: makeBaseFields({ trackNumber: null, trackTotal: null }), coverAction: { action: 'keep' }, newFileName: null },
    { path: 'b.wav', fields: makeBaseFields({ trackNumber: null, trackTotal: null }), coverAction: { action: 'keep' }, newFileName: null },
    { path: 'c.wav', fields: makeBaseFields({ trackNumber: null, trackTotal: null }), coverAction: { action: 'keep' }, newFileName: null },
  ];
  const res = autoNumberDrafts(drafts, 1);
  assert.deepEqual(
    res.map((d) => [d.fields.trackNumber, d.fields.trackTotal]),
    [
      [1, 3],
      [2, 3],
      [3, 3],
    ]
  );
});

test('Z-Tag: computeBatchDiffPreview détecte champs, pochette, customFields et renommage', () => {
  const rec = makeRecord();
  const unchanged: Record<string, ZTagDraftItem> = {
    [rec.path]: {
      path: rec.path,
      fields: cloneTagFields(rec.fields),
      coverAction: { action: 'keep' },
      newFileName: null,
    },
  };
  assert.equal(computeBatchDiffPreview([rec], unchanged).length, 0);

  const modified: Record<string, ZTagDraftItem> = {
    [rec.path]: {
      path: rec.path,
      fields: {
        ...cloneTagFields(rec.fields),
        title: 'La Morale (Master)',
        year: 2026,
        customFields: [{ key: 'LABEL', value: 'Audio ToolZ' }],
      },
      coverAction: { action: 'set', mime: 'image/png', base64: 'AAAA' },
      newFileName: '01 - ibra aka laristo - La Morale (Master).wav',
    },
  };
  const diffs = computeBatchDiffPreview([rec], modified);
  assert.equal(diffs.length, 1);
  const changedFields = diffs[0].changes.map((c) => c.field);
  assert.ok(changedFields.includes('Titre'));
  assert.ok(changedFields.includes('Année'));
  assert.ok(changedFields.includes('Champs personnalisés'));
  assert.ok(changedFields.includes('Pochette'));
  assert.ok(changedFields.includes('Nom de fichier'));
});

test('Z-Tag: validateCoverImageBytes valide PNG/JPEG et rejette formats invalides ou > 12 Mo', () => {
  // En-tête PNG valide 600x600
  const png = new Uint8Array(32);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const dv = new DataView(png.buffer);
  dv.setUint32(16, 600, false);
  dv.setUint32(20, 600, false);
  const pngInfo = validateCoverImageBytes(png);
  assert.equal(pngInfo.mime, 'image/png');
  assert.equal(pngInfo.width, 600);
  assert.equal(pngInfo.height, 600);
  assert.ok(pngInfo.base64.length > 0);

  // En-tête JPEG SOF0 valide 1200x1200
  const jpg = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x11, 0x08,
    0x04, 0xb0, // height = 1200
    0x04, 0xb0, // width = 1200
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9,
  ]);
  const jpgInfo = validateCoverImageBytes(jpg);
  assert.equal(jpgInfo.mime, 'image/jpeg');
  assert.equal(jpgInfo.width, 1200);
  assert.equal(jpgInfo.height, 1200);

  // Fichier tronqué rejeté
  assert.throws(() => validateCoverImageBytes(new Uint8Array([0x00, 0x01, 0x02, 0x03])), /tronqué/);

  // Format invalide (>= 16 octets) rejeté
  assert.throws(() => validateCoverImageBytes(new Uint8Array(32).fill(0x41)), /JPEG ou PNG/);

  // Image > 12 Mo rejetée
  const huge = new Uint8Array(12 * 1024 * 1024 + 16);
  huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  assert.throws(() => validateCoverImageBytes(huge), /12 Mo/);
});

test('Z-Tag: mutualisation moteur pochettes HD Z-Ripper et branchement UI/Tauri', () => {
  assert.equal(typeof searchHdCovers, 'function');
  assert.ok(searchHdCovers.length >= 2, 'searchHdCovers doit rester rétrocompatible avec Z-Ripper (artist, album)');

  const repoRoot = path.resolve(process.cwd());
  const topMenu = fs.readFileSync(path.join(repoRoot, 'src/components/TopMenuBar.tsx'), 'utf8');
  const appTsx = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  const zTagModal = fs.readFileSync(path.join(repoRoot, 'src/components/ZTagModal.tsx'), 'utf8');
  const mainRs = fs.readFileSync(path.join(repoRoot, 'src-tauri/src/main.rs'), 'utf8');

  assert.ok(topMenu.includes('onOpenZTag'), 'TopMenuBar doit exposer onOpenZTag');
  assert.ok(appTsx.includes('<ZTagModal'), 'App.tsx doit monter ZTagModal');
  assert.ok(zTagModal.includes('searchHdCovers'), 'ZTagModal doit réutiliser searchHdCovers de cdMetadata.ts');
  assert.ok(mainRs.includes('tags::ztag_write_batch'), 'main.rs doit enregistrer les commandes ztag_*');
  assert.ok(mainRs.includes('tags::ztag_list_pending_recovery'), 'main.rs doit enregistrer ztag_list_pending_recovery');
});

test('Z-Tag: noms réservés Windows et détection de collisions intra-lot', () => {
  assert.equal(isReservedWindowsFileName('CON'), true);
  assert.equal(isReservedWindowsFileName('nul.wav'), true);
  assert.equal(isReservedWindowsFileName('COM3.mp3'), true);
  assert.equal(isReservedWindowsFileName('LPT9'), true);
  assert.equal(isReservedWindowsFileName('concert.wav'), false);

  assert.equal(sanitizeWindowsFileName('CON'), '_CON');
  assert.equal(sanitizeWindowsFileName('NUL'), '_NUL');

  const r1 = makeRecord({ path: 'C:\\Music\\a.wav', fileName: 'a.wav' });
  const r2 = makeRecord({ path: 'C:\\Music\\b.wav', fileName: 'b.wav' });
  const drafts: Record<string, ZTagDraftItem> = {
    [r1.path]: { path: r1.path, fields: cloneTagFields(r1.fields), coverAction: { action: 'keep' }, newFileName: 'Same.wav' },
    [r2.path]: { path: r2.path, fields: cloneTagFields(r2.fields), coverAction: { action: 'keep' }, newFileName: 'same.wav' },
  };
  const cols = detectBatchRenameCollisions([r1, r2], drafts);
  assert.equal(cols.length, 1);
  assert.equal(cols[0].reason, 'intra-batch');
  assert.equal(cols[0].sourcePaths.length, 2);
});

test('Z-Tag: champs personnalisés en multi-sélection préservent les champs spécifiques non modifiés', () => {
  const d1: ZTagDraftItem = {
    path: 'a.flac',
    fields: makeBaseFields({
      customFields: [
        { key: 'LABEL', value: 'ATZ' },
        { key: 'TRACK_ONLY_A', value: 'ValA' },
      ],
    }),
    coverAction: { action: 'keep' },
    newFileName: null,
  };
  const d2: ZTagDraftItem = {
    path: 'b.flac',
    fields: makeBaseFields({
      customFields: [
        { key: 'LABEL', value: 'Other' },
        { key: 'TRACK_ONLY_B', value: 'ValB' },
      ],
    }),
    coverAction: { action: 'keep' },
    newFileName: null,
  };

  const summary = summarizeMultiCustomFields([d1, d2]);
  const labelInfo = summary.find((s) => s.key === 'LABEL');
  const onlyA = summary.find((s) => s.key === 'TRACK_ONLY_A');
  const onlyB = summary.find((s) => s.key === 'TRACK_ONLY_B');
  assert.equal(labelInfo?.scope, 'common');
  assert.equal(labelInfo?.mixed, true);
  assert.equal(onlyA?.scope, 'specific');
  assert.equal(onlyA?.presentCount, 1);
  assert.equal(onlyB?.scope, 'specific');

  // Modifier LABEL sur le lot ne doit PAS effacer TRACK_ONLY_A ni TRACK_ONLY_B
  const f1After = upsertCustomFieldKey(d1.fields, 'LABEL', 'Unified');
  const f2After = upsertCustomFieldKey(d2.fields, 'LABEL', 'Unified');
  assert.ok(f1After.customFields.some((c) => c.key === 'LABEL' && c.value === 'Unified'));
  assert.ok(f1After.customFields.some((c) => c.key === 'TRACK_ONLY_A' && c.value === 'ValA'));
  assert.ok(f2After.customFields.some((c) => c.key === 'LABEL' && c.value === 'Unified'));
  assert.ok(f2After.customFields.some((c) => c.key === 'TRACK_ONLY_B' && c.value === 'ValB'));

  // Supprimer LABEL laisse les champs spécifiques intacts
  const f1Rem = removeCustomFieldKey(f1After, 'LABEL');
  assert.equal(f1Rem.customFields.length, 1);
  assert.equal(f1Rem.customFields[0].key, 'TRACK_ONLY_A');
});

test('Z-Tag Synchro: extractArtistTitleFromFilename couvre extensions, séparateurs, accents, tirets internes et ambiguïtés', () => {
  // Avec extension (exemple exact de la spécification)
  const r1 = extractArtistTitleFromFilename('Alden MagiX - Hardcore Lullaby.mp3', ' - ', 'artist-title');
  assert.equal(r1.extractedArtist, 'Alden MagiX');
  assert.equal(r1.extractedTitle, 'Hardcore Lullaby');
  assert.equal(r1.ambiguous, false);
  assert.equal(r1.error, null);

  // Sans extension
  const r2 = extractArtistTitleFromFilename('Alden MagiX - Hardcore Lullaby', ' - ', 'artist-title');
  assert.equal(r2.extractedArtist, 'Alden MagiX');
  assert.equal(r2.extractedTitle, 'Hardcore Lullaby');
  assert.equal(r2.ambiguous, false);

  // Séparateurs variés (en-dash, em-dash, _, ;, personnalisé)
  assert.equal(extractArtistTitleFromFilename('Édith Piaf – La Vie en Rose.flac', ' – ').extractedArtist, 'Édith Piaf');
  assert.equal(extractArtistTitleFromFilename('Édith Piaf — L’Été Indien.wav', ' — ').extractedTitle, 'L’Été Indien');
  assert.equal(extractArtistTitleFromFilename('Artiste_Titre.mp3', '_').extractedTitle, 'Titre');
  assert.equal(extractArtistTitleFromFilename('Artiste;Titre.ogg', ';').extractedArtist, 'Artiste');
  assert.equal(extractArtistTitleFromFilename('Artiste :: Titre.m4a', ' :: ').extractedTitle, 'Titre');

  // Sens de lecture inversé (Titre -> Artiste)
  const rev = extractArtistTitleFromFilename('Hardcore Lullaby - Alden MagiX.mp3', ' - ', 'title-artist');
  assert.equal(rev.extractedArtist, 'Alden MagiX');
  assert.equal(rev.extractedTitle, 'Hardcore Lullaby');

  // Titre contenant un tiret collé (non ambigu avec séparateur ' - ')
  const hyphenTitle = extractArtistTitleFromFilename('Alden MagiX - Hardcore-Lullaby.mp3', ' - ');
  assert.equal(hyphenTitle.extractedArtist, 'Alden MagiX');
  assert.equal(hyphenTitle.extractedTitle, 'Hardcore-Lullaby');
  assert.equal(hyphenTitle.ambiguous, false);

  // Plusieurs séparateurs -> marqué ambigu
  const multiSep = extractArtistTitleFromFilename('Alden MagiX - Hardcore Lullaby - Radio Edit.mp3', ' - ');
  assert.equal(multiSep.extractedArtist, 'Alden MagiX');
  assert.equal(multiSep.extractedTitle, 'Hardcore Lullaby - Radio Edit');
  assert.equal(multiSep.ambiguous, true);
  assert.ok(multiSep.error);

  // Artiste ou titre vide -> ambigu / non valide
  const emptyArtist = extractArtistTitleFromFilename(' - Hardcore Lullaby.mp3', ' - ');
  assert.equal(emptyArtist.ambiguous, true);
  assert.ok(emptyArtist.error);

  const emptyTitle = extractArtistTitleFromFilename('Alden MagiX - .mp3', ' - ');
  assert.equal(emptyTitle.ambiguous, true);
  assert.ok(emptyTitle.error);
});

test('Z-Tag Synchro: protection des métadonnées existantes, non-application des ambigus et collisions {artist} - {title}', () => {
  const rEmpty = makeRecord({
    path: 'C:\\Music\\Alden MagiX - Hardcore Lullaby.mp3',
    fileName: 'Alden MagiX - Hardcore Lullaby.mp3',
    extension: 'mp3',
    fields: makeBaseFields({ artist: '', title: '' }),
  });
  const rFilled = makeRecord({
    path: 'C:\\Music\\New Artist - New Title.mp3',
    fileName: 'New Artist - New Title.mp3',
    extension: 'mp3',
    fields: makeBaseFields({ artist: 'Existing Artist', title: 'Existing Title' }),
  });
  const rAmbig = makeRecord({
    path: 'C:\\Music\\A - B - C.mp3',
    fileName: 'A - B - C.mp3',
    extension: 'mp3',
    fields: makeBaseFields({ artist: '', title: '' }),
  });
  const drafts: Record<string, ZTagDraftItem> = {
    [rEmpty.path]: { path: rEmpty.path, fields: cloneTagFields(rEmpty.fields), coverAction: { action: 'keep' }, newFileName: null },
    [rFilled.path]: { path: rFilled.path, fields: cloneTagFields(rFilled.fields), coverAction: { action: 'keep' }, newFileName: null },
    [rAmbig.path]: { path: rAmbig.path, fields: cloneTagFields(rAmbig.fields), coverAction: { action: 'keep' }, newFileName: null },
  };

  // Mode empty-only : remplit rEmpty, protège rFilled, décoche rAmbig par défaut
  const pEmptyOnly = previewFilenameToTagsBatch([rEmpty, rFilled, rAmbig], drafts, {
    separator: ' - ',
    order: 'artist-title',
    overwriteMode: 'empty-only',
    overwriteConfirmed: false,
  });
  assert.equal(pEmptyOnly[0].defaultSelected, true);
  assert.equal(pEmptyOnly[0].proposedArtist, 'Alden MagiX');
  assert.equal(pEmptyOnly[1].willModifyArtist, false);
  assert.equal(pEmptyOnly[1].willModifyTitle, false);
  assert.equal(pEmptyOnly[1].defaultSelected, false);
  assert.equal(pEmptyOnly[2].ambiguous, true);
  assert.equal(pEmptyOnly[2].defaultSelected, false);

  // Mode overwrite sans confirmation : ne modifie toujours pas rFilled
  const pNoConfirm = previewFilenameToTagsBatch([rFilled], drafts, {
    separator: ' - ',
    order: 'artist-title',
    overwriteMode: 'overwrite',
    overwriteConfirmed: false,
  });
  assert.equal(pNoConfirm[0].willModifyArtist, false);

  // Mode overwrite AVEC confirmation : autorise le remplacement
  const pConfirmed = previewFilenameToTagsBatch([rFilled], drafts, {
    separator: ' - ',
    order: 'artist-title',
    overwriteMode: 'overwrite',
    overwriteConfirmed: true,
  });
  assert.equal(pConfirmed[0].willModifyArtist, true);
  assert.equal(pConfirmed[0].proposedArtist, 'New Artist');
  assert.equal(pConfirmed[0].defaultSelected, true);

  // Tags -> Nom de fichier avec modèle par défaut {artist} - {title} + détection de collision
  const c1 = makeRecord({
    path: 'C:\\Music\\track1.mp3',
    fileName: 'track1.mp3',
    extension: 'mp3',
    fields: makeBaseFields({ artist: 'Alden MagiX', title: 'Hardcore Lullaby' }),
  });
  const c2 = makeRecord({
    path: 'C:\\Music\\track2.mp3',
    fileName: 'track2.mp3',
    extension: 'mp3',
    fields: makeBaseFields({ artist: 'Alden MagiX', title: 'Hardcore Lullaby' }),
  });
  const cDrafts: Record<string, ZTagDraftItem> = {
    [c1.path]: { path: c1.path, fields: cloneTagFields(c1.fields), coverAction: { action: 'keep' }, newFileName: null },
    [c2.path]: { path: c2.path, fields: cloneTagFields(c2.fields), coverAction: { action: 'keep' }, newFileName: null },
  };
  const renameRows = previewTagsToFilenameBatch([c1, c2], cDrafts, '{artist} - {title}');
  assert.equal(renameRows[0].proposedFileName, 'Alden MagiX - Hardcore Lullaby.mp3');
  assert.equal(renameRows[0].collision, true);
  assert.equal(renameRows[0].defaultSelected, false);
  assert.equal(renameRows[1].collision, true);
});
