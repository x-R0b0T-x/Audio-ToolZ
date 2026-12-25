/**
 * Utilitaires purs et testables pour Z-Tag (LOT 4.2) :
 * - Conversion de casse (Titre, MAJUSCULES, minuscules, Phrase).
 * - Numérotation automatique des pistes (1..N avec total).
 * - Masques Tags -> Nom de fichier et Nom de fichier -> Tags.
 * - Calcul d'aperçu différentiel complet avant écriture.
 */

import type { ZTagCoverAction, ZTagFields, ZTagFileRecord } from './zTagApi';

export type ZTagCaseMode = 'title' | 'upper' | 'lower' | 'sentence';

export interface ZTagDraftItem {
  path: string;
  fields: ZTagFields;
  coverAction: ZTagCoverAction;
  newFileName: string | null;
}

export interface ZTagDiffChange {
  field: string;
  before: string;
  after: string;
}

export interface ZTagDiffPreview {
  path: string;
  fileName: string;
  changes: ZTagDiffChange[];
}

export function cloneTagFields(f: ZTagFields): ZTagFields {
  return {
    ...f,
    customFields: f.customFields.map((c) => ({ ...c })),
  };
}

export function convertTagCase(value: string, mode: ZTagCaseMode): string {
  const s = value.trim();
  if (!s) return value;
  if (mode === 'upper') return s.toLocaleUpperCase('fr-FR');
  if (mode === 'lower') return s.toLocaleLowerCase('fr-FR');
  if (mode === 'sentence') {
    const lower = s.toLocaleLowerCase('fr-FR');
    return lower.charAt(0).toLocaleUpperCase('fr-FR') + lower.slice(1);
  }
  // 'title'
  return s
    .toLocaleLowerCase('fr-FR')
    .replace(/(^|[\s\-_([/])(\p{L})/gu, (_m, sep: string, ch: string) => `${sep}${ch.toLocaleUpperCase('fr-FR')}`);
}

const WINDOWS_RESERVED_STEMS = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

export function isReservedWindowsFileName(name: string): boolean {
  const stem = name.trim().split('.')[0]?.trim().toUpperCase() ?? '';
  return WINDOWS_RESERVED_STEMS.has(stem);
}

export function sanitizeWindowsFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  if (!cleaned) return '';
  if (isReservedWindowsFileName(cleaned)) {
    return `_${cleaned}`;
  }
  return cleaned;
}

/**
 * Génère un nom de fichier à partir d'un modèle personnalisable :
 * Syntaxe `{artist}`, `{title}`, `{album}`, `{track}`, `{year}`, `{genre}`, `{disc}`
 * et alias historiques `%a`, `%t`, `%b`, `%n`, `%y`, `%g`, `%d`.
 */
export function formatFilenameFromTags(mask: string, fields: ZTagFields, extension: string): string {
  const track = fields.trackNumber != null ? String(fields.trackNumber).padStart(2, '0') : '00';
  const disc = fields.discNumber != null ? String(fields.discNumber) : '1';
  const year = fields.year != null ? String(fields.year) : '';
  const artist = fields.artist.trim() || 'Unknown Artist';
  const title = fields.title.trim() || 'Untitled';
  const album = fields.album.trim() || 'Unknown Album';
  const genre = fields.genre.trim();
  const replaced = mask
    .replace(/\{track\}|%n/gi, track)
    .replace(/\{artist\}|%a/gi, artist)
    .replace(/\{title\}|%t/gi, title)
    .replace(/\{album\}|%b/gi, album)
    .replace(/\{year\}|%y/gi, year)
    .replace(/\{genre\}|%g/gi, genre)
    .replace(/\{disc\}|%d/gi, disc);
  const clean = sanitizeWindowsFileName(replaced) || 'audio';
  const ext = extension.replace(/^\./, '').toLowerCase();
  return ext ? `${clean}.${ext}` : clean;
}

export type ZTagSeparatorPreset = ' - ' | ' – ' | ' — ' | '_' | ';' | 'custom';
export type ZTagExtractOrder = 'artist-title' | 'title-artist';
export type ZTagOverwriteMode = 'empty-only' | 'overwrite';

export interface ZTagFilenameExtractResult {
  extractedArtist: string;
  extractedTitle: string;
  ambiguous: boolean;
  error: string | null;
}

const KNOWN_AUDIO_EXT_RE = /\.(mp3|flac|wav|aiff|aif|m4a|mp4|ogg|opus|ape|wma)$/i;

/**
 * Extrait Artiste et Titre depuis un nom de fichier (avec ou sans extension audio)
 * selon un séparateur et un sens de lecture choisis.
 * Détecte explicitement les cas ambigus (plusieurs séparateurs, champs vides, absence de séparateur).
 */
export function extractArtistTitleFromFilename(
  fileName: string,
  separator: string,
  order: ZTagExtractOrder = 'artist-title'
): ZTagFilenameExtractResult {
  const sep = separator;
  if (!sep) {
    return {
      extractedArtist: '',
      extractedTitle: '',
      ambiguous: true,
      error: 'Séparateur vide.',
    };
  }
  const baseName = fileName.trim().replace(KNOWN_AUDIO_EXT_RE, '').trim();
  if (!baseName) {
    return {
      extractedArtist: '',
      extractedTitle: '',
      ambiguous: true,
      error: 'Nom de fichier vide.',
    };
  }

  const parts = baseName.split(sep);
  if (parts.length < 2) {
    return {
      extractedArtist: '',
      extractedTitle: '',
      ambiguous: true,
      error: `Séparateur « ${sep} » introuvable dans le nom du fichier.`,
    };
  }

  const ambiguous = parts.length > 2;
  const first = parts[0].trim();
  const rest = parts.slice(1).join(sep).trim();

  if (!first || !rest) {
    return {
      extractedArtist: order === 'artist-title' ? first : rest,
      extractedTitle: order === 'artist-title' ? rest : first,
      ambiguous: true,
      error: 'Artiste ou titre vide après découpage.',
    };
  }

  const extractedArtist = order === 'artist-title' ? first : rest;
  const extractedTitle = order === 'artist-title' ? rest : first;

  return {
    extractedArtist,
    extractedTitle,
    ambiguous,
    error: ambiguous ? `Plusieurs séparateurs « ${sep} » détectés (ambigu).` : null,
  };
}

export interface ZTagFilenameToTagsPreviewRow {
  path: string;
  currentFileName: string;
  existingArtist: string;
  existingTitle: string;
  extractedArtist: string;
  extractedTitle: string;
  proposedArtist: string;
  proposedTitle: string;
  willModifyArtist: boolean;
  willModifyTitle: boolean;
  ambiguous: boolean;
  error: string | null;
  defaultSelected: boolean;
}

export function previewFilenameToTagsBatch(
  records: ZTagFileRecord[],
  drafts: Record<string, ZTagDraftItem>,
  options: {
    separator: string;
    order: ZTagExtractOrder;
    overwriteMode: ZTagOverwriteMode;
    overwriteConfirmed: boolean;
  }
): ZTagFilenameToTagsPreviewRow[] {
  const allowOverwrite = options.overwriteMode === 'overwrite' && options.overwriteConfirmed;
  return records.map((rec) => {
    const curFields = drafts[rec.path]?.fields ?? rec.fields;
    const existingArtist = curFields.artist.trim();
    const existingTitle = curFields.title.trim();
    const ext = extractArtistTitleFromFilename(rec.fileName, options.separator, options.order);

    const canWrite = Boolean(ext.extractedArtist && ext.extractedTitle);
    const willModifyArtist =
      canWrite &&
      ext.extractedArtist !== existingArtist &&
      (existingArtist === '' || allowOverwrite);
    const willModifyTitle =
      canWrite &&
      ext.extractedTitle !== existingTitle &&
      (existingTitle === '' || allowOverwrite);

    const proposedArtist = willModifyArtist ? ext.extractedArtist : existingArtist;
    const proposedTitle = willModifyTitle ? ext.extractedTitle : existingTitle;

    // Jamais sélectionné automatiquement si ambigu, en erreur ou sans modification réelle
    const defaultSelected = !ext.ambiguous && !ext.error && (willModifyArtist || willModifyTitle);

    return {
      path: rec.path,
      currentFileName: rec.fileName,
      existingArtist,
      existingTitle,
      extractedArtist: ext.extractedArtist,
      extractedTitle: ext.extractedTitle,
      proposedArtist,
      proposedTitle,
      willModifyArtist,
      willModifyTitle,
      ambiguous: ext.ambiguous,
      error: ext.error,
      defaultSelected,
    };
  });
}

export interface ZTagTagsToFilenamePreviewRow {
  path: string;
  currentFileName: string;
  artist: string;
  title: string;
  proposedFileName: string;
  changed: boolean;
  error: string | null;
  collision: boolean;
  defaultSelected: boolean;
}

export function previewTagsToFilenameBatch(
  records: ZTagFileRecord[],
  drafts: Record<string, ZTagDraftItem>,
  template: string
): ZTagTagsToFilenamePreviewRow[] {
  const needsArtist = /\{artist\}|%a/i.test(template);
  const needsTitle = /\{title\}|%t/i.test(template);

  const rawRows = records.map((rec) => {
    const f = drafts[rec.path]?.fields ?? rec.fields;
    const artist = f.artist.trim();
    const title = f.title.trim();
    let error: string | null = null;
    if (needsArtist && !artist) error = 'Champ Artiste vide.';
    else if (needsTitle && !title) error = 'Champ Titre vide.';

    const proposedFileName = error
      ? rec.fileName
      : formatFilenameFromTags(template, f, rec.extension);
    if (!error && isReservedWindowsFileName(proposedFileName)) {
      error = `Nom réservé Windows : ${proposedFileName}`;
    }
    return {
      path: rec.path,
      currentFileName: rec.fileName,
      artist,
      title,
      proposedFileName,
      changed: !error && proposedFileName !== rec.fileName,
      error,
      collision: false,
      defaultSelected: false,
    };
  });

  // Détection de collisions intra-lot (insensible à la casse)
  const counts = new Map<string, number>();
  for (const row of rawRows) {
    const parent = parentDirOf(row.path);
    const key = (parent ? `${parent}\\${row.proposedFileName}` : row.proposedFileName).toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rawRows.map((row) => {
    const parent = parentDirOf(row.path);
    const key = (parent ? `${parent}\\${row.proposedFileName}` : row.proposedFileName).toLowerCase();
    const collision = (counts.get(key) ?? 0) > 1;
    const err = collision ? `Collision : plusieurs fichiers génèrent « ${row.proposedFileName} ».` : row.error;
    return {
      ...row,
      collision,
      error: err,
      defaultSelected: row.changed && !collision && !err,
    };
  });
}

/**
 * Extrait les champs de métadonnées depuis un nom de fichier selon un masque (ex. `%n - %a - %t`).
 */
export function parseTagsFromFilename(mask: string, fileName: string): Partial<ZTagFields> {
  const baseName = fileName.replace(/\.[^.]+$/, '').trim();
  const tokens: string[] = [];
  const escaped = mask.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%([natbygd])/g, (_m, code: string) => {
    tokens.push(code);
    if (code === 'n' || code === 'y' || code === 'd') return '(\\d+)';
    return '(.+?)';
  });
  const regex = new RegExp(`^${escaped}$`, 'i');
  const match = baseName.match(regex);
  if (!match) return {};

  const out: Partial<ZTagFields> = {};
  tokens.forEach((code, idx) => {
    const val = (match[idx + 1] ?? '').trim();
    if (!val) return;
    if (code === 'n') {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n > 0) out.trackNumber = n;
    } else if (code === 'y') {
      const y = parseInt(val, 10);
      if (Number.isFinite(y) && y > 0) out.year = y;
    } else if (code === 'd') {
      const d = parseInt(val, 10);
      if (Number.isFinite(d) && d > 0) out.discNumber = d;
    } else if (code === 'a') {
      out.artist = val;
    } else if (code === 't') {
      out.title = val;
    } else if (code === 'b') {
      out.album = val;
    } else if (code === 'g') {
      out.genre = val;
    }
  });
  return out;
}

/** Numérotation automatique 1..N (avec total N) sur une liste de brouillons. */
export function autoNumberDrafts(drafts: ZTagDraftItem[], startAt = 1): ZTagDraftItem[] {
  const total = drafts.length;
  return drafts.map((d, idx) => ({
    ...d,
    fields: {
      ...d.fields,
      trackNumber: startAt + idx,
      trackTotal: total,
    },
  }));
}

/** Calcule la liste exhaustive des modifications réelles entre l'état disque et le brouillon. */
export function computeBatchDiffPreview(
  records: ZTagFileRecord[],
  drafts: Record<string, ZTagDraftItem>
): ZTagDiffPreview[] {
  const out: ZTagDiffPreview[] = [];
  const textKeys: Array<[keyof ZTagFields, string]> = [
    ['title', 'Titre'],
    ['artist', 'Artiste'],
    ['album', 'Album'],
    ['albumArtist', 'Artiste album'],
    ['genre', 'Genre'],
    ['composer', 'Compositeur'],
    ['comment', 'Commentaires'],
    ['lyrics', 'Paroles'],
  ];
  const numKeys: Array<[keyof ZTagFields, string]> = [
    ['trackNumber', 'N° piste'],
    ['trackTotal', 'Total pistes'],
    ['discNumber', 'N° disque'],
    ['discTotal', 'Total disques'],
    ['year', 'Année'],
  ];

  for (const rec of records) {
    const draft = drafts[rec.path];
    if (!draft) continue;
    const changes: ZTagDiffChange[] = [];

    for (const [k, label] of textKeys) {
      const before = String(rec.fields[k] ?? '').trim();
      const after = String(draft.fields[k] ?? '').trim();
      if (before !== after) changes.push({ field: label, before: before || '—', after: after || '—' });
    }
    for (const [k, label] of numKeys) {
      const before = rec.fields[k] != null ? String(rec.fields[k]) : '';
      const after = draft.fields[k] != null ? String(draft.fields[k]) : '';
      if (before !== after) changes.push({ field: label, before: before || '—', after: after || '—' });
    }

    const beforeCustom = JSON.stringify(rec.fields.customFields);
    const afterCustom = JSON.stringify(draft.fields.customFields);
    if (beforeCustom !== afterCustom) {
      changes.push({
        field: 'Champs personnalisés',
        before: `${rec.fields.customFields.length} champ(s)`,
        after: `${draft.fields.customFields.length} champ(s)`,
      });
    }

    if (draft.coverAction.action === 'set') {
      changes.push({
        field: 'Pochette',
        before: rec.cover ? `${rec.cover.mime} (${formatBytes(rec.cover.sizeBytes)})` : 'Aucune',
        after: `Nouvelle (${draft.coverAction.mime ?? 'image/jpeg'})`,
      });
    } else if (draft.coverAction.action === 'remove' && rec.cover) {
      changes.push({
        field: 'Pochette',
        before: `${rec.cover.mime} (${formatBytes(rec.cover.sizeBytes)})`,
        after: 'Supprimée',
      });
    }

    if (draft.newFileName && draft.newFileName !== rec.fileName) {
      changes.push({
        field: 'Nom de fichier',
        before: rec.fileName,
        after: draft.newFileName,
      });
    }

    if (changes.length > 0) {
      out.push({ path: rec.path, fileName: rec.fileName, changes });
    }
  }
  return out;
}

export interface ZTagRenameCollision {
  targetPathLower: string;
  targetFileName: string;
  sourcePaths: string[];
  reason: 'intra-batch' | 'reserved-name' | 'existing-in-list';
}

function parentDirOf(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'));
  return idx >= 0 ? filePath.slice(0, idx) : '';
}

/** Détecte les collisions de renommage intra-lot, les noms réservés Windows et les conflits connus. */
export function detectBatchRenameCollisions(
  records: ZTagFileRecord[],
  drafts: Record<string, ZTagDraftItem>
): ZTagRenameCollision[] {
  const collisions: ZTagRenameCollision[] = [];
  const targetBuckets = new Map<string, { fileName: string; sources: string[] }>();

  for (const rec of records) {
    const draft = drafts[rec.path];
    const desiredName = draft?.newFileName?.trim() || rec.fileName;
    if (draft?.newFileName && isReservedWindowsFileName(desiredName)) {
      collisions.push({
        targetPathLower: desiredName.toLowerCase(),
        targetFileName: desiredName,
        sourcePaths: [rec.path],
        reason: 'reserved-name',
      });
    }
    const parent = parentDirOf(rec.path);
    const fullTarget = parent ? `${parent}\\${desiredName}` : desiredName;
    const key = fullTarget.toLowerCase();
    const bucket = targetBuckets.get(key) ?? { fileName: desiredName, sources: [] };
    bucket.sources.push(rec.path);
    targetBuckets.set(key, bucket);
  }

  for (const [key, bucket] of targetBuckets.entries()) {
    if (bucket.sources.length > 1) {
      const anyRenamed = bucket.sources.some((sp) => Boolean(drafts[sp]?.newFileName));
      if (anyRenamed) {
        collisions.push({
          targetPathLower: key,
          targetFileName: bucket.fileName,
          sourcePaths: bucket.sources,
          reason: 'intra-batch',
        });
      }
    }
  }
  return collisions;
}

export interface ZTagMultiCustomFieldSummary {
  key: string;
  scope: 'common' | 'specific';
  presentCount: number;
  totalCount: number;
  value: string;
  mixed: boolean;
}

/**
 * Analyse les champs personnalisés d'une sélection multiple en distinguant :
 * - `common` : présents sur TOUS les fichiers sélectionnés.
 * - `specific` : présents uniquement sur une partie des fichiers (protégés contre l'écrasement).
 */
export function summarizeMultiCustomFields(drafts: ZTagDraftItem[]): ZTagMultiCustomFieldSummary[] {
  const total = drafts.length;
  if (total === 0) return [];
  const map = new Map<string, string[]>();
  for (const d of drafts) {
    const seenInFile = new Set<string>();
    for (const cf of d.fields.customFields) {
      const k = cf.key.trim();
      if (!k || seenInFile.has(k)) continue;
      seenInFile.add(k);
      const arr = map.get(k) ?? [];
      arr.push(cf.value);
      map.set(k, arr);
    }
  }
  const out: ZTagMultiCustomFieldSummary[] = [];
  for (const [key, vals] of map.entries()) {
    const scope = vals.length === total ? 'common' : 'specific';
    const first = vals[0] ?? '';
    const mixed = vals.some((v) => v !== first);
    out.push({
      key,
      scope,
      presentCount: vals.length,
      totalCount: total,
      value: mixed ? '' : first,
      mixed,
    });
  }
  return out.sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'common' ? -1 : 1;
    return a.key.localeCompare(b.key);
  });
}

/** Modifie ou ajoute UNIQUEMENT la clé `key` sur les brouillons ciblés sans toucher aux autres champs perso. */
export function upsertCustomFieldKey(fields: ZTagFields, key: string, value: string): ZTagFields {
  const cleanKey = key.trim();
  if (!cleanKey) return fields;
  const idx = fields.customFields.findIndex((c) => c.key.trim() === cleanKey);
  if (idx >= 0) {
    return {
      ...fields,
      customFields: fields.customFields.map((c, i) => (i === idx ? { key: cleanKey, value } : c)),
    };
  }
  return {
    ...fields,
    customFields: [...fields.customFields, { key: cleanKey, value }],
  };
}

/** Supprime UNIQUEMENT la clé `key` sur un brouillon sans toucher aux autres champs perso. */
export function removeCustomFieldKey(fields: ZTagFields, key: string): ZTagFields {
  const cleanKey = key.trim();
  return {
    ...fields,
    customFields: fields.customFields.filter((c) => c.key.trim() !== cleanKey),
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function formatDuration(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return '0:00';
  const total = Math.round(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
