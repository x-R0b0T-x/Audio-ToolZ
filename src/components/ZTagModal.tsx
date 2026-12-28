import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { tu } from '../i18n/uiStrings';
import { useThemePalette } from '../utils/themePalette';
import {
  FolderOpen,
  FileAudio,
  Image as ImageIcon,
  Search,
  RotateCcw,
  Save,
  Trash2,
  X,
  Plus,
  Wand2,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  StopCircle,
} from 'lucide-react';
import {
  fetchHdCoverImage,
  fetchItunesReleaseTracks,
  fetchMusicBrainzReleaseTracks,
  searchHdCovers,
  validateCoverImageBytes,
  type CdReleaseCandidate,
  type HdCoverCandidate,
} from '../audio/cdMetadata';
import {
  applyTracklistMatchesToDrafts,
  makeTrackKey,
  matchFilesToReleaseTracks,
  searchOnlineMetadataCombined,
  type TrackMatchConfidence,
} from '../utils/zTagTrackMatcher';
import {
  isZTagDesktopAvailable,
  zTagApi,
  type ZTagBackupSummary,
  type ZTagFields,
  type ZTagFileRecord,
  type ZTagPendingRecovery,
  type ZTagWriteBatchResult,
  type ZTagWriteRequestItem,
} from '../utils/zTagApi';
import {
  autoNumberDrafts,
  cloneTagFields,
  computeBatchDiffPreview,
  convertTagCase,
  detectBatchRenameCollisions,
  formatBytes,
  formatDuration,
  previewFilenameToTagsBatch,
  previewTagsToFilenameBatch,
  removeCustomFieldKey,
  summarizeMultiCustomFields,
  upsertCustomFieldKey,
  type ZTagCaseMode,
  type ZTagDraftItem,
  type ZTagExtractOrder,
  type ZTagOverwriteMode,
  type ZTagSeparatorPreset,
} from '../utils/zTagTransforms';
import { EffectName } from './EffectName';
import './zTagModal.css';

interface ZTagModalProps {
  open: boolean;
  onClose: () => void;
  initialFilePath?: string | null;
}

type ZTagTab = 'metadata' | 'cover' | 'online' | 'masks' | 'preview';

const MASK_PRESETS = [
  '{artist} - {title}',
  '{track} - {artist} - {title}',
  '{track} - {title}',
  '{artist} - {album} ({year}) - {track} - {title}',
];

const SEPARATOR_OPTIONS: Array<{ value: ZTagSeparatorPreset; label: string }> = [
  { value: ' - ', label: 'Tiret ( - )' },
  { value: ' – ', label: 'Tiret demi-cadratin ( – )' },
  { value: ' — ', label: 'Tiret cadratin ( — )' },
  { value: '_', label: 'Underscore (_)' },
  { value: ';', label: 'Point-virgule (;)' },
  { value: 'custom', label: 'Séparateur personnalisé...' },
];

function makeDraftFromRecord(rec: ZTagFileRecord): ZTagDraftItem {
  return {
    path: rec.path,
    fields: cloneTagFields(rec.fields),
    coverAction: { action: 'keep' },
    newFileName: null,
  };
}

export const ZTagModal: React.FC<ZTagModalProps> = ({ open, onClose, initialFilePath }) => {
    const { lang } = useI18n();
  const pal = useThemePalette();
  const accentCss = pal.id === 'default' ? '#39ff14' : pal.isLight ? pal.primary : pal.scopePrimary;
  const accent2Css = pal.id === 'default' ? '#c276ff' : pal.isLight ? pal.secondary : pal.scopeTertiary;
  const cardBgCss = pal.id === 'default' ? 'rgba(14, 10, 24, 0.8)' : 'var(--t-card, rgba(14, 10, 24, 0.8))';
  const cardBorderCss = pal.id === 'default' ? '1px solid rgba(179, 77, 255, 0.25)' : '1px solid var(--t-border)';
const desktopAvailable = isZTagDesktopAvailable();
  const [records, setRecords] = useState<ZTagFileRecord[]>([]);
  const [drafts, setDrafts] = useState<Record<string, ZTagDraftItem>>({});
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<ZTagTab>('metadata');
  const [recursiveScan, setRecursiveScan] = useState(true);
  const [createBackup, setCreateBackup] = useState(true);
  const [id3v2UseV23, setId3v2UseV23] = useState(true);

  const [loading, setLoading] = useState(false);
  const [writing, setWriting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastBatchResult, setLastBatchResult] = useState<ZTagWriteBatchResult | null>(null);
  const [backups, setBackups] = useState<ZTagBackupSummary[]>([]);
  const [showBackupsPanel, setShowBackupsPanel] = useState(false);
  const [pendingRecovery, setPendingRecovery] = useState<ZTagPendingRecovery | null>(null);
  const [newCustomKey, setNewCustomKey] = useState('');
  const [newCustomValue, setNewCustomValue] = useState('');

  // Synchronisation Nom de fichier <-> Tags
  const [mask, setMask] = useState('{artist} - {title}');
  const [sepPreset, setSepPreset] = useState<ZTagSeparatorPreset>(' - ');
  const [customSeparator, setCustomSeparator] = useState(' :: ');
  const [extractOrder, setExtractOrder] = useState<ZTagExtractOrder>('artist-title');
  const [overwriteMode, setOverwriteMode] = useState<ZTagOverwriteMode>('empty-only');
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);
  const [renameSelectionOverrides, setRenameSelectionOverrides] = useState<Record<string, boolean>>({});
  const [extractSelectionOverrides, setExtractSelectionOverrides] = useState<Record<string, boolean>>({});

  // Recherche pochettes HD (moteur mutualisé de Z-Ripper)
  const [hdArtist, setHdArtist] = useState('');
  const [hdAlbum, setHdAlbum] = useState('');
  const [hdTitle, setHdTitle] = useState('');
  const [hdResults, setHdResults] = useState<HdCoverCandidate[]>([]);
  const [hdSearching, setHdSearching] = useState(false);
  const [hdFetchingUrl, setHdFetchingUrl] = useState<string | null>(null);

  // Recherche métadonnées d'album en ligne (moteur mutualisé de Z-Ripper)
  const [onlineQuery, setOnlineQuery] = useState('');
  const [onlineSearching, setOnlineSearching] = useState(false);
  const [onlineResults, setOnlineResults] = useState<CdReleaseCandidate[]>([]);
  const [onlineWarnings, setOnlineWarnings] = useState<string[]>([]);
  const [onlineSelectedRelease, setOnlineSelectedRelease] = useState<CdReleaseCandidate | null>(null);
  const [onlineLoadingTracks, setOnlineLoadingTracks] = useState(false);
  const [onlineOverwriteExisting, setOnlineOverwriteExisting] = useState(false);
  const [trackManualOverrides, setTrackManualOverrides] = useState<Record<string, string | null>>({});
  const [trackCheckOverrides, setTrackCheckOverrides] = useState<Record<string, boolean>>({});

  const coverFileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedInitialPathRef = useRef<string | null>(null);

  const refreshBackups = useCallback(async () => {
    if (!desktopAvailable) return;
    try {
      const [list, recovery] = await Promise.all([
        zTagApi.listBackups(),
        zTagApi.listPendingRecovery(),
      ]);
      setBackups(list);
      setPendingRecovery(
        recovery.interruptedBatches.length > 0 || recovery.orphanTempFiles.length > 0
          ? recovery
          : null
      );
    } catch {
      // ignore
    }
  }, [desktopAvailable]);

  const mergeRecords = useCallback((incoming: ZTagFileRecord[], replace: boolean) => {
    setRecords((prev) => {
      const next = replace ? incoming : [...prev, ...incoming.filter((r) => !prev.some((p) => p.path === r.path))];
      return next;
    });
    setDrafts((prev) => {
      const next: Record<string, ZTagDraftItem> = replace ? {} : { ...prev };
      for (const rec of incoming) {
        if (replace || !next[rec.path]) {
          next[rec.path] = makeDraftFromRecord(rec);
        }
      }
      return next;
    });
    setSelectedPaths((prev) => {
      if (replace) return incoming.length > 0 ? [incoming[0].path] : [];
      if (prev.length === 0 && incoming.length > 0) return [incoming[0].path];
      return prev;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    void refreshBackups();
    if (
      desktopAvailable &&
      initialFilePath &&
      loadedInitialPathRef.current !== initialFilePath &&
      records.length === 0
    ) {
      loadedInitialPathRef.current = initialFilePath;
      setLoading(true);
      setErrorMessage(null);
      zTagApi
        .readFile(initialFilePath)
        .then((rec) => {
          mergeRecords([rec], true);
          setStatusMessage(`Fichier actif chargé : ${rec.fileName}`);
        })
        .catch((err) => {
          setErrorMessage(err instanceof Error ? err.message : String(err));
        })
        .finally(() => setLoading(false));
    }
  }, [open, desktopAvailable, initialFilePath, records.length, mergeRecords, refreshBackups]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !writing) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, writing, onClose]);

  const selectedRecords = useMemo(
    () => records.filter((r) => selectedPaths.includes(r.path)),
    [records, selectedPaths]
  );

  const selectedWritableRecords = useMemo(
    () => selectedRecords.filter((r) => r.writable && !r.readOnlyFs && !r.error),
    [selectedRecords]
  );

  const primaryRecord = selectedRecords[0] ?? null;
  const primaryDraft = primaryRecord ? drafts[primaryRecord.path] ?? null : null;

  // Synchronise les champs de recherche HD / en ligne avec le fichier principal sélectionné
  useEffect(() => {
    if (!primaryDraft) return;
    const artist = primaryDraft.fields.artist || primaryDraft.fields.albumArtist || '';
    const album = primaryDraft.fields.album || '';
    const title = primaryDraft.fields.title || '';
    setHdArtist(artist);
    setHdAlbum(album);
    setHdTitle(title);
    setOnlineQuery(`${artist} ${album || title}`.trim());
  }, [primaryRecord?.path]);

  const diffPreview = useMemo(() => computeBatchDiffPreview(records, drafts), [records, drafts]);

  const renameCollisions = useMemo(() => detectBatchRenameCollisions(records, drafts), [records, drafts]);

  const selectedCustomFieldSummary = useMemo(() => {
    const selectedDrafts = selectedRecords.map((r) => drafts[r.path] ?? makeDraftFromRecord(r));
    return summarizeMultiCustomFields(selectedDrafts);
  }, [selectedRecords, drafts]);

  const dirtyPathSet = useMemo(() => new Set(diffPreview.map((d) => d.path)), [diffPreview]);

  const handlePickFiles = async () => {
    setErrorMessage(null);
    setLoading(true);
    try {
      const paths = await zTagApi.pickFiles();
      if (paths.length === 0) return;
      const loaded: ZTagFileRecord[] = [];
      for (const p of paths) {
        loaded.push(await zTagApi.readFile(p));
      }
      mergeRecords(loaded, records.length === 0);
      setStatusMessage(`${loaded.length} fichier(s) chargé(s).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handlePickFolder = async () => {
    setErrorMessage(null);
    setLoading(true);
    try {
      const dir = await zTagApi.pickFolder();
      if (!dir) return;
      const loaded = await zTagApi.scanFolder(dir, recursiveScan);
      mergeRecords(loaded, true);
      setLastBatchResult(null);
      setStatusMessage(`${loaded.length} fichier(s) audio trouvé(s) dans le dossier.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const toggleSelectPath = (path: string, multi: boolean) => {
    setSelectedPaths((prev) => {
      if (!multi) return [path];
      return prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path];
    });
  };

  const updateSelectedFields = (updater: (f: ZTagFields, rec: ZTagFileRecord) => ZTagFields) => {
    const targets = selectedWritableRecords;
    if (targets.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const rec of targets) {
        const cur = next[rec.path] ?? makeDraftFromRecord(rec);
        next[rec.path] = { ...cur, fields: updater(cur.fields, rec) };
      }
      return next;
    });
  };

  const getSharedTextValue = (key: keyof ZTagFields): { value: string; mixed: boolean } => {
    if (selectedRecords.length === 0) return { value: '', mixed: false };
    const values = selectedRecords.map((r) => String((drafts[r.path]?.fields ?? r.fields)[key] ?? ''));
    const first = values[0];
    const mixed = values.some((v) => v !== first);
    return { value: mixed ? '' : first, mixed };
  };

  const getSharedNumberValue = (key: keyof ZTagFields): { value: string; mixed: boolean } => {
    if (selectedRecords.length === 0) return { value: '', mixed: false };
    const values = selectedRecords.map((r) => {
      const v = (drafts[r.path]?.fields ?? r.fields)[key];
      return v == null ? '' : String(v);
    });
    const first = values[0];
    const mixed = values.some((v) => v !== first);
    return { value: mixed ? '' : first, mixed };
  };

  const handleCaseTransform = (mode: ZTagCaseMode) => {
    updateSelectedFields((f) => ({
      ...f,
      title: convertTagCase(f.title, mode),
      artist: convertTagCase(f.artist, mode),
      album: convertTagCase(f.album, mode),
      albumArtist: convertTagCase(f.albumArtist, mode),
      genre: convertTagCase(f.genre, mode),
      composer: convertTagCase(f.composer, mode),
    }));
    setStatusMessage(`Conversion de casse (${mode}) appliquée à ${selectedWritableRecords.length} fichier(s).`);
  };

  const handleAutoNumber = () => {
    const targets = selectedWritableRecords;
    if (targets.length === 0) return;
    const currentDrafts = targets.map((r) => drafts[r.path] ?? makeDraftFromRecord(r));
    const numbered = autoNumberDrafts(currentDrafts, 1);
    setDrafts((prev) => {
      const next = { ...prev };
      for (const item of numbered) {
        next[item.path] = item;
      }
      return next;
    });
    setStatusMessage(`Numérotation automatique 1..${targets.length} appliquée.`);
  };

  const activeSeparator = sepPreset === 'custom' ? customSeparator : sepPreset;

  const tagsToFilenameRows = useMemo(
    () => previewTagsToFilenameBatch(selectedWritableRecords, drafts, mask),
    [selectedWritableRecords, drafts, mask]
  );

  const filenameToTagsRows = useMemo(
    () =>
      previewFilenameToTagsBatch(selectedWritableRecords, drafts, {
        separator: activeSeparator,
        order: extractOrder,
        overwriteMode,
        overwriteConfirmed,
      }),
    [selectedWritableRecords, drafts, activeSeparator, extractOrder, overwriteMode, overwriteConfirmed]
  );

  const isRenameRowChecked = (row: (typeof tagsToFilenameRows)[number]) =>
    row.error || row.collision ? false : (renameSelectionOverrides[row.path] ?? row.defaultSelected);

  const isExtractRowChecked = (row: (typeof filenameToTagsRows)[number]) =>
    !row.extractedArtist || !row.extractedTitle || (!row.willModifyArtist && !row.willModifyTitle)
      ? false
      : (extractSelectionOverrides[row.path] ?? row.defaultSelected);

  const handleApplyMaskToFilenames = () => {
    const checkedRows = tagsToFilenameRows.filter(isRenameRowChecked);
    if (checkedRows.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const row of checkedRows) {
        const rec = selectedWritableRecords.find((r) => r.path === row.path);
        if (!rec) continue;
        const cur = next[rec.path] ?? makeDraftFromRecord(rec);
        next[rec.path] = {
          ...cur,
          newFileName: row.proposedFileName === rec.fileName ? null : row.proposedFileName,
        };
      }
      return next;
    });
    setStatusMessage(`Renommage planifié pour ${checkedRows.length} fichier(s) selon « ${mask} ».`);
  };

  const handleExtractTagsFromFilenames = () => {
    const checkedRows = filenameToTagsRows.filter(isExtractRowChecked);
    if (checkedRows.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const row of checkedRows) {
        const rec = selectedWritableRecords.find((r) => r.path === row.path);
        if (!rec) continue;
        const cur = next[rec.path] ?? makeDraftFromRecord(rec);
        next[rec.path] = {
          ...cur,
          fields: {
            ...cur.fields,
            artist: row.willModifyArtist ? row.proposedArtist : cur.fields.artist,
            title: row.willModifyTitle ? row.proposedTitle : cur.fields.title,
          },
        };
      }
      return next;
    });
    setStatusMessage(`Extraction appliquée aux brouillons pour ${checkedRows.length} fichier(s).`);
  };

  const applyCoverToSelected = (mime: string, base64: string, infoLabel: string) => {
    const targets = selectedWritableRecords;
    if (targets.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const rec of targets) {
        const cur = next[rec.path] ?? makeDraftFromRecord(rec);
        next[rec.path] = { ...cur, coverAction: { action: 'set', mime, base64 } };
      }
      return next;
    });
    setStatusMessage(`Pochette prête (${infoLabel}) pour ${targets.length} fichier(s).`);
  };

  const handleLocalCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMessage(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const validated = validateCoverImageBytes(bytes);
      const dims = validated.width && validated.height ? `${validated.width}×${validated.height}` : 'image';
      applyCoverToSelected(validated.mime, validated.base64, `${dims}, ${formatBytes(validated.sizeBytes)}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveCover = () => {
    const targets = selectedWritableRecords;
    if (targets.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const rec of targets) {
        const cur = next[rec.path] ?? makeDraftFromRecord(rec);
        next[rec.path] = { ...cur, coverAction: { action: 'remove' } };
      }
      return next;
    });
    setStatusMessage(`Suppression de pochette planifiée pour ${targets.length} fichier(s).`);
  };

  const handleSearchHdCovers = async () => {
    if (!hdArtist.trim() && !hdAlbum.trim() && !hdTitle.trim()) return;
    setHdSearching(true);
    setErrorMessage(null);
    try {
      const found = await searchHdCovers(hdArtist.trim(), hdAlbum.trim(), hdTitle.trim() || undefined);
      setHdResults(found);
      if (found.length === 0) {
        setStatusMessage(tu("Aucune pochette HD trouvée pour cette recherche.", lang));
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setHdSearching(false);
    }
  };

  const handleSelectHdCover = async (candidate: HdCoverCandidate) => {
    setHdFetchingUrl(candidate.hdUrl);
    setErrorMessage(null);
    try {
      const img = await fetchHdCoverImage(candidate.hdUrl);
      const dims = img.width && img.height ? `${img.width}×${img.height}` : 'HD';
      applyCoverToSelected(img.mime, img.base64, `${candidate.source} ${dims}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setHdFetchingUrl(null);
    }
  };

  const onlineMatchReport = useMemo(() => {
    if (!onlineSelectedRelease) return null;
    return matchFilesToReleaseTracks(
      selectedWritableRecords,
      drafts,
      onlineSelectedRelease,
      trackManualOverrides
    );
  }, [onlineSelectedRelease, selectedWritableRecords, drafts, trackManualOverrides]);

  const isMatchRowChecked = (row: NonNullable<typeof onlineMatchReport>['rows'][number]) =>
    row.duplicate || !row.matchedTrack
      ? false
      : (trackCheckOverrides[row.path] ?? row.defaultSelected);

  const handleSearchOnlineMetadata = async () => {
    const q = onlineQuery.trim();
    if (!q) return;
    setOnlineSearching(true);
    setOnlineSelectedRelease(null);
    setTrackManualOverrides({});
    setTrackCheckOverrides({});
    setOnlineWarnings([]);
    setErrorMessage(null);
    try {
      const res = await searchOnlineMetadataCombined(q);
      setOnlineResults(res.results);
      setOnlineWarnings(res.warnings);
      if (res.networkError) {
        setErrorMessage(res.networkError);
      } else if (res.results.length === 0) {
        setStatusMessage(tu("Aucun album trouvé sur Apple Music / MusicBrainz pour cette recherche.", lang));
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setOnlineSearching(false);
    }
  };

  const handleLoadOnlineTracks = async (rel: CdReleaseCandidate) => {
    setOnlineLoadingTracks(true);
    setTrackManualOverrides({});
    setTrackCheckOverrides({});
    setErrorMessage(null);
    try {
      const detailed =
        rel.source === 'itunes'
          ? await fetchItunesReleaseTracks(rel.id)
          : await fetchMusicBrainzReleaseTracks(rel.id);
      setOnlineSelectedRelease(detailed);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setOnlineLoadingTracks(false);
    }
  };

  const handleApplyOnlineRelease = (includeTrackTitles: boolean) => {
    const rel = onlineSelectedRelease;
    const targets = selectedWritableRecords;
    if (!rel || targets.length === 0) return;

    if (!includeTrackTitles) {
      const allPaths = new Set(targets.map((r) => r.path));
      const syntheticRows = targets.map((rec) => ({
        path: rec.path,
        fileName: rec.fileName,
        existingDisc: drafts[rec.path]?.fields.discNumber ?? rec.fields.discNumber,
        existingTrack: drafts[rec.path]?.fields.trackNumber ?? rec.fields.trackNumber,
        existingTitle: drafts[rec.path]?.fields.title ?? rec.fields.title,
        existingArtist: drafts[rec.path]?.fields.artist ?? rec.fields.artist,
        matchedTrackKey: null,
        matchedTrack: null,
        confidence: 'unmatched' as TrackMatchConfidence,
        similarityScore: 0,
        anomaly: null,
        duplicate: false,
        defaultSelected: true,
      }));
      const { nextDrafts, appliedCount } = applyTracklistMatchesToDrafts(
        targets,
        drafts,
        rel,
        syntheticRows,
        allPaths,
        { overwriteExisting: onlineOverwriteExisting, includeAlbumOnlyForUnmatched: true }
      );
      setDrafts(nextDrafts);
      setStatusMessage(`Informations d’album appliquées aux brouillons (${appliedCount} fichier(s)).`);
      return;
    }

    if (!onlineMatchReport) return;
    if (onlineMatchReport.hasDuplicates) {
      setErrorMessage(tu("Résolvez les doublons de pistes dans le tableau avant d’appliquer.", lang));
      return;
    }
    const checkedPaths = new Set(
      onlineMatchReport.rows.filter(isMatchRowChecked).map((r) => r.path)
    );
    if (checkedPaths.size === 0) return;
    const { nextDrafts, appliedCount } = applyTracklistMatchesToDrafts(
      targets,
      drafts,
      rel,
      onlineMatchReport.rows,
      checkedPaths,
      { overwriteExisting: onlineOverwriteExisting }
    );
    setDrafts(nextDrafts);
    setStatusMessage(`Appariement appliqué aux brouillons pour ${appliedCount} fichier(s).`);
  };

  const handleApplyOnlineAlbumCover = async () => {
    const rel = onlineSelectedRelease;
    if (!rel?.coverUrl) return;
    setHdFetchingUrl(rel.coverUrl);
    setErrorMessage(null);
    try {
      const img = await fetchHdCoverImage(rel.coverUrl);
      const dims = img.width && img.height ? `${img.width}×${img.height}` : 'HD';
      applyCoverToSelected(img.mime, img.base64, `${rel.source === 'itunes' ? 'Apple Music' : 'MusicBrainz'} ${dims}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setHdFetchingUrl(null);
    }
  };

  const handleWriteBatch = async () => {
    if (diffPreview.length === 0) return;
    setWriting(true);
    setErrorMessage(null);
    setLastBatchResult(null);
    try {
      const items: ZTagWriteRequestItem[] = diffPreview
        .map((d) => drafts[d.path])
        .filter((d): d is ZTagDraftItem => Boolean(d))
        .map((d) => ({
          path: d.path,
          fields: d.fields,
          coverAction: d.coverAction,
          newFileName: d.newFileName,
        }));

      const res = await zTagApi.writeBatch(items, createBackup, id3v2UseV23);
      setLastBatchResult(res);
      await refreshBackups();

      // Relecture réelle depuis le disque pour chaque fichier traité avec succès
      const updatedMap = new Map<string, ZTagFileRecord>();
      for (const itemRes of res.results) {
        if (itemRes.ok) {
          try {
            const refreshed = await zTagApi.readFile(itemRes.finalPath);
            updatedMap.set(itemRes.path, refreshed);
          } catch {
            // garde l'entrée existante si relecture impossible
          }
        }
      }

      setRecords((prev) => prev.map((rec) => updatedMap.get(rec.path) ?? rec));
      setDrafts((prev) => {
        const next = { ...prev };
        for (const [oldPath, newRec] of updatedMap.entries()) {
          if (oldPath !== newRec.path) delete next[oldPath];
          next[newRec.path] = makeDraftFromRecord(newRec);
        }
        return next;
      });
      setSelectedPaths((prev) => prev.map((p) => updatedMap.get(p)?.path ?? p));

      const okCount = res.results.filter((r) => r.ok).length;
      const errCount = res.results.filter((r) => !r.ok).length;
      setStatusMessage(
        res.cancelled
          ? `Lot interrompu : ${okCount} fichier(s) écrit(s), ${errCount} erreur(s).`
          : `Écriture atomique terminée : ${okCount} réussi(s), ${errCount} erreur(s).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setWriting(false);
    }
  };

  const handleCancelBatch = async () => {
    try {
      await zTagApi.cancelBatch();
      setStatusMessage(tu("Demande d’annulation du lot envoyée...", lang));
    } catch {
      // ignore
    }
  };

  const handleRestoreBackup = async (backupId: string) => {
    setWriting(true);
    setErrorMessage(null);
    try {
      const results = await zTagApi.restoreBackup(backupId);
      const okCount = results.filter((r) => r.ok).length;
      for (const r of results) {
        if (!r.ok) continue;
        try {
          const refreshed = await zTagApi.readFile(r.finalPath);
          setRecords((prev) => prev.map((rec) => (rec.path === r.path || rec.path === r.finalPath ? refreshed : rec)));
          setDrafts((prev) => ({ ...prev, [refreshed.path]: makeDraftFromRecord(refreshed) }));
        } catch {
          // ignore
        }
      }
      setStatusMessage(`Sauvegarde ${backupId} restaurée (${okCount}/${results.length} fichier(s)).`);
      setShowBackupsPanel(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setWriting(false);
    }
  };

  const handleAddCustomField = () => {
    const k = newCustomKey.trim();
    if (!k) return;
    updateSelectedFields((f) => upsertCustomFieldKey(f, k, newCustomValue));
    setNewCustomKey('');
    setNewCustomValue('');
  };

  const handleUpdateCustomFieldByKey = (key: string, value: string) => {
    updateSelectedFields((f) => upsertCustomFieldKey(f, key, value));
  };

  const handleDeleteCustomFieldByKey = (key: string) => {
    updateSelectedFields((f) => removeCustomFieldKey(f, key));
  };

  const handleDismissRecovery = async (backupId: string) => {
    try {
      await zTagApi.dismissRecovery(backupId);
      await refreshBackups();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  if (!open) return null;

  const effectiveCoverSrc = (() => {
    if (!primaryRecord || !primaryDraft) return null;
    if (primaryDraft.coverAction.action === 'remove') return null;
    if (primaryDraft.coverAction.action === 'set' && primaryDraft.coverAction.base64) {
      return `data:${primaryDraft.coverAction.mime ?? 'image/jpeg'};base64,${primaryDraft.coverAction.base64}`;
    }
    if (primaryRecord.cover) {
      return `data:${primaryRecord.cover.mime};base64,${primaryRecord.cover.base64}`;
    }
    return null;
  })();

  const renderTextField = (key: keyof ZTagFields, label: string, placeholder = '') => {
    const shared = getSharedTextValue(key);
    return (
      <div className="ztag-field">
        <label>{label}</label>
        <input
          type="text"
          className="ztag-input"
          value={shared.value}
          placeholder={shared.mixed ? tu("‹ Valeurs multiples ›", lang) : placeholder}
          disabled={selectedWritableRecords.length === 0}
          onChange={(e) => {
            const val = e.target.value;
            updateSelectedFields((f) => ({ ...f, [key]: val }));
          }}
        />
      </div>
    );
  };

  const renderNumberField = (key: keyof ZTagFields, label: string, placeholder = '') => {
    const shared = getSharedNumberValue(key);
    return (
      <div className="ztag-field">
        <label>{label}</label>
        <input
          type="number"
          className="ztag-input"
          value={shared.value}
          placeholder={shared.mixed ? tu("‹ Multiples ›", lang) : placeholder}
          disabled={selectedWritableRecords.length === 0}
          onChange={(e) => {
            const raw = e.target.value.trim();
            const parsed = raw === '' ? null : Math.max(0, parseInt(raw, 10));
            updateSelectedFields((f) => ({ ...f, [key]: Number.isFinite(parsed) ? parsed : null }));
          }}
        />
      </div>
    );
  };

  return (
    <div className="ztag-backdrop" role="dialog" aria-modal="true" aria-label="Z-Tag">
      <div className="ztag-modal">
        {/* En-tête */}
        <header className="ztag-header">
          <div className="ztag-header-left">
            <span className="ztag-pill ztag-pill-green">
              <ShieldCheck size={12} style={{ marginRight: 4 }} />
              {tu("Sans réencodage audio", lang)}
            </span>
          </div>
          <div className="ztag-header-center">
            <div className="ztag-title">
              <EffectName name="Z-Tag" />
            </div>
            <div className="ztag-subtitle">{tu("Éditeur de métadonnées et pochettes HD par lots", lang)}</div>
          </div>
          <div className="ztag-header-right">
            <button
              type="button"
              className="ztag-btn ztag-btn-sm"
              onClick={() => setShowBackupsPanel((v) => !v)}
              disabled={!desktopAvailable}
              title={tu("Voir et restaurer les sauvegardes de session", lang)}
            >
              <RotateCcw size={13} />
              Sauvegardes ({backups.length})
            </button>
            <button
              type="button"
              className="ztag-btn ztag-btn-sm"
              onClick={onClose}
              disabled={writing}
              aria-label={tu("Fermer Z-Tag", lang)}
            >
              <X size={14} />
            </button>
          </div>
        </header>

        {/* Barre d'actions */}
        <div className="ztag-toolbar">
          <button
            type="button"
            className="ztag-btn ztag-btn-primary"
            onClick={handlePickFiles}
            disabled={!desktopAvailable || loading || writing}
          >
            <FileAudio size={14} />
            {tu("Ouvrir fichier(s)", lang)}
          </button>
          <button
            type="button"
            className="ztag-btn ztag-btn-primary"
            onClick={handlePickFolder}
            disabled={!desktopAvailable || loading || writing}
          >
            <FolderOpen size={14} />
            {tu("Ouvrir dossier", lang)}
          </button>
          <label className="ztag-check-label" title={tu("Inclure les sous-dossiers lors de l’analyse", lang)}>
            <input
              type="checkbox"
              checked={recursiveScan}
              onChange={(e) => setRecursiveScan(e.target.checked)}
            />
            {tu("Sous-dossiers", lang)}
          </label>
          <span className="ztag-sep" />
          <label className="ztag-check-label" title={tu("ID3v2.3 recommandé pour une compatibilité Windows maximale", lang)}>
            <input
              type="checkbox"
              checked={id3v2UseV23}
              onChange={(e) => setId3v2UseV23(e.target.checked)}
            />
            {tu("ID3v2.3 (compatibilité Windows)", lang)}
          </label>
          <span className="ztag-sep" />
          <span className="ztag-pill">{records.length} fichier(s)</span>
          {diffPreview.length > 0 && (
            <span className="ztag-pill ztag-pill-green">{diffPreview.length} modifié(s)</span>
          )}
        </div>

        {/* Panneau Sauvegardes */}
        {showBackupsPanel && (
          <div className="ztag-note-banner" style={{ margin: '8px 14px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{tu("Sauvegardes de métadonnées de la session", lang)}</strong>
              <button type="button" className="ztag-btn ztag-btn-sm" onClick={() => setShowBackupsPanel(false)}>
                {tu("Fermer", lang)}
              </button>
            </div>
            {backups.length === 0 ? (
              <span>{tu("Aucune sauvegarde créée dans cette session.", lang)}</span>
            ) : (
              backups.map((b) => (
                <div
                  key={b.backupId}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                >
                  <span>
                    {b.backupId} ({b.fileCount} fichier(s), {new Date(b.createdAtEpochMs).toLocaleTimeString()})
                  </span>
                  <button
                    type="button"
                    className="ztag-btn ztag-btn-sm"
                    disabled={writing}
                    onClick={() => handleRestoreBackup(b.backupId)}
                  >
                    <RotateCcw size={12} /> {tu("Restaurer", lang)}
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* Bandeau récupération d'opérations interrompues */}
        {pendingRecovery && (
          <div className="ztag-note-banner is-warn" style={{ margin: '8px 14px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <strong>{tu("Récupération détectée (opération interrompue ou fichiers temporaires orphelins)", lang)}</strong>
            {pendingRecovery.interruptedBatches.map((b) => (
              <div key={b.backupId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span>
                  Lot interrompu {b.backupId} ({b.fileCount} fichier(s), statut : {b.status})
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="ztag-btn ztag-btn-sm"
                    disabled={writing}
                    onClick={() => handleRestoreBackup(b.backupId)}
                  >
                    <RotateCcw size={12} /> {tu("Restaurer", lang)}
                  </button>
                  <button
                    type="button"
                    className="ztag-btn ztag-btn-sm"
                    disabled={writing}
                    onClick={() => handleDismissRecovery(b.backupId)}
                  >
                    {tu("Ignorer", lang)}
                  </button>
                </div>
              </div>
            ))}
            {pendingRecovery.orphanTempFiles.length > 0 && (
              <div style={{ fontSize: 10.5 }}>
                Fichier(s) temporaire(s) orphelin(s) conservé(s) pour sécurité : {pendingRecovery.orphanTempFiles.join(', ')}
              </div>
            )}
          </div>
        )}

        {/* Messages d'état */}
        {!desktopAvailable && (
          <div className="ztag-note-banner is-warn" style={{ margin: '8px 14px 0' }}>
            <AlertTriangle size={13} style={{ display: 'inline', marginRight: 6 }} />
            {tu("Mode navigateur détecté : l’accès direct aux fichiers audio sur disque et l’écriture atomique via Lofty nécessitent l’application desktop Audio ToolZ (Tauri).", lang)}
          </div>
        )}
        {errorMessage && (
          <div className="ztag-note-banner is-warn" style={{ margin: '8px 14px 0' }}>
            <AlertTriangle size={13} style={{ display: 'inline', marginRight: 6 }} />
            {errorMessage}
          </div>
        )}

        {/* Corps principal */}
        <div className="ztag-body">
          {/* Colonne gauche : liste multi-sélection */}
          <aside className="ztag-left">
            <div className="ztag-list-head">
              <span style={{ fontWeight: 700, color: accent2Css }}>
                Sélection : {selectedPaths.length}/{records.length}
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="ztag-btn ztag-btn-sm"
                  disabled={records.length === 0}
                  onClick={() => setSelectedPaths(records.map((r) => r.path))}
                >
                  Tous
                </button>
                <button
                  type="button"
                  className="ztag-btn ztag-btn-sm"
                  disabled={selectedPaths.length === 0}
                  onClick={() => setSelectedPaths([])}
                >
                  Aucun
                </button>
              </div>
            </div>

            {records.length === 0 ? (
              <div className="ztag-empty">
                <FileAudio size={34} color={accent2Css} />
                <div>{tu("Ouvrez un fichier audio ou un dossier pour éditer ses métadonnées.", lang)}</div>
                <div style={{ fontSize: 10.5, opacity: 0.72 }}>
                  {tu("Formats supportés en écriture : MP3, FLAC, WAV, AIFF, M4A, OGG, OPUS, APE. WMA en lecture seule.", lang)}
                </div>
              </div>
            ) : (
              <div className="ztag-list-scroll">
                {records.map((rec) => {
                  const isSel = selectedPaths.includes(rec.path);
                  const isDirty = dirtyPathSet.has(rec.path);
                  const draft = drafts[rec.path];
                  const displayTitle = draft?.fields.title || rec.fileName;
                  const displayArtist = draft?.fields.artist || tu("Artiste inconnu", lang);
                  const trackNum = draft?.fields.trackNumber;
                  const trackLabel = trackNum != null ? String(trackNum).padStart(2, '0') : '--';
                  const coverState: 'downloading' | 'pending-set' | 'pending-remove' | 'embedded' | 'none' =
                    isSel && hdFetchingUrl !== null
                      ? 'downloading'
                      : draft?.coverAction.action === 'set'
                      ? 'pending-set'
                      : draft?.coverAction.action === 'remove' && rec.cover
                      ? 'pending-remove'
                      : rec.cover
                      ? 'embedded'
                      : 'none';
                  const bitrateLabel =
                    rec.bitrateKbps != null && rec.bitrateKbps > 0
                      ? `${rec.bitrateKbps} kbps`
                      : rec.overallBitrateKbps != null && rec.overallBitrateKbps > 0
                      ? `${rec.overallBitrateKbps} kbps (global)`
                      : '';
                  return (
                    <div
                      key={rec.path}
                      className={`ztag-file-row${isSel ? ' is-selected' : ''}${!rec.writable || rec.readOnlyFs ? ' is-readonly' : ''}`}
                      onClick={(e) => toggleSelectPath(rec.path, e.ctrlKey || e.metaKey)}
                      title={rec.formatNote}
                    >
                      <input
                        type="checkbox"
                        checked={isSel}
                        onChange={() => toggleSelectPath(rec.path, true)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Sélectionner ${rec.fileName}`}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div className="ztag-file-name">
                          <span style={{ color: accent2Css, fontWeight: 700, marginRight: 6 }}>{trackLabel}</span>
                          {displayTitle}
                        </div>
                        <div className="ztag-file-meta">
                          {displayArtist}
                          {bitrateLabel ? ` · ${bitrateLabel}` : ''}
                          {` · ${formatDuration(rec.durationSecs)}`}
                          {draft?.newFileName ? ` -> ${draft.newFileName}` : ''}
                        </div>
                      </div>
                      <div className="ztag-file-badges">
                        {coverState === 'downloading' && (
                          <span title={tu("Téléchargement de pochette HD en cours...", lang)} style={{ color: '#fbbf24', display: 'inline-flex' }}>
                            <ImageIcon size={12} />
                          </span>
                        )}
                        {coverState === 'pending-set' && (
                          <span title={tu("Nouvelle pochette en attente d’écriture (non encore sur disque)", lang)} style={{ color: accent2Css, display: 'inline-flex' }}>
                            <ImageIcon size={12} />
                          </span>
                        )}
                        {coverState === 'pending-remove' && (
                          <span title={tu("Suppression de pochette en attente d’écriture", lang)} style={{ color: '#f87171', display: 'inline-flex' }}>
                            <ImageIcon size={12} />
                          </span>
                        )}
                        {coverState === 'embedded' && (
                          <span title={tu("Pochette embarquée dans le fichier sur disque", lang)} style={{ color: accentCss, display: 'inline-flex' }}>
                            <ImageIcon size={12} />
                          </span>
                        )}
                        {isDirty && <span className="ztag-dot-dirty" title={tu("Modifications en attente", lang)} />}
                        <span className={`ztag-pill ${!rec.writable || rec.readOnlyFs ? 'ztag-pill-warn' : ''}`}>
                          {rec.formatLabel}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Colonne droite : éditeur par onglets */}
          <section className="ztag-right">
            <div className="ztag-tabs">
              <button
                type="button"
                className={`ztag-tab${activeTab === 'metadata' ? ' is-active' : ''}`}
                onClick={() => setActiveTab('metadata')}
              >
                {tu("Métadonnées", lang)}
              </button>
              <button
                type="button"
                className={`ztag-tab${activeTab === 'cover' ? ' is-active' : ''}`}
                onClick={() => setActiveTab('cover')}
              >
                {tu("Pochette & HD", lang)}
              </button>
              <button
                type="button"
                className={`ztag-tab${activeTab === 'online' ? ' is-active' : ''}`}
                onClick={() => setActiveTab('online')}
              >
                {tu("Recherche en ligne", lang)}
              </button>
              <button
                type="button"
                className={`ztag-tab${activeTab === 'masks' ? ' is-active' : ''}`}
                onClick={() => setActiveTab('masks')}
              >
                {tu("Masques & Renommage", lang)}
              </button>
              <button
                type="button"
                className={`ztag-tab${activeTab === 'preview' ? ' is-active' : ''}`}
                onClick={() => setActiveTab('preview')}
              >
                Aperçu ({diffPreview.length})
              </button>
            </div>

            {selectedRecords.length === 0 ? (
              <div className="ztag-empty">{tu("Sélectionnez un ou plusieurs fichiers dans la liste de gauche.", lang)}</div>
            ) : (
              <div className="ztag-pane">
                {/* Note format / lecture seule */}
                {primaryRecord && (
                  <div className={`ztag-note-banner${!primaryRecord.writable || primaryRecord.readOnlyFs ? ' is-warn' : ''}`}>
                    <strong>
                      {selectedRecords.length > 1
                        ? `Édition par lots (${selectedWritableRecords.length} modifiable(s) sur ${selectedRecords.length})`
                        : `${primaryRecord.fileName} (${primaryRecord.formatLabel})`}
                    </strong>
                    {' : '}
                    {primaryRecord.error
                      ? `Erreur lecture : ${primaryRecord.error}`
                      : primaryRecord.readOnlyFs
                      ? tu("Fichier en lecture seule sur le disque (écriture bloquée).", lang)
                      : primaryRecord.formatNote}
                  </div>
                )}

                {/* ONGLET 1 : MÉTADONNÉES */}
                {activeTab === 'metadata' && (
                  <>
                    <div className="ztag-section-card">
                      <div className="ztag-section-title">
                        <span>{tu("Outils rapides sur la sélection", lang)}</span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          <button
                            type="button"
                            className="ztag-btn ztag-btn-sm"
                            disabled={selectedWritableRecords.length === 0}
                            onClick={handleAutoNumber}
                          >
                            {tu("Numéroter 1..N", lang)}
                          </button>
                          <button
                            type="button"
                            className="ztag-btn ztag-btn-sm"
                            disabled={selectedWritableRecords.length === 0}
                            onClick={() => handleCaseTransform('title')}
                          >
                            {tu("Casse Titre", lang)}
                          </button>
                          <button
                            type="button"
                            className="ztag-btn ztag-btn-sm"
                            disabled={selectedWritableRecords.length === 0}
                            onClick={() => handleCaseTransform('upper')}
                          >
                            {tu("MAJ", lang)}
                          </button>
                          <button
                            type="button"
                            className="ztag-btn ztag-btn-sm"
                            disabled={selectedWritableRecords.length === 0}
                            onClick={() => handleCaseTransform('lower')}
                          >
                            {tu("min", lang)}
                          </button>
                          <button
                            type="button"
                            className="ztag-btn ztag-btn-sm"
                            disabled={selectedWritableRecords.length === 0}
                            onClick={() => handleCaseTransform('sentence')}
                          >
                            {tu("Phrase", lang)}
                          </button>
                        </div>
                      </div>

                      <div className="ztag-grid-2">
                        {renderTextField('title', tu("Titre", lang))}
                        {renderTextField('artist', tu("Artiste", lang))}
                        {renderTextField('album', tu("Album", lang))}
                        {renderTextField('albumArtist', tu("Artiste de l’album", lang))}
                        {renderTextField('genre', tu("Genre", lang))}
                        {renderTextField('composer', tu("Compositeur", lang))}
                      </div>

                      <div className="ztag-grid-4">
                        {renderNumberField('trackNumber', tu("N° piste", lang))}
                        {renderNumberField('trackTotal', tu("Total pistes", lang))}
                        {renderNumberField('discNumber', tu("N° disque", lang))}
                        {renderNumberField('year', tu("Année", lang))}
                      </div>

                      <div className="ztag-grid-2">
                        <div className="ztag-field">
                          <label>{tu("Commentaires", lang)}</label>
                          <textarea
                            className="ztag-textarea"
                            value={getSharedTextValue('comment').value}
                            placeholder={getSharedTextValue('comment').mixed ? tu("‹ Valeurs multiples ›", lang) : ''}
                            disabled={selectedWritableRecords.length === 0}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateSelectedFields((f) => ({ ...f, comment: val }));
                            }}
                          />
                        </div>
                        <div className="ztag-field">
                          <label>{tu("Paroles", lang)}</label>
                          <textarea
                            className="ztag-textarea"
                            value={getSharedTextValue('lyrics').value}
                            placeholder={getSharedTextValue('lyrics').mixed ? tu("‹ Valeurs multiples ›", lang) : ''}
                            disabled={selectedWritableRecords.length === 0}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateSelectedFields((f) => ({ ...f, lyrics: val }));
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Champs personnalisés (fusion sûre multi-sélection) */}
                    <div className="ztag-section-card">
                      <div className="ztag-section-title">
                        <span>{tu("Champs personnalisés (les champs non modifiés restent intacts)", lang)}</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr auto', gap: 6 }}>
                        <input
                          type="text"
                          className="ztag-input"
                          value={newCustomKey}
                          placeholder={tu("Nouvelle clé (ex. LABEL)", lang)}
                          disabled={selectedWritableRecords.length === 0}
                          onChange={(e) => setNewCustomKey(e.target.value)}
                        />
                        <input
                          type="text"
                          className="ztag-input"
                          value={newCustomValue}
                          placeholder={tu("Valeur à appliquer au lot", lang)}
                          disabled={selectedWritableRecords.length === 0}
                          onChange={(e) => setNewCustomValue(e.target.value)}
                        />
                        <button
                          type="button"
                          className="ztag-btn ztag-btn-sm"
                          disabled={selectedWritableRecords.length === 0 || !newCustomKey.trim()}
                          onClick={handleAddCustomField}
                        >
                          <Plus size={12} /> {tu("Ajouter", lang)}
                        </button>
                      </div>
                      {selectedCustomFieldSummary.length === 0 ? (
                        <div style={{ fontSize: 11, opacity: 0.65 }}>{tu("Aucun champ personnalisé sur la sélection.", lang)}</div>
                      ) : (
                        selectedCustomFieldSummary.map((item) => (
                          <div key={item.key} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1.4fr auto', gap: 6, alignItems: 'center' }}>
                            <span
                              className={`ztag-pill ${item.scope === 'common' ? 'ztag-pill-green' : 'ztag-pill-warn'}`}
                              title={
                                item.scope === 'common'
                                  ? tu("Présent sur tous les fichiers sélectionnés", lang)
                                  : `Spécifique à ${item.presentCount}/${item.totalCount} fichier(s) ; reste intact tant que non modifié`
                              }
                            >
                              {item.scope === 'common' ? tu("Commun", lang) : `${item.presentCount}/${item.totalCount}`}
                            </span>
                            <input
                              type="text"
                              className="ztag-input"
                              value={item.key}
                              readOnly
                              title={tu("Clé du champ personnalisé", lang)}
                            />
                            <input
                              type="text"
                              className="ztag-input"
                              value={item.value}
                              placeholder={
                                item.mixed
                                  ? tu("‹ Valeurs multiples (saisir pour écraser cette clé) ›", lang)
                                  : item.scope === 'specific'
                                  ? tu("‹ Spécifique (saisir pour appliquer au lot) ›", lang)
                                  : ''
                              }
                              disabled={selectedWritableRecords.length === 0}
                              onChange={(e) => handleUpdateCustomFieldByKey(item.key, e.target.value)}
                            />
                            <button
                              type="button"
                              className="ztag-btn ztag-btn-sm ztag-btn-danger"
                              disabled={selectedWritableRecords.length === 0}
                              onClick={() => handleDeleteCustomFieldByKey(item.key)}
                              aria-label={`Supprimer ${item.key}`}
                              title={`Supprimer la clé ${item.key} de la sélection`}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}

                {/* ONGLET 2 : POCHETTE & RECHERCHE HD (mutualisée Z-Ripper) */}
                {activeTab === 'cover' && (
                  <>
                    <div className="ztag-section-card">
                      <div className="ztag-section-title">
                        <span>Pochette actuelle ({selectedWritableRecords.length} fichier(s) ciblé(s))</span>
                      </div>
                      <div className="ztag-cover-layout">
                        <div className="ztag-cover-box">
                          {effectiveCoverSrc ? (
                            <img src={effectiveCoverSrc} alt={tu("Pochette de l'album", lang)} />
                          ) : (
                            <span>{tu("Aucune pochette", lang)}</span>
                          )}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div style={{ fontSize: 11, opacity: 0.85 }}>
                            {primaryDraft?.coverAction.action === 'set'
                              ? `Nouvelle pochette en attente (${primaryDraft.coverAction.mime ?? 'image/jpeg'})`
                              : primaryDraft?.coverAction.action === 'remove'
                              ? tu("Suppression de la pochette en attente", lang)
                              : primaryRecord?.cover
                              ? `${primaryRecord.cover.mime} · ${
                                  primaryRecord.cover.width && primaryRecord.cover.height
                                    ? `${primaryRecord.cover.width}×${primaryRecord.cover.height} px · `
                                    : ''
                                }${formatBytes(primaryRecord.cover.sizeBytes)}`
                              : tu("Aucune pochette embarquée dans le fichier.", lang)}
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            <input
                              ref={coverFileInputRef}
                              type="file"
                              accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                              style={{ display: 'none' }}
                              onChange={handleLocalCoverUpload}
                            />
                            <button
                              type="button"
                              className="ztag-btn ztag-btn-primary"
                              disabled={selectedWritableRecords.length === 0}
                              onClick={() => coverFileInputRef.current?.click()}
                            >
                              <ImageIcon size={13} />
                              {tu("Choisir une image (JPG / PNG)", lang)}
                            </button>
                            <button
                              type="button"
                              className="ztag-btn ztag-btn-danger"
                              disabled={selectedWritableRecords.length === 0}
                              onClick={handleRemoveCover}
                            >
                              <Trash2 size={13} />
                              {tu("Supprimer la pochette", lang)}
                            </button>
                          </div>
                          <div style={{ fontSize: 10.5, opacity: 0.7 }}>
                            {tu("Validation automatique JPEG/PNG et limite 12 Mo. L’action s’applique à toute la sélection modifiable.", lang)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Moteur de recherche HD mutualisé depuis Z-Ripper */}
                    <div className="ztag-section-card">
                      <div className="ztag-section-title">
                        <span>{tu("Recherche de pochettes HD (Apple Music + MusicBrainz Cover Art Archive)", lang)}</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                        <div className="ztag-field">
                          <label>{tu("Artiste", lang)}</label>
                          <input
                            type="text"
                            className="ztag-input"
                            value={hdArtist}
                            onChange={(e) => setHdArtist(e.target.value)}
                          />
                        </div>
                        <div className="ztag-field">
                          <label>{tu("Album", lang)}</label>
                          <input
                            type="text"
                            className="ztag-input"
                            value={hdAlbum}
                            onChange={(e) => setHdAlbum(e.target.value)}
                          />
                        </div>
                        <div className="ztag-field">
                          <label>{tu("Titre (optionnel)", lang)}</label>
                          <input
                            type="text"
                            className="ztag-input"
                            value={hdTitle}
                            onChange={(e) => setHdTitle(e.target.value)}
                          />
                        </div>
                        <button
                          type="button"
                          className="ztag-btn ztag-btn-primary"
                          disabled={hdSearching}
                          onClick={handleSearchHdCovers}
                        >
                          <Search size={13} />
                          {hdSearching ? tu("Recherche...", lang) : tu("Rechercher", lang)}
                        </button>
                      </div>

                      {hdResults.length > 0 && (
                        <div className="ztag-hd-grid">
                          {hdResults.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              className="ztag-hd-card"
                              disabled={selectedWritableRecords.length === 0 || hdFetchingUrl !== null}
                              onClick={() => handleSelectHdCover(cand)}
                              title={`Appliquer ${cand.artist} - ${cand.title}`}
                            >
                              <img src={cand.thumbUrl} alt={`${cand.artist} - ${cand.title}`} loading="lazy" />
                              <span style={{ fontSize: 10, fontWeight: 700, color: accentCss, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {cand.title}
                              </span>
                              <span style={{ fontSize: 9.5, opacity: 0.78, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {hdFetchingUrl === cand.hdUrl ? tu("Téléchargement...", lang) : cand.source}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* ONGLET RECHERCHE MÉTADONNÉES EN LIGNE (mutualisé Z-Ripper) */}
                {activeTab === 'online' && (
                  <>
                    <div className="ztag-section-card">
                      <div className="ztag-section-title">
                        <span>{tu("Rechercher les métadonnées d’album en ligne (Apple Music + MusicBrainz)", lang)}</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'end' }}>
                        <div className="ztag-field">
                          <label>{tu("Artiste / Album", lang)}</label>
                          <input
                            type="text"
                            className="ztag-input"
                            value={onlineQuery}
                            placeholder={tu("Ex. Daft Punk Discovery", lang)}
                            onChange={(e) => setOnlineQuery(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSearchOnlineMetadata();
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          className="ztag-btn ztag-btn-primary"
                          disabled={onlineSearching || !onlineQuery.trim()}
                          onClick={handleSearchOnlineMetadata}
                        >
                          <Search size={13} />
                          {onlineSearching ? tu("Recherche...", lang) : tu("Rechercher", lang)}
                        </button>
                      </div>

                      <label className="ztag-check-label">
                        <input
                          type="checkbox"
                          checked={onlineOverwriteExisting}
                          onChange={(e) => setOnlineOverwriteExisting(e.target.checked)}
                        />
                        {tu("Autoriser le remplacement des tags déjà renseignés (sinon seuls les champs vides sont remplis)", lang)}
                      </label>

                      {onlineWarnings.length > 0 && (
                        <div className="ztag-note-banner is-warn">
                          {onlineWarnings.join(' ')}
                        </div>
                      )}

                      {onlineResults.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                          {onlineResults.map((rel) => (
                            <div
                              key={`${rel.source}-${rel.id}`}
                              style={{
                                display: 'grid',
                                gridTemplateColumns: '42px 1fr auto',
                                gap: 10,
                                alignItems: 'center',
                                padding: '6px 8px',
                                borderRadius: 8,
                                border:
                                  onlineSelectedRelease?.id === rel.id
                                    ? `1px solid ${accentCss}`
                                    : cardBorderCss,
                                background: cardBgCss,
                              }}
                            >
                              <div
                                style={{
                                  width: 42,
                                  height: 42,
                                  borderRadius: 5,
                                  overflow: 'hidden',
                                  background: 'rgba(0,0,0,0.4)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {rel.coverUrl ? (
                                  <img src={rel.coverUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                ) : (
                                  <ImageIcon size={16} opacity={0.4} />
                                )}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {rel.album}
                                </div>
                                <div style={{ fontSize: 10.5, opacity: 0.78 }}>
                                  {rel.artist}
                                  {rel.year ? ` · ${rel.year}` : ''}
                                  {rel.genre ? ` · ${rel.genre}` : ''}
                                  {rel.trackCount ? ` · ${rel.trackCount} pistes` : ''}
                                  {` · ${rel.source === 'itunes' ? 'Apple Music' : 'MusicBrainz'}`}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="ztag-btn ztag-btn-sm"
                                disabled={onlineLoadingTracks}
                                onClick={() => handleLoadOnlineTracks(rel)}
                              >
                                {onlineLoadingTracks && onlineSelectedRelease?.id === rel.id ? tu("Chargement...", lang) : tu("Charger les pistes", lang)}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {onlineSelectedRelease && onlineMatchReport && (
                      <div className="ztag-section-card">
                        <div className="ztag-section-title">
                          <span>
                            Appariement : {onlineSelectedRelease.artist} - {onlineSelectedRelease.album}
                            {onlineSelectedRelease.discCount && onlineSelectedRelease.discCount > 1
                              ? ` (${onlineSelectedRelease.discCount} disques)`
                              : ''}
                          </span>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {onlineSelectedRelease.coverUrl && (
                              <button
                                type="button"
                                className="ztag-btn ztag-btn-sm"
                                disabled={selectedWritableRecords.length === 0 || hdFetchingUrl !== null}
                                onClick={handleApplyOnlineAlbumCover}
                              >
                                <ImageIcon size={12} />
                                {hdFetchingUrl === onlineSelectedRelease.coverUrl ? tu("Téléchargement...", lang) : 'Pochette album'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="ztag-btn ztag-btn-sm"
                              disabled={selectedWritableRecords.length === 0}
                              onClick={() => handleApplyOnlineRelease(false)}
                            >
                              {tu("Infos album seules", lang)}
                            </button>
                            <button
                              type="button"
                              className="ztag-btn ztag-btn-sm ztag-btn-primary"
                              disabled={
                                onlineMatchReport.hasDuplicates ||
                                onlineMatchReport.rows.filter(isMatchRowChecked).length === 0
                              }
                              onClick={() => handleApplyOnlineRelease(true)}
                            >
                              Appliquer l’appariement ({onlineMatchReport.rows.filter(isMatchRowChecked).length})
                            </button>
                          </div>
                        </div>

                        {(onlineMatchReport.hasDuplicates ||
                          onlineMatchReport.extraFilesWarning ||
                          onlineMatchReport.missingTracks.length > 0) && (
                          <div className="ztag-note-banner is-warn">
                            {onlineMatchReport.hasDuplicates && (
                              <div>
                                Doublon détecté sur : {onlineMatchReport.duplicateTrackKeys.join(', ')}. Modifiez manuellement les associations avant d’appliquer.
                              </div>
                            )}
                            {onlineMatchReport.extraFilesWarning && <div>{onlineMatchReport.extraFilesWarning}</div>}
                            {onlineMatchReport.missingTracks.length > 0 && (
                              <div>
                                {onlineMatchReport.missingTracks.length} piste(s) de l’album non associée(s) à la sélection actuelle.
                              </div>
                            )}
                          </div>
                        )}

                        <table className="ztag-diff-table">
                          <thead>
                            <tr>
                              <th style={{ width: 24 }} />
                              <th>{tu("Fichier", lang)}</th>
                              <th>{tu("D/P actuels", lang)}</th>
                              <th>{tu("Titre actuel", lang)}</th>
                              <th>{tu("Piste proposée (modifiable)", lang)}</th>
                              <th>{tu("Artiste piste", lang)}</th>
                              <th>{tu("D/P", lang)}</th>
                              <th>{tu("Confiance / Anomalie", lang)}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {onlineMatchReport.rows.map((row) => {
                              const checked = isMatchRowChecked(row);
                              const tracks = onlineSelectedRelease.tracks ?? [];
                              const confBadge =
                                row.duplicate
                                  ? { cls: 'ztag-pill-err', label: tu("Doublon", lang) }
                                  : row.confidence === 'manual'
                                  ? { cls: 'ztag-pill-green', label: tu("Manuel", lang) }
                                  : row.confidence === 'exact-number'
                                  ? { cls: 'ztag-pill-green', label: tu("Exact (N°)", lang) }
                                  : row.confidence === 'exact-title'
                                  ? { cls: 'ztag-pill-green', label: tu("Exact (Titre)", lang) }
                                  : row.confidence === 'suggested'
                                  ? { cls: 'ztag-pill-warn', label: tu("Suggestion", lang) }
                                  : row.confidence === 'ambiguous'
                                  ? { cls: 'ztag-pill-warn', label: tu("Ambigu", lang) }
                                  : { cls: '', label: tu("Aucune", lang) };
                              return (
                                <tr key={row.path}>
                                  <td>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={row.duplicate || !row.matchedTrack}
                                      onChange={(e) =>
                                        setTrackCheckOverrides((prev) => ({
                                          ...prev,
                                          [row.path]: e.target.checked,
                                        }))
                                      }
                                      aria-label={`Confirmer association pour ${row.fileName}`}
                                    />
                                  </td>
                                  <td>{row.fileName}</td>
                                  <td>
                                    {row.existingDisc != null ? `D${row.existingDisc}-` : ''}
                                    {row.existingTrack != null ? String(row.existingTrack).padStart(2, '0') : '--'}
                                  </td>
                                  <td>{row.existingTitle || '—'}</td>
                                  <td>
                                    <select
                                      className="ztag-select"
                                      style={{ padding: '3px 6px', fontSize: 11 }}
                                      value={row.matchedTrackKey ?? ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setTrackManualOverrides((prev) => ({
                                          ...prev,
                                          [row.path]: val === '' ? null : val,
                                        }));
                                        setTrackCheckOverrides((prev) => ({
                                          ...prev,
                                          [row.path]: val !== '',
                                        }));
                                      }}
                                    >
                                      <option value="">{tu("Aucune correspondance", lang)}</option>
                                      {tracks.map((tr) => {
                                        const k = makeTrackKey(tr);
                                        return (
                                          <option key={k} value={k}>
                                            {k} · {tr.title}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  </td>
                                  <td>{row.matchedTrack?.artist || '—'}</td>
                                  <td>
                                    {row.matchedTrack
                                      ? `D${row.matchedTrack.discNumber ?? 1}-${String(row.matchedTrack.number).padStart(2, '0')}`
                                      : '—'}
                                  </td>
                                  <td>
                                    <span className={`ztag-pill ${confBadge.cls}`} title={row.anomaly ?? undefined}>
                                      {confBadge.label}
                                    </span>
                                    {row.anomaly && (
                                      <div style={{ fontSize: 10, color: '#fbbf24', marginTop: 2 }}>{row.anomaly}</div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}

                {/* ONGLET 3 : SYNCHRONISATION NOM DE FICHIER <-> TAGS */}
                {activeTab === 'masks' && (
                  <>
                    {/* A. Tags vers nom du fichier */}
                    <div className="ztag-section-card">
                      <div className="ztag-section-title">
                        <span>{tu("A. Tags → Nom du fichier", lang)}</span>
                        <button
                          type="button"
                          className="ztag-btn ztag-btn-sm ztag-btn-primary"
                          disabled={tagsToFilenameRows.filter(isRenameRowChecked).length === 0}
                          onClick={handleApplyMaskToFilenames}
                        >
                          <Wand2 size={12} />
                          Planifier le renommage ({tagsToFilenameRows.filter(isRenameRowChecked).length})
                        </button>
                      </div>
                      <div style={{ fontSize: 10.5, opacity: 0.78 }}>
                        {tu("Variables :", lang)} <code>{'{artist}'}</code>, <code>{'{title}'}</code>, <code>{'{album}'}</code>,{' '}
                        <code>{'{track}'}</code>, <code>{'{year}'}</code>, <code>{'{genre}'}</code>, <code>{'{disc}'}</code> {tu("(extension d’origine conservée, caractères interdits Windows nettoyés).", lang)}
                      </div>
                      <div className="ztag-grid-2">
                        <div className="ztag-field">
                          <label>{tu("Modèle personnalisable", lang)}</label>
                          <input
                            type="text"
                            className="ztag-input"
                            value={mask}
                            onChange={(e) => setMask(e.target.value)}
                          />
                        </div>
                        <div className="ztag-field">
                          <label>{tu("Préréglages", lang)}</label>
                          <select
                            className="ztag-select"
                            value={MASK_PRESETS.includes(mask) ? mask : ''}
                            onChange={(e) => e.target.value && setMask(e.target.value)}
                          >
                            <option value="">{tu("Choisir un modèle...", lang)}</option>
                            {MASK_PRESETS.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      {tagsToFilenameRows.length > 0 && (
                        <table className="ztag-diff-table">
                          <thead>
                            <tr>
                              <th style={{ width: 24 }} />
                              <th>{tu("Nom actuel", lang)}</th>
                              <th>{tu("Nom proposé", lang)}</th>
                              <th>{tu("Statut", lang)}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {tagsToFilenameRows.map((row) => {
                              const checked = isRenameRowChecked(row);
                              return (
                                <tr key={row.path}>
                                  <td>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={Boolean(row.error || row.collision || !row.changed)}
                                      onChange={(e) =>
                                        setRenameSelectionOverrides((prev) => ({
                                          ...prev,
                                          [row.path]: e.target.checked,
                                        }))
                                      }
                                      aria-label={`Inclure ${row.currentFileName}`}
                                    />
                                  </td>
                                  <td>{row.currentFileName}</td>
                                  <td className={row.changed && !row.error ? 'ztag-diff-after' : undefined}>
                                    {row.proposedFileName}
                                  </td>
                                  <td>
                                    {row.error ? (
                                      <span className="ztag-pill ztag-pill-err">{row.error}</span>
                                    ) : row.changed ? (
                                      <span className="ztag-pill ztag-pill-green">{tu("Prêt", lang)}</span>
                                    ) : (
                                      <span className="ztag-pill">{tu("Inchangé", lang)}</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>

                    {/* B. Nom du fichier vers Tags */}
                    <div className="ztag-section-card">
                      <div className="ztag-section-title">
                        <span>{tu("B. Nom du fichier → Tags (Artiste & Titre)", lang)}</span>
                        <button
                          type="button"
                          className="ztag-btn ztag-btn-sm ztag-btn-primary"
                          disabled={filenameToTagsRows.filter(isExtractRowChecked).length === 0}
                          onClick={handleExtractTagsFromFilenames}
                        >
                          <Wand2 size={12} />
                          Appliquer aux brouillons ({filenameToTagsRows.filter(isExtractRowChecked).length})
                        </button>
                      </div>

                      <div className="ztag-grid-2">
                        <div className="ztag-field">
                          <label>{tu("Séparateur", lang)}</label>
                          <select
                            className="ztag-select"
                            value={sepPreset}
                            onChange={(e) => setSepPreset(e.target.value as ZTagSeparatorPreset)}
                          >
                            {SEPARATOR_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {tu(opt.label, lang)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="ztag-field">
                          <label>{tu("Sens de lecture", lang)}</label>
                          <select
                            className="ztag-select"
                            value={extractOrder}
                            onChange={(e) => setExtractOrder(e.target.value as ZTagExtractOrder)}
                          >
                            <option value="artist-title">{tu("Artiste → Titre", lang)}</option>
                            <option value="title-artist">{tu("Titre → Artiste", lang)}</option>
                          </select>
                        </div>
                      </div>

                      {sepPreset === 'custom' && (
                        <div className="ztag-field">
                          <label>{tu("Séparateur personnalisé", lang)}</label>
                          <input
                            type="text"
                            className="ztag-input"
                            value={customSeparator}
                            onChange={(e) => setCustomSeparator(e.target.value)}
                            placeholder={tu("Ex.  ::  ou  | ", lang)}
                          />
                        </div>
                      )}

                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                        <label className="ztag-check-label">
                          <input
                            type="radio"
                            name="ztag-overwrite-mode"
                            checked={overwriteMode === 'empty-only'}
                            onChange={() => {
                              setOverwriteMode('empty-only');
                              setOverwriteConfirmed(false);
                            }}
                          />
                          {tu("Remplir uniquement les champs vides", lang)}
                        </label>
                        <label className="ztag-check-label">
                          <input
                            type="radio"
                            name="ztag-overwrite-mode"
                            checked={overwriteMode === 'overwrite'}
                            onChange={() => setOverwriteMode('overwrite')}
                          />
                          {tu("Remplacer les champs existants", lang)}
                        </label>
                        {overwriteMode === 'overwrite' && (
                          <label className="ztag-check-label" style={{ color: '#fbbf24' }}>
                            <input
                              type="checkbox"
                              checked={overwriteConfirmed}
                              onChange={(e) => setOverwriteConfirmed(e.target.checked)}
                            />
                            {tu("Je confirme le remplacement des tags déjà renseignés", lang)}
                          </label>
                        )}
                      </div>

                      {filenameToTagsRows.length > 0 && (
                        <table className="ztag-diff-table">
                          <thead>
                            <tr>
                              <th style={{ width: 24 }} />
                              <th>{tu("Nom actuel", lang)}</th>
                              <th>{tu("Extrait (Artiste / Titre)", lang)}</th>
                              <th>{tu("Tags existants", lang)}</th>
                              <th>{tu("Modifications proposées", lang)}</th>
                              <th>{tu("Statut", lang)}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filenameToTagsRows.map((row) => {
                              const checked = isExtractRowChecked(row);
                              const canCheck = Boolean(
                                row.extractedArtist &&
                                  row.extractedTitle &&
                                  (row.willModifyArtist || row.willModifyTitle)
                              );
                              return (
                                <tr key={row.path}>
                                  <td>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={!canCheck}
                                      onChange={(e) =>
                                        setExtractSelectionOverrides((prev) => ({
                                          ...prev,
                                          [row.path]: e.target.checked,
                                        }))
                                      }
                                      aria-label={`Inclure extraction pour ${row.currentFileName}`}
                                    />
                                  </td>
                                  <td>{row.currentFileName}</td>
                                  <td>
                                    {row.extractedArtist || '—'} / {row.extractedTitle || '—'}
                                  </td>
                                  <td>
                                    {row.existingArtist || '—'} / {row.existingTitle || '—'}
                                  </td>
                                  <td className={row.willModifyArtist || row.willModifyTitle ? 'ztag-diff-after' : undefined}>
                                    {row.willModifyArtist || row.willModifyTitle
                                      ? `${row.willModifyArtist ? `Artiste -> ${row.proposedArtist}` : ''}${
                                          row.willModifyArtist && row.willModifyTitle ? ' · ' : ''
                                        }${row.willModifyTitle ? `Titre -> ${row.proposedTitle}` : ''}`
                                      : tu("Aucune", lang)}
                                  </td>
                                  <td>
                                    {row.error ? (
                                      <span className={`ztag-pill ${row.ambiguous ? 'ztag-pill-warn' : 'ztag-pill-err'}`}>
                                        {row.ambiguous ? tu("Ambigu (décoché)", lang) : row.error}
                                      </span>
                                    ) : row.willModifyArtist || row.willModifyTitle ? (
                                      <span className="ztag-pill ztag-pill-green">{tu("Prêt", lang)}</span>
                                    ) : (
                                      <span className="ztag-pill">{tu("Protégé", lang)}</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </>
                )}

                {/* ONGLET 4 : APERÇU DIFFÉRENTIEL & RÉSULTATS */}
                {activeTab === 'preview' && (
                  <>
                    {renameCollisions.length > 0 && (
                      <div className="ztag-note-banner is-warn">
                        <strong>{tu("Collisions ou noms réservés détectés (écriture bloquée) :", lang)}</strong>
                        {renameCollisions.map((col) => (
                          <div key={`${col.reason}-${col.targetPathLower}`}>
                            {col.reason === 'reserved-name'
                              ? `Nom réservé Windows interdit : ${col.targetFileName}`
                              : `Collision intra-lot sur « ${col.targetFileName} » (${col.sourcePaths.length} fichiers ciblent le même nom)`}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="ztag-section-card">
                      <div className="ztag-section-title">
                        <span>Aperçu complet des modifications en attente ({diffPreview.length} fichier(s))</span>
                      </div>
                      {diffPreview.length === 0 ? (
                        <div style={{ fontSize: 11, opacity: 0.7 }}>
                          {tu("Aucune modification en attente. Modifiez un champ, une pochette ou un nom de fichier puis revenez ici pour vérifier avant écriture.", lang)}
                        </div>
                      ) : (
                        <table className="ztag-diff-table">
                          <thead>
                            <tr>
                              <th>{tu("Fichier", lang)}</th>
                              <th>{tu("Champ", lang)}</th>
                              <th>{tu("Avant", lang)}</th>
                              <th>{tu("Après", lang)}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {diffPreview.flatMap((fileDiff) =>
                              fileDiff.changes.map((ch, idx) => (
                                <tr key={`${fileDiff.path}-${ch.field}-${idx}`}>
                                  <td>{idx === 0 ? fileDiff.fileName : ''}</td>
                                  <td>{ch.field}</td>
                                  <td className="ztag-diff-before">{ch.before}</td>
                                  <td className="ztag-diff-after">{ch.after}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      )}
                    </div>

                    {lastBatchResult && (
                      <div className="ztag-section-card">
                        <div className="ztag-section-title">
                          <span>{tu("Rapport de la dernière écriture", lang)}</span>
                          {lastBatchResult.backupId && (
                            <button
                              type="button"
                              className="ztag-btn ztag-btn-sm"
                              disabled={writing}
                              onClick={() => handleRestoreBackup(lastBatchResult.backupId!)}
                            >
                              <RotateCcw size={12} /> {tu("Restaurer cette opération", lang)}
                            </button>
                          )}
                        </div>
                        {lastBatchResult.results.map((r) => (
                          <div key={r.path} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                            {r.ok ? (
                              <CheckCircle2 size={13} color={accentCss} />
                            ) : (
                              <AlertTriangle size={13} color="#f87171" />
                            )}
                            <span>{r.finalPath}</span>
                            {r.ok && r.verified && <span className="ztag-pill ztag-pill-green">{tu("Vérifié", lang)}</span>}
                            {r.error && <span style={{ color: '#f87171' }}>{r.error}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Pied de fenêtre */}
        <footer className="ztag-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <label className="ztag-check-label">
              <input
                type="checkbox"
                checked={createBackup}
                onChange={(e) => setCreateBackup(e.target.checked)}
              />
              {tu("Créer une sauvegarde avant écriture", lang)}
            </label>
            {statusMessage && (
              <span style={{ fontSize: 11, color: accentCss, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {statusMessage}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {writing && (
              <button type="button" className="ztag-btn ztag-btn-danger" onClick={handleCancelBatch}>
                <StopCircle size={14} />
                {tu("Annuler le lot", lang)}
              </button>
            )}
            <button
              type="button"
              className="ztag-btn"
              onClick={onClose}
              disabled={writing}
            >
              {tu("Fermer", lang)}
            </button>
            <button
              type="button"
              className="ztag-btn ztag-btn-primary"
              disabled={!desktopAvailable || diffPreview.length === 0 || renameCollisions.length > 0 || writing}
              onClick={handleWriteBatch}
              title={renameCollisions.length > 0 ? tu("Résolvez les collisions de renommage avant d’appliquer", lang) : undefined}
            >
              <Save size={14} />
              {writing ? tu("Écriture atomique...", lang) : `Appliquer (${diffPreview.length})`}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
