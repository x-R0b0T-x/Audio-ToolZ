/**
 * Moteur pur et testable d'appariement intelligent des tracklists et de recherche en ligne pour Z-Tag (LOT 4.2).
 *
 * Règles impératives :
 * 1. Jamais d'association par simple position dans la sélection.
 * 2. Ordre de priorité strict : (discNumber + trackNumber) -> titre normalisé exact -> suggestion floue -> aucune.
 * 3. Jamais d'application automatique d'une correspondance incertaine ou ambiguë.
 * 4. Respect strict des surcharges manuelles utilisateur, détection des doublons et protection des tags existants.
 * 5. Distinction stricte Album Artist (ex. Various Artists) vs Artist (artiste propre à chaque piste).
 */

import {
  searchItunes,
  searchMusicBrainz,
  type CdReleaseCandidate,
  type CdReleaseTrack,
} from '../audio/cdMetadata';
import type { ZTagFileRecord } from './zTagApi';
import { cloneTagFields, type ZTagDraftItem } from './zTagTransforms';

export type TrackMatchConfidence =
  | 'manual'
  | 'exact-number'
  | 'exact-title'
  | 'suggested'
  | 'ambiguous'
  | 'unmatched';

export interface ZTagTrackMatchRow {
  path: string;
  fileName: string;
  existingDisc: number | null;
  existingTrack: number | null;
  existingTitle: string;
  existingArtist: string;
  matchedTrackKey: string | null;
  matchedTrack: CdReleaseTrack | null;
  confidence: TrackMatchConfidence;
  similarityScore: number;
  anomaly: string | null;
  duplicate: boolean;
  defaultSelected: boolean;
}

export interface ZTagTrackMatchReport {
  rows: ZTagTrackMatchRow[];
  hasDuplicates: boolean;
  duplicateTrackKeys: string[];
  missingTracks: CdReleaseTrack[];
  unmatchedFileCount: number;
  extraFilesWarning: string | null;
}

export function makeTrackKey(track: CdReleaseTrack): string {
  const d = track.discNumber && track.discNumber > 0 ? track.discNumber : 1;
  return `D${d}-T${String(track.number).padStart(2, '0')}`;
}

/**
 * Normalisation conservatrice d'un titre :
 * - ignore casse, accents, apostrophes typographiques, ponctuation mineure et espaces superflus ;
 * - conserve les chiffres, mots significatifs et tirets internes (normalisés en espace unique pour comparaison).
 */
export function normalizeTrackTitle(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[^\p{L}\p{N}\-\s]/gu, ' ')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForSimilarity(raw: string): string {
  return normalizeTrackTitle(raw).replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

function isGenericTrackTitle(norm: string): boolean {
  return !norm || /^(track|piste|audio)\s*\d+$/.test(norm);
}

/** Extrait un titre candidat depuis un nom de fichier lorsqu'aucun tag titre n'est renseigné. */
export function extractCandidateTitleFromFileName(fileName: string): string {
  const base = fileName
    .trim()
    .replace(/\.(mp3|flac|wav|aiff|aif|m4a|mp4|ogg|opus|ape|wma)$/i, '')
    .trim();
  // Retire un préfixe "1-02 - ", "01 - ", "01. "
  const withoutPrefix = base.replace(/^(?:\d+\s*[-.]\s*)?\d{1,3}\s*[-._)]\s*/, '').trim();
  const sepParts = withoutPrefix.split(/\s+[-–—]\s+/);
  if (sepParts.length >= 2) {
    return sepParts.slice(1).join(' - ').trim();
  }
  return withoutPrefix;
}

/** Similarité combinée Dice-bigrammes + recouvrement de jetons dans [0, 1]. */
export function computeTitleSimilarity(a: string, b: string): number {
  const na = normalizeForSimilarity(a);
  const nb = normalizeForSimilarity(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const bigrams = (s: string): Map<string, number> => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const bg = s.slice(i, i + 2);
      m.set(bg, (m.get(bg) ?? 0) + 1);
    }
    return m;
  };
  const ba = bigrams(na);
  const bb = bigrams(nb);
  let inter = 0;
  let totalA = 0;
  let totalB = 0;
  for (const v of ba.values()) totalA += v;
  for (const v of bb.values()) totalB += v;
  for (const [k, v] of ba.entries()) {
    const vb = bb.get(k);
    if (vb) inter += Math.min(v, vb);
  }
  const dice = totalA + totalB > 0 ? (2 * inter) / (totalA + totalB) : 0;

  const ta = new Set(na.split(' ').filter(Boolean));
  const tb = new Set(nb.split(' ').filter(Boolean));
  let tokInter = 0;
  for (const t of ta) {
    if (tb.has(t)) tokInter++;
  }
  const jaccard = ta.size + tb.size - tokInter > 0 ? tokInter / (ta.size + tb.size - tokInter) : 0;
  return 0.6 * dice + 0.4 * jaccard;
}

/**
 * Apparie les fichiers sélectionnés aux pistes d'un album en ligne sans jamais recourir à l'index de position.
 * `manualOverrides` :
 * - clé absente : appariement automatique ;
 * - valeur `null` : utilisateur a explicitement choisi "Aucune correspondance" ;
 * - valeur `string` : `trackKey` choisi manuellement par l'utilisateur (jamais écrasé).
 */
export function matchFilesToReleaseTracks(
  records: ZTagFileRecord[],
  drafts: Record<string, ZTagDraftItem>,
  release: CdReleaseCandidate,
  manualOverrides: Record<string, string | null> = {}
): ZTagTrackMatchReport {
  const tracks = release.tracks ?? [];
  const trackByKey = new Map<string, CdReleaseTrack>();
  const tracksByNumber = new Map<string, CdReleaseTrack[]>();
  const tracksByNormTitle = new Map<string, CdReleaseTrack[]>();

  let maxDisc = release.discCount && release.discCount > 0 ? release.discCount : 1;
  for (const tr of tracks) {
    const dn = tr.discNumber && tr.discNumber > 0 ? tr.discNumber : 1;
    if (dn > maxDisc) maxDisc = dn;
    const key = makeTrackKey(tr);
    trackByKey.set(key, tr);

    const numKey = `${dn}:${tr.number}`;
    const numArr = tracksByNumber.get(numKey) ?? [];
    numArr.push(tr);
    tracksByNumber.set(numKey, numArr);

    const nt = normalizeTrackTitle(tr.title);
    if (nt) {
      const tArr = tracksByNormTitle.get(nt) ?? [];
      tArr.push(tr);
      tracksByNormTitle.set(nt, tArr);
    }
  }
  const isMultiDisc = maxDisc > 1;

  // Vérifie si plusieurs fichiers de la sélection revendiquent le même (disc, track)
  const fileNumCounts = new Map<string, number>();
  for (const rec of records) {
    const f = drafts[rec.path]?.fields ?? rec.fields;
    if (f.trackNumber != null && f.trackNumber > 0) {
      const dn = isMultiDisc ? f.discNumber : (f.discNumber ?? 1);
      if (dn != null && dn > 0) {
        const k = `${dn}:${f.trackNumber}`;
        fileNumCounts.set(k, (fileNumCounts.get(k) ?? 0) + 1);
      }
    }
  }

  const rows: ZTagTrackMatchRow[] = records.map((rec) => {
    const f = drafts[rec.path]?.fields ?? rec.fields;
    const existingDisc = f.discNumber ?? null;
    const existingTrack = f.trackNumber ?? null;
    const existingTitle = f.title.trim();
    const existingArtist = f.artist.trim();

    // 0. Override manuel utilisateur : toujours respecté, jamais écrasé
    if (Object.prototype.hasOwnProperty.call(manualOverrides, rec.path)) {
      const ov = manualOverrides[rec.path];
      if (ov === null) {
        return {
          path: rec.path,
          fileName: rec.fileName,
          existingDisc,
          existingTrack,
          existingTitle,
          existingArtist,
          matchedTrackKey: null,
          matchedTrack: null,
          confidence: 'unmatched',
          similarityScore: 0,
          anomaly: 'Laissé sans correspondance par l’utilisateur.',
          duplicate: false,
          defaultSelected: false,
        };
      }
      const chosen = trackByKey.get(ov) ?? null;
      return {
        path: rec.path,
        fileName: rec.fileName,
        existingDisc,
        existingTrack,
        existingTitle,
        existingArtist,
        matchedTrackKey: chosen ? makeTrackKey(chosen) : null,
        matchedTrack: chosen,
        confidence: chosen ? 'manual' : 'unmatched',
        similarityScore: chosen ? 1 : 0,
        anomaly: chosen ? null : 'Piste manuelle introuvable dans cette édition.',
        duplicate: false,
        defaultSelected: Boolean(chosen),
      };
    }

    const candidateTitle = existingTitle || extractCandidateTitleFromFileName(rec.fileName);
    const normCandidate = normalizeTrackTitle(candidateTitle);

    // 1. Priorité 1 : discNumber + trackNumber exacts et fiables
    if (existingTrack != null && existingTrack > 0) {
      const effectiveDisc = isMultiDisc ? existingDisc : (existingDisc ?? 1);
      if (effectiveDisc != null && effectiveDisc > 0) {
        const numKey = `${effectiveDisc}:${existingTrack}`;
        const matches = tracksByNumber.get(numKey) ?? [];
        const fileNumUnique = (fileNumCounts.get(numKey) ?? 0) === 1;
        if (matches.length === 1 && fileNumUnique) {
          const tr = matches[0];
          const sim = existingTitle && !isGenericTrackTitle(normalizeTrackTitle(existingTitle))
            ? computeTitleSimilarity(existingTitle, tr.title)
            : 1;
          if (sim < 0.25) {
            // Numéro identique mais titre existant radicalement différent -> suggestion à confirmer
            return {
              path: rec.path,
              fileName: rec.fileName,
              existingDisc,
              existingTrack,
              existingTitle,
              existingArtist,
              matchedTrackKey: makeTrackKey(tr),
              matchedTrack: tr,
              confidence: 'suggested',
              similarityScore: sim,
              anomaly: 'N° de piste correspondant mais titre existant très différent (vérification requise).',
              duplicate: false,
              defaultSelected: false,
            };
          }
          return {
            path: rec.path,
            fileName: rec.fileName,
            existingDisc,
            existingTrack,
            existingTitle,
            existingArtist,
            matchedTrackKey: makeTrackKey(tr),
            matchedTrack: tr,
            confidence: 'exact-number',
            similarityScore: sim,
            anomaly: null,
            duplicate: false,
            defaultSelected: true,
          };
        }
      }
    }

    // 2. Priorité 2 : Correspondance exacte du titre normalisé
    if (normCandidate && !isGenericTrackTitle(normCandidate)) {
      const exactTitleMatches = tracksByNormTitle.get(normCandidate) ?? [];
      if (exactTitleMatches.length === 1) {
        const tr = exactTitleMatches[0];
        return {
          path: rec.path,
          fileName: rec.fileName,
          existingDisc,
          existingTrack,
          existingTitle,
          existingArtist,
          matchedTrackKey: makeTrackKey(tr),
          matchedTrack: tr,
          confidence: 'exact-title',
          similarityScore: 1,
          anomaly: null,
          duplicate: false,
          defaultSelected: true,
        };
      }
      if (exactTitleMatches.length > 1) {
        // Si un discNumber ou trackNumber départage proprement les pistes homonymes
        const narrowed = exactTitleMatches.filter(
          (tr) =>
            (existingDisc != null && (tr.discNumber ?? 1) === existingDisc) ||
            (existingTrack != null && tr.number === existingTrack)
        );
        if (narrowed.length === 1) {
          const tr = narrowed[0];
          return {
            path: rec.path,
            fileName: rec.fileName,
            existingDisc,
            existingTrack,
            existingTitle,
            existingArtist,
            matchedTrackKey: makeTrackKey(tr),
            matchedTrack: tr,
            confidence: 'exact-title',
            similarityScore: 1,
            anomaly: null,
            duplicate: false,
            defaultSelected: true,
          };
        }
        return {
          path: rec.path,
          fileName: rec.fileName,
          existingDisc,
          existingTrack,
          existingTitle,
          existingArtist,
          matchedTrackKey: null,
          matchedTrack: null,
          confidence: 'ambiguous',
          similarityScore: 1,
          anomaly: `Titre homonyme présent ${exactTitleMatches.length} fois dans l’album (sélection manuelle requise).`,
          duplicate: false,
          defaultSelected: false,
        };
      }

      // 3. Priorité 3 : Correspondance approximative (suggestion uniquement, jamais cochée par défaut)
      const scored = tracks
        .map((tr) => ({ tr, score: computeTitleSimilarity(candidateTitle, tr.title) }))
        .sort((a, b) => b.score - a.score);
      const best = scored[0];
      const second = scored[1];
      if (best && best.score >= 0.62) {
        if (second && best.score - second.score < 0.08) {
          return {
            path: rec.path,
            fileName: rec.fileName,
            existingDisc,
            existingTrack,
            existingTitle,
            existingArtist,
            matchedTrackKey: null,
            matchedTrack: null,
            confidence: 'ambiguous',
            similarityScore: best.score,
            anomaly: 'Plusieurs pistes proches détectées (association ambiguë).',
            duplicate: false,
            defaultSelected: false,
          };
        }
        return {
          path: rec.path,
          fileName: rec.fileName,
          existingDisc,
          existingTrack,
          existingTitle,
          existingArtist,
          matchedTrackKey: makeTrackKey(best.tr),
          matchedTrack: best.tr,
          confidence: 'suggested',
          similarityScore: best.score,
          anomaly: `Suggestion approximative (${Math.round(best.score * 100)} %) — confirmation requise.`,
          duplicate: false,
          defaultSelected: false,
        };
      }
    }

    // 4. Priorité 4 : Aucune association automatique
    return {
      path: rec.path,
      fileName: rec.fileName,
      existingDisc,
      existingTrack,
      existingTitle,
      existingArtist,
      matchedTrackKey: null,
      matchedTrack: null,
      confidence: 'unmatched',
      similarityScore: 0,
      anomaly:
        isMultiDisc && existingTrack != null && existingDisc == null
          ? 'Album multi-disques : numéro de disque manquant et titre non reconnu.'
          : 'Aucune piste fiable trouvée.',
      duplicate: false,
      defaultSelected: false,
    };
  });

  // Détection des doublons (une même piste attribuée à plusieurs fichiers)
  const keyCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.matchedTrackKey) {
      keyCounts.set(row.matchedTrackKey, (keyCounts.get(row.matchedTrackKey) ?? 0) + 1);
    }
  }
  const duplicateTrackKeys: string[] = [];
  for (const [k, count] of keyCounts.entries()) {
    if (count > 1) duplicateTrackKeys.push(k);
  }
  const dupSet = new Set(duplicateTrackKeys);

  const finalRows = rows.map((row) => {
    if (row.matchedTrackKey && dupSet.has(row.matchedTrackKey)) {
      return {
        ...row,
        duplicate: true,
        defaultSelected: false,
        anomaly: `Doublon : la piste ${row.matchedTrackKey} est attribuée à plusieurs fichiers.`,
      };
    }
    return row;
  });

  const assignedKeys = new Set(finalRows.map((r) => r.matchedTrackKey).filter((k): k is string => Boolean(k)));
  const missingTracks = tracks.filter((tr) => !assignedKeys.has(makeTrackKey(tr)));
  const unmatchedFileCount = finalRows.filter((r) => !r.matchedTrack).length;
  const extraFilesWarning =
    records.length > tracks.length
      ? `${records.length} fichiers sélectionnés pour ${tracks.length} pistes dans l’album (${records.length - tracks.length} fichier(s) supplémentaire(s)).`
      : null;

  return {
    rows: finalRows,
    hasDuplicates: duplicateTrackKeys.length > 0,
    duplicateTrackKeys,
    missingTracks,
    unmatchedFileCount,
    extraFilesWarning,
  };
}

function isVariousArtistsLabel(name: string): boolean {
  const n = normalizeTrackTitle(name);
  return n === 'various artists' || n === 'various' || n === 'artistes divers' || n === 'multi-artistes' || n === 'va';
}

/**
 * Applique les associations validées aux brouillons en distinguant strictement :
 * - `albumArtist` : artiste global de l'album (ex. Various Artists).
 * - `artist` : artiste propre à la piste (jamais remplacé par Various Artists si la piste a son propre artiste).
 * - Protection stricte des champs déjà renseignés lorsque `overwriteExisting === false`.
 */
export function applyTracklistMatchesToDrafts(
  records: ZTagFileRecord[],
  drafts: Record<string, ZTagDraftItem>,
  release: CdReleaseCandidate,
  rows: ZTagTrackMatchRow[],
  selectedPaths: Set<string>,
  options: { overwriteExisting: boolean; includeAlbumOnlyForUnmatched?: boolean }
): { nextDrafts: Record<string, ZTagDraftItem>; appliedCount: number } {
  const nextDrafts: Record<string, ZTagDraftItem> = { ...drafts };
  const parsedYear = release.year ? parseInt(release.year, 10) : null;
  const validYear = parsedYear && Number.isFinite(parsedYear) ? parsedYear : null;
  const albumArtistGlobal = release.artist.trim();
  const overwrite = options.overwriteExisting;

  const setStr = (current: string, incoming: string) =>
    incoming.trim() && (overwrite || !current.trim()) ? incoming.trim() : current;

  let appliedCount = 0;
  for (const row of rows) {
    if (!selectedPaths.has(row.path) || row.duplicate) continue;
    const rec = records.find((r) => r.path === row.path);
    if (!rec) continue;
    const tr = row.matchedTrack;
    if (!tr && !options.includeAlbumOnlyForUnmatched) continue;

    const existingDraft = nextDrafts[rec.path] ?? {
      path: rec.path,
      fields: cloneTagFields(rec.fields),
      coverAction: { action: 'keep' as const },
      newFileName: null,
    };
    const f = cloneTagFields(existingDraft.fields);

    // Champs globaux d'album
    f.album = setStr(f.album, release.album);
    f.albumArtist = setStr(f.albumArtist, albumArtistGlobal);
    f.genre = setStr(f.genre, release.genre);
    if (validYear && (overwrite || f.year == null)) {
      f.year = validYear;
    }

    if (tr) {
      // Artiste individuel de la piste (distinct de Album Artist sur les compilations)
      const trackArtist = tr.artist.trim();
      if (trackArtist && !(isVariousArtistsLabel(trackArtist) && !isVariousArtistsLabel(albumArtistGlobal))) {
        f.artist = setStr(f.artist, trackArtist);
      } else if (albumArtistGlobal && !isVariousArtistsLabel(albumArtistGlobal)) {
        f.artist = setStr(f.artist, albumArtistGlobal);
      }

      f.title = setStr(f.title, tr.title);
      if (overwrite || f.trackNumber == null) {
        f.trackNumber = tr.number;
      }
      if (tr.trackTotal != null && (overwrite || f.trackTotal == null)) {
        f.trackTotal = tr.trackTotal;
      }
      if (tr.discNumber != null && (overwrite || f.discNumber == null)) {
        f.discNumber = tr.discNumber;
      }
      if (tr.discTotal != null && (overwrite || f.discTotal == null)) {
        f.discTotal = tr.discTotal;
      }
    } else if (albumArtistGlobal && !isVariousArtistsLabel(albumArtistGlobal)) {
      f.artist = setStr(f.artist, albumArtistGlobal);
    }

    nextDrafts[rec.path] = { ...existingDraft, fields: f };
    appliedCount++;
  }

  return { nextDrafts, appliedCount };
}

export interface OnlineSearchCombinedResult {
  results: CdReleaseCandidate[];
  warnings: string[];
  networkError: string | null;
}

export interface OnlineSearchDeps {
  searchItunesFn?: (query: string) => Promise<CdReleaseCandidate[]>;
  searchMusicBrainzFn?: (artist: string, album: string) => Promise<CdReleaseCandidate[]>;
}

/**
 * Recherche combinée Apple Music + MusicBrainz basée uniquement sur la requête saisie dans l'onglet Recherche en ligne.
 * Distingue clairement : succès complet, succès partiel (1 service indisponible), échec réseau total, et 0 résultat.
 */
export async function searchOnlineMetadataCombined(
  rawQuery: string,
  deps: OnlineSearchDeps = {}
): Promise<OnlineSearchCombinedResult> {
  const q = rawQuery.trim();
  if (!q) return { results: [], warnings: [], networkError: null };

  // Si l'utilisateur saisit "Artiste - Album", on sépare proprement pour MusicBrainz
  const split = q.split(/\s+[-–—]\s+/);
  const mbArtist = split.length >= 2 ? split[0].trim() : '';
  const mbAlbum = split.length >= 2 ? split.slice(1).join(' - ').trim() : q;

  const itFn = deps.searchItunesFn ?? searchItunes;
  const mbFn = deps.searchMusicBrainzFn ?? searchMusicBrainz;

  const [itRes, mbRes] = await Promise.allSettled([itFn(q), mbFn(mbArtist, mbAlbum)]);

  const results: CdReleaseCandidate[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  if (itRes.status === 'fulfilled') {
    results.push(...itRes.value);
  } else {
    const msg = itRes.reason instanceof Error ? itRes.reason.message : String(itRes.reason);
    warnings.push(`Apple Music indisponible (${msg}).`);
    errors.push(`Apple Music : ${msg}`);
  }

  if (mbRes.status === 'fulfilled') {
    results.push(...mbRes.value);
  } else {
    const msg = mbRes.reason instanceof Error ? mbRes.reason.message : String(mbRes.reason);
    warnings.push(`MusicBrainz indisponible (${msg}).`);
    errors.push(`MusicBrainz : ${msg}`);
  }

  if (itRes.status === 'rejected' && mbRes.status === 'rejected') {
    return {
      results: [],
      warnings,
      networkError: `Services de métadonnées indisponibles — ${errors.join(' | ')}`,
    };
  }

  return { results, warnings, networkError: null };
}
