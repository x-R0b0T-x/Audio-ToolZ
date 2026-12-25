import test from 'node:test';
import assert from 'node:assert/strict';
import type { CdReleaseCandidate } from '../audio/cdMetadata';
import type { ZTagFields, ZTagFileRecord } from './zTagApi';
import { cloneTagFields, type ZTagDraftItem } from './zTagTransforms';
import {
  applyTracklistMatchesToDrafts,
  makeTrackKey,
  matchFilesToReleaseTracks,
  normalizeTrackTitle,
  searchOnlineMetadataCombined,
} from './zTagTrackMatcher';

function makeFields(overrides: Partial<ZTagFields> = {}): ZTagFields {
  return {
    title: '',
    artist: '',
    album: '',
    albumArtist: '',
    trackNumber: null,
    trackTotal: null,
    discNumber: null,
    discTotal: null,
    year: null,
    genre: '',
    composer: '',
    comment: '',
    lyrics: '',
    customFields: [],
    ...overrides,
  };
}

function makeRec(fileName: string, fields: Partial<ZTagFields> = {}): ZTagFileRecord {
  const path = `C:\\Music\\${fileName}`;
  return {
    path,
    fileName,
    extension: fileName.split('.').pop() ?? 'mp3',
    formatLabel: 'MP3',
    writable: true,
    readOnlyFs: false,
    formatNote: 'MP3',
    tagTypes: ['ID3v2'],
    id3v2Version: 3,
    durationSecs: 200,
    sampleRate: 44100,
    channels: 2,
    bitrateKbps: 320,
    overallBitrateKbps: 320,
    fields: makeFields(fields),
    cover: null,
    error: null,
  };
}

function makeDrafts(records: ZTagFileRecord[]): Record<string, ZTagDraftItem> {
  const out: Record<string, ZTagDraftItem> = {};
  for (const r of records) {
    out[r.path] = {
      path: r.path,
      fields: cloneTagFields(r.fields),
      coverAction: { action: 'keep' },
      newFileName: null,
    };
  }
  return out;
}

const COMPIL_RELEASE: CdReleaseCandidate = {
  id: 'rel-va-1',
  source: 'musicbrainz',
  artist: 'Various Artists',
  album: 'For DJs Only 2003',
  year: '2003',
  genre: 'House',
  coverUrl: 'https://example.invalid/cover.jpg',
  discCount: 1,
  trackCount: 7,
  tracks: [
    { number: 1, discNumber: 1, discTotal: 1, trackTotal: 7, title: 'Dark Beat', artist: 'Oscar G. & Ralph Falcon' },
    { number: 2, discNumber: 1, discTotal: 1, trackTotal: 7, title: 'Two', artist: 'Motel Connection' },
    { number: 3, discNumber: 1, discTotal: 1, trackTotal: 7, title: 'Hardcore-Lullaby', artist: 'Alden MagiX' },
    { number: 4, discNumber: 1, discTotal: 1, trackTotal: 7, title: 'L’Été Indien!', artist: 'Joe Dassin' },
    { number: 5, discNumber: 1, discTotal: 1, trackTotal: 7, title: 'Familiar Feelings (Timo Maas Mix)', artist: 'Moloko' },
    { number: 6, discNumber: 1, discTotal: 1, trackTotal: 7, title: 'Time', artist: 'Taky Rary' },
    { number: 7, discNumber: 1, discTotal: 1, trackTotal: 7, title: 'On The Road Again', artist: 'Rockets' },
  ],
};

test('TrackMatcher: fichiers dans le désordre et sélection partielle (pistes 4 et 7) jamais appariés par position', () => {
  const f7 = makeRec('unknown_a.mp3', { trackNumber: 7 });
  const f4 = makeRec('unknown_b.mp3', { trackNumber: 4 });
  const report = matchFilesToReleaseTracks([f7, f4], makeDrafts([f7, f4]), COMPIL_RELEASE);

  assert.equal(report.rows[0].matchedTrack?.number, 7);
  assert.equal(report.rows[0].matchedTrack?.title, 'On The Road Again');
  assert.equal(report.rows[0].confidence, 'exact-number');
  assert.equal(report.rows[0].defaultSelected, true);

  assert.equal(report.rows[1].matchedTrack?.number, 4);
  assert.equal(report.rows[1].matchedTrack?.title, 'L’Été Indien!');
  assert.equal(report.rows[1].confidence, 'exact-number');

  // 5 pistes manquantes signalées
  assert.equal(report.missingTracks.length, 5);
  assert.equal(report.hasDuplicates, false);
});

test('TrackMatcher: accents, ponctuation différente et titres contenant des tirets', () => {
  assert.equal(normalizeTrackTitle("L'Été Indien !"), 'lete indien');
  const fAcc = makeRec('a.flac', { title: "L'ete   indien" });
  const fDash = makeRec('b.flac', { title: 'Hardcore-Lullaby' });
  const report = matchFilesToReleaseTracks([fAcc, fDash], makeDrafts([fAcc, fDash]), COMPIL_RELEASE);

  assert.equal(report.rows[0].matchedTrack?.number, 4);
  assert.equal(report.rows[0].confidence, 'exact-title');
  assert.equal(report.rows[0].defaultSelected, true);

  assert.equal(report.rows[1].matchedTrack?.number, 3);
  assert.equal(report.rows[1].confidence, 'exact-title');
  assert.equal(report.rows[1].defaultSelected, true);
});

test('TrackMatcher: album multi-disques avec nombres de pistes différents par disque', () => {
  const multiDisc: CdReleaseCandidate = {
    id: 'rel-md',
    source: 'itunes',
    artist: 'Daft Punk',
    album: 'Alive Deluxe',
    year: '2007',
    genre: 'Electronic',
    coverUrl: '',
    discCount: 2,
    trackCount: 5,
    tracks: [
      { number: 1, discNumber: 1, discTotal: 2, trackTotal: 3, title: 'Robot Rock', artist: 'Daft Punk' },
      { number: 2, discNumber: 1, discTotal: 2, trackTotal: 3, title: 'Touch It', artist: 'Daft Punk' },
      { number: 3, discNumber: 1, discTotal: 2, trackTotal: 3, title: 'Television Rules', artist: 'Daft Punk' },
      { number: 1, discNumber: 2, discTotal: 2, trackTotal: 2, title: 'Encore Human', artist: 'Daft Punk' },
      { number: 2, discNumber: 2, discTotal: 2, trackTotal: 2, title: 'Together', artist: 'Daft Punk' },
    ],
  };

  const d2t1 = makeRec('disc2_01.mp3', { discNumber: 2, trackNumber: 1 });
  const d1t1 = makeRec('disc1_01.mp3', { discNumber: 1, trackNumber: 1 });
  const noDisc = makeRec('mystery.mp3', { trackNumber: 1 }); // pas de discNumber ni de titre -> ne doit PAS deviner !

  const records = [d2t1, d1t1, noDisc];
  const drafts = makeDrafts(records);
  const report = matchFilesToReleaseTracks(records, drafts, multiDisc);

  assert.equal(report.rows[0].matchedTrackKey, 'D2-T01');
  assert.equal(report.rows[0].matchedTrack?.trackTotal, 2);
  assert.equal(report.rows[1].matchedTrackKey, 'D1-T01');
  assert.equal(report.rows[1].matchedTrack?.trackTotal, 3);
  assert.equal(report.rows[2].matchedTrack, null);
  assert.equal(report.rows[2].confidence, 'unmatched');
  assert.equal(report.rows[2].defaultSelected, false);

  // Vérifie écriture distincte discNumber/discTotal/trackNumber/trackTotal
  const selected = new Set([d2t1.path, d1t1.path]);
  const { nextDrafts } = applyTracklistMatchesToDrafts(records, drafts, multiDisc, report.rows, selected, {
    overwriteExisting: false,
  });
  assert.equal(nextDrafts[d2t1.path].fields.discNumber, 2);
  assert.equal(nextDrafts[d2t1.path].fields.discTotal, 2);
  assert.equal(nextDrafts[d2t1.path].fields.trackNumber, 1);
  assert.equal(nextDrafts[d2t1.path].fields.trackTotal, 2);
  assert.equal(nextDrafts[d1t1.path].fields.trackTotal, 3);
});

test('TrackMatcher: compilation Various Artists distingue Album Artist et Artist individuel + protège tags existants', () => {
  const f1 = makeRec('01.mp3', { trackNumber: 1, artist: '', title: '' });
  const f2 = makeRec('02.mp3', { trackNumber: 2, artist: 'Mon Artiste Existant', title: 'Mon Titre Existant' });
  const records = [f1, f2];
  const drafts = makeDrafts(records);
  const report = matchFilesToReleaseTracks(records, drafts, COMPIL_RELEASE);

  // f2 a un titre existant radicalement différent de "Two" -> rétrogradé en suggestion à confirmer !
  assert.equal(report.rows[1].confidence, 'suggested');
  assert.equal(report.rows[1].defaultSelected, false);

  // Application avec protection (overwriteExisting: false) sur les deux fichiers confirmés
  const { nextDrafts } = applyTracklistMatchesToDrafts(
    records,
    drafts,
    COMPIL_RELEASE,
    report.rows,
    new Set([f1.path, f2.path]),
    { overwriteExisting: false }
  );

  // f1 : Album Artist = Various Artists, Artist = artiste propre de la piste !
  assert.equal(nextDrafts[f1.path].fields.albumArtist, 'Various Artists');
  assert.equal(nextDrafts[f1.path].fields.artist, 'Oscar G. & Ralph Falcon');
  assert.equal(nextDrafts[f1.path].fields.title, 'Dark Beat');

  // f2 : artist et title déjà renseignés restent INTACTS !
  assert.equal(nextDrafts[f2.path].fields.artist, 'Mon Artiste Existant');
  assert.equal(nextDrafts[f2.path].fields.title, 'Mon Titre Existant');
  assert.equal(nextDrafts[f2.path].fields.album, 'For DJs Only 2003');
  assert.equal(nextDrafts[f2.path].fields.albumArtist, 'Various Artists');
});

test('TrackMatcher: titres ambigus, doublons, pistes supplémentaires et association manuelle préservée', () => {
  const ambigRelease: CdReleaseCandidate = {
    id: 'rel-amb',
    source: 'musicbrainz',
    artist: 'Artist',
    album: 'Versions',
    year: '2024',
    genre: 'Tech',
    coverUrl: '',
    discCount: 1,
    tracks: [
      { number: 1, discNumber: 1, discTotal: 1, trackTotal: 2, title: 'Intro', artist: 'Artist' },
      { number: 2, discNumber: 1, discTotal: 1, trackTotal: 2, title: 'Intro', artist: 'Artist' },
    ],
  };

  // Homonymes -> ambigu, aucune association auto
  const fAmb = makeRec('intro.mp3', { title: 'Intro' });
  const rAmb = matchFilesToReleaseTracks([fAmb], makeDrafts([fAmb]), ambigRelease);
  assert.equal(rAmb.rows[0].confidence, 'ambiguous');
  assert.equal(rAmb.rows[0].matchedTrack, null);
  assert.equal(rAmb.rows[0].defaultSelected, false);

  // Fichiers supplémentaires (3 fichiers pour 2 pistes) + doublon manuel détecté
  const a = makeRec('a.mp3');
  const b = makeRec('b.mp3');
  const c = makeRec('c.mp3');
  const rDup = matchFilesToReleaseTracks([a, b, c], makeDrafts([a, b, c]), ambigRelease, {
    [a.path]: makeTrackKey(ambigRelease.tracks![0]),
    [b.path]: makeTrackKey(ambigRelease.tracks![0]), // même piste D1-T01 !
    [c.path]: null, // laissé volontairement sans correspondance
  });
  assert.equal(rDup.hasDuplicates, true);
  assert.deepEqual(rDup.duplicateTrackKeys, ['D1-T01']);
  assert.equal(rDup.rows[0].duplicate, true);
  assert.equal(rDup.rows[1].duplicate, true);
  assert.equal(rDup.rows[2].matchedTrack, null);
  assert.ok(rDup.extraFilesWarning?.includes('3 fichiers sélectionnés'));

  // Correction manuelle du doublon : b -> D1-T02 (respecté et jamais écrasé)
  const rFixed = matchFilesToReleaseTracks([a, b, c], makeDrafts([a, b, c]), ambigRelease, {
    [a.path]: 'D1-T01',
    [b.path]: 'D1-T02',
    [c.path]: null,
  });
  assert.equal(rFixed.hasDuplicates, false);
  assert.equal(rFixed.rows[0].confidence, 'manual');
  assert.equal(rFixed.rows[1].confidence, 'manual');
  assert.equal(rFixed.rows[1].matchedTrackKey, 'D1-T02');
});

test('TrackMatcher: recherche en ligne combinée (succès, partiel, erreur réseau, 0 résultat)', async () => {
  let mbCalledWith: [string, string] | null = null;

  // 1. Succès complet + parsing "Artiste - Album" vers MusicBrainz
  const ok = await searchOnlineMetadataCombined('Daft Punk - Discovery', {
    searchItunesFn: async () => [{ ...COMPIL_RELEASE, id: 'it-1', source: 'itunes' }],
    searchMusicBrainzFn: async (artist, album) => {
      mbCalledWith = [artist, album];
      return [{ ...COMPIL_RELEASE, id: 'mb-1', source: 'musicbrainz' }];
    },
  });
  assert.deepEqual(mbCalledWith, ['Daft Punk', 'Discovery']);
  assert.equal(ok.results.length, 2);
  assert.equal(ok.warnings.length, 0);
  assert.equal(ok.networkError, null);

  // 2. Succès partiel (MusicBrainz échoue, Apple Music réussit)
  const partial = await searchOnlineMetadataCombined('Discovery', {
    searchItunesFn: async () => [{ ...COMPIL_RELEASE, id: 'it-2', source: 'itunes' }],
    searchMusicBrainzFn: async () => {
      throw new Error('HTTP 503');
    },
  });
  assert.equal(partial.results.length, 1);
  assert.equal(partial.networkError, null);
  assert.equal(partial.warnings.length, 1);
  assert.match(partial.warnings[0], /MusicBrainz indisponible/);

  // 3. Échec réseau total (les 2 services échouent)
  const fail = await searchOnlineMetadataCombined('Discovery', {
    searchItunesFn: async () => {
      throw new Error('Network down');
    },
    searchMusicBrainzFn: async () => {
      throw new Error('Timeout');
    },
  });
  assert.equal(fail.results.length, 0);
  assert.ok(fail.networkError);
  assert.match(fail.networkError!, /Services de métadonnées indisponibles/);

  // 4. Absence de résultat (les 2 services répondent vide -> aucune erreur réseau)
  const empty = await searchOnlineMetadataCombined('InconnuXYZ', {
    searchItunesFn: async () => [],
    searchMusicBrainzFn: async () => [],
  });
  assert.equal(empty.results.length, 0);
  assert.equal(empty.warnings.length, 0);
  assert.equal(empty.networkError, null);
});
