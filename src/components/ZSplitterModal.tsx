import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getThemePalette } from '../utils/themePalette';
import { useI18n } from '../i18n';
import { tu } from '../i18n/uiStrings';
import {
  Scissors,
  FileText,
  FileAudio,
  FolderOpen,
  Image as ImageIcon,
  AlertTriangle,
  CheckCircle2,
  StopCircle,
  X,
  ShieldCheck,
} from 'lucide-react';
import {
  computeCueSplitRanges,
  parseCueTimecodeStrict,
  parseDetailedCueSheet,
  type CuePregapPolicy,
  type DetailedCueSheet,
  type DetailedCueTrack,
} from '../audio/cueSheet';
import { validateCoverImageBytes } from '../audio/cdMetadata';
import type { ZTagCoverAction } from '../utils/zTagApi';
import { formatBytes, formatDuration } from '../utils/zTagTransforms';
import {
  buildSplitterPreviewPlan,
  isZSplitterDesktopAvailable,
  listenZSplitterProgress,
  resolveSplitterOutputExtension,
  zSplitterApi,
  type ZSplitterAudioProbe,
  type ZSplitterExecuteResult,
  type ZSplitterOutputFormat,
  type ZSplitterProgressEvent,
} from '../utils/zSplitterApi';
import { EffectName } from './EffectName';
import './zTagModal.css';

interface ZSplitterModalProps {
  open: boolean;
  onClose: () => void;
}

const NAME_TEMPLATES = [
  '{track} - {artist} - {title}',
  '{track} - {title}',
  '{artist} - {title}',
  '{album} - {track} - {title}',
];

function resolveCueSiblingPath(cueFilePath: string, fileRef: string): string {
  const ref = fileRef.trim();
  if (/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(ref)) return ref;
  const lastSep = Math.max(cueFilePath.lastIndexOf('\\'), cueFilePath.lastIndexOf('/'));
  if (lastSep < 0) return ref;
  const sep = cueFilePath[lastSep];
  const dir = cueFilePath.slice(0, lastSep);
  return `${dir}${sep}${ref.replace(/[\\/]/g, sep)}`;
}

export const ZSplitterModal: React.FC<ZSplitterModalProps> = ({ open, onClose }) => {
    const { lang } = useI18n();
const desktopAvailable = isZSplitterDesktopAvailable();

  const [cuePath, setCuePath] = useState<string>('');
  const [cueSheet, setCueSheet] = useState<DetailedCueSheet | null>(null);
  const [tracks, setTracks] = useState<DetailedCueTrack[]>([]);
  const [audioProbe, setAudioProbe] = useState<ZSplitterAudioProbe | null>(null);
  const [fileProbesByRef, setFileProbesByRef] = useState<Record<string, ZSplitterAudioProbe>>({});
  const [outputDir, setOutputDir] = useState<string>('');

  // Options de découpage, nommage et métadonnées
  const [outputFormat, setOutputFormat] = useState<ZSplitterOutputFormat>('auto');
  const [pregapPolicy, setPregapPolicy] = useState<CuePregapPolicy>('append-prev');
  const [includeHiddenTrack, setIncludeHiddenTrack] = useState(false);
  const [nameTemplate, setNameTemplate] = useState('{track} - {artist} - {title}');
  const [writeTags, setWriteTags] = useState(true);
  const [album, setAlbum] = useState('');
  const [albumArtist, setAlbumArtist] = useState('');
  const [genre, setGenre] = useState('');
  const [year, setYear] = useState<string>('');
  const [discNumber, setDiscNumber] = useState<string>('');
  const [discTotal, setDiscTotal] = useState<string>('');
  const [coverAction, setCoverAction] = useState<ZTagCoverAction | null>(null);
  const [coverInfo, setCoverInfo] = useState<string | null>(null);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ZSplitterProgressEvent | null>(null);
  const [result, setResult] = useState<ZSplitterExecuteResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const coverInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !running) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, running, onClose]);

  useEffect(() => {
    if (!open || !desktopAvailable) return;
    let unlisten: (() => void) | null = null;
    void listenZSplitterProgress((ev) => setProgress(ev)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [open, desktopAvailable]);

  const handlePickCue = async () => {
    setErrorMessage(null);
    setResult(null);
    try {
      const picked = await zSplitterApi.pickCue();
      if (!picked) return;
      const loaded = await zSplitterApi.readCueAndProbe(picked);
      setCuePath(loaded.cuePath);
      setAudioProbe(loaded.audioProbe);
      setOutputDir(loaded.defaultOutputDir);

      const dur = loaded.audioProbe?.durationSecs && loaded.audioProbe.durationSecs > 0
        ? loaded.audioProbe.durationSecs
        : undefined;
      const parsed = parseDetailedCueSheet(loaded.cueText, undefined);
      setCueSheet(parsed);
      setTracks(parsed.tracks);
      setAlbum(parsed.albumTitle);
      setAlbumArtist(parsed.albumPerformer);
      setGenre(parsed.genre);
      setYear(parsed.year != null ? String(parsed.year) : '');
      setDiscNumber(parsed.discNumber != null ? String(parsed.discNumber) : '');
      setDiscTotal(parsed.discTotal != null ? String(parsed.discTotal) : '');
      setIncludeHiddenTrack(false);

      const probeMap: Record<string, ZSplitterAudioProbe> = {};
      if (parsed.primaryFileRef && loaded.audioProbe) {
        probeMap[parsed.primaryFileRef] = loaded.audioProbe;
      }

      if (parsed.isMultiFile) {
        const missingOrUnsupported: string[] = [];
        for (const ref of parsed.fileRefs) {
          if (probeMap[ref]) {
            if (!probeMap[ref].supported) missingOrUnsupported.push(ref);
            continue;
          }
          try {
            const probed = await zSplitterApi.probeAudio(resolveCueSiblingPath(loaded.cuePath, ref));
            probeMap[ref] = probed;
            if (!probed.supported) missingOrUnsupported.push(ref);
          } catch {
            missingOrUnsupported.push(ref);
          }
        }
        setFileProbesByRef(probeMap);
        if (missingOrUnsupported.length > 0) {
          setErrorMessage(
            `CUE multi-fichiers : fichier(s) manquant(s) ou non supporté(s) (${missingOrUnsupported.join(', ')}).`
          );
        } else {
          setStatusMessage(
            `Feuille CUE multi-fichiers chargée : ${parsed.tracks.length} piste(s) sur ${parsed.fileRefs.length} fichier(s).`
          );
        }
      } else {
        setFileProbesByRef(probeMap);
        // Valider le dépassement de durée pour les CUE mono-fichier
        if (dur !== undefined) {
          setCueSheet(parseDetailedCueSheet(loaded.cueText, dur));
        }
        if (!loaded.audioExists) {
          setErrorMessage(
            `Fichier audio référencé introuvable (${parsed.primaryFileRef || tu("inconnu", lang)}). Sélectionnez le fichier audio manuellement.`
          );
        } else if (loaded.audioProbe && !loaded.audioProbe.supported) {
          setErrorMessage(loaded.audioProbe.error ?? loaded.audioProbe.splitModeNote);
        } else {
          setStatusMessage(`Feuille CUE chargée : ${parsed.tracks.length} piste(s).`);
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePickAudio = async () => {
    setErrorMessage(null);
    setResult(null);
    try {
      const picked = await zSplitterApi.pickAudio();
      if (!picked) return;
      const probe = await zSplitterApi.probeAudio(picked);
      setAudioProbe(probe);
      if (!probe.supported) {
        setErrorMessage(probe.error ?? probe.splitModeNote);
      } else {
        setStatusMessage(`Fichier audio chargé : ${probe.fileName} (${probe.formatLabel}).`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePickOutputDir = async () => {
    try {
      const dir = await zSplitterApi.pickOutputDir();
      if (dir) setOutputDir(dir);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMessage(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const v = validateCoverImageBytes(bytes);
      setCoverAction({ action: 'set', mime: v.mime, base64: v.base64 });
      setCoverInfo(`${v.width && v.height ? `${v.width}×${v.height} · ` : ''}${formatBytes(v.sizeBytes)}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const updateTrack = (idx: number, patch: Partial<DetailedCueTrack>) => {
    setTracks((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const totalDurationSec = audioProbe?.durationSecs ?? 0;

  const fileDurations = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [ref, p] of Object.entries(fileProbesByRef)) {
      if (p?.durationSecs && p.durationSecs > 0) map[ref] = p.durationSecs;
    }
    return map;
  }, [fileProbesByRef]);

  const computedTracks = useMemo(() => {
    if (tracks.length === 0 || (totalDurationSec <= 0 && Object.keys(fileDurations).length === 0)) return [];
    return computeCueSplitRanges(tracks, totalDurationSec, {
      pregapPolicy,
      includeHiddenTrack,
      hiddenTrack: cueSheet?.hiddenTrack,
      fileDurations: Object.keys(fileDurations).length > 0 ? fileDurations : undefined,
    });
  }, [tracks, totalDurationSec, pregapPolicy, includeHiddenTrack, cueSheet?.hiddenTrack, fileDurations]);

  const outputExt = useMemo(
    () => resolveSplitterOutputExtension(audioProbe?.extension ?? 'wav', outputFormat),
    [audioProbe?.extension, outputFormat]
  );

  const previewPlan = useMemo(
    () => buildSplitterPreviewPlan(computedTracks, nameTemplate, album, outputExt),
    [computedTracks, nameTemplate, album, outputExt]
  );

  const allMultiFilesReady =
    !cueSheet?.isMultiFile ||
    cueSheet.fileRefs.every((ref) => Boolean(fileProbesByRef[ref]?.supported));

  const canExecute =
    desktopAvailable &&
    !running &&
    Boolean(audioProbe?.supported) &&
    allMultiFilesReady &&
    Boolean(outputDir.trim()) &&
    previewPlan.items.length > 0 &&
    !previewPlan.hasBlockingErrors &&
    (cueSheet?.errors.length ?? 0) === 0;

  const handleExecute = async () => {
    if (!canExecute || !audioProbe) return;
    setRunning(true);
    setErrorMessage(null);
    setResult(null);
    setProgress({ currentIndex: 0, totalTracks: previewPlan.items.length, trackTitle: '', percent: 0 });
    try {
      const parsedYear = year.trim() ? parseInt(year.trim(), 10) : null;
      const parsedDisc = discNumber.trim() ? parseInt(discNumber.trim(), 10) : null;
      const parsedDiscTotal = discTotal.trim() ? parseInt(discTotal.trim(), 10) : null;

      const res = await zSplitterApi.execute({
        sourceAudioPath: audioProbe.path,
        outputDir: outputDir.trim(),
        outputFormat,
        writeTags,
        album: album.trim(),
        albumArtist: albumArtist.trim(),
        genre: genre.trim(),
        year: parsedYear && Number.isFinite(parsedYear) ? parsedYear : null,
        discNumber: parsedDisc && Number.isFinite(parsedDisc) ? parsedDisc : null,
        discTotal: parsedDiscTotal && Number.isFinite(parsedDiscTotal) ? parsedDiscTotal : null,
        coverAction: writeTags ? coverAction : null,
        tracks: previewPlan.items.map((it) => ({
          trackNumber: it.track.trackNumber,
          title: it.track.title,
          artist: it.track.performer,
          startSec: it.track.startSec,
          endSec: it.track.endSec,
          outputFileName: it.outputFileName,
          sourceAudioPath:
            cueSheet?.isMultiFile && it.track.fileRef
              ? fileProbesByRef[it.track.fileRef]?.path
              : undefined,
        })),
      });
      setResult(res);
      setStatusMessage(
        res.cancelled
          ? `Découpage annulé : ${res.succeededCount} réussie(s), ${res.cancelledCount} annulée(s).`
          : `Découpage terminé : ${res.succeededCount} réussie(s), ${res.failedCount} échouée(s).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleCancel = async () => {
    try {
      await zSplitterApi.cancel();
      setStatusMessage(tu("Annulation demandée...", lang));
    } catch {
      // ignore
    }
  };

  if (!open) return null;

  return (
    <div className="ztag-backdrop" role="dialog" aria-modal="true" aria-label="Z-Splitter">
      <div className="ztag-modal">
        <header className="ztag-header">
          <div className="ztag-header-left">
            <span className="ztag-pill ztag-pill-green">
              <ShieldCheck size={12} style={{ marginRight: 4 }} />
              {tu("Source préservée", lang)}
            </span>
          </div>
          <div className="ztag-header-center">
            <div className="ztag-title">
              <EffectName name="Z-Splitter" />
            </div>
            <div className="ztag-subtitle">{tu("Découpage CUE haute précision avec métadonnées Z-Tag", lang)}</div>
          </div>
          <div className="ztag-header-right">
            <button type="button" className="ztag-btn ztag-btn-sm" onClick={onClose} disabled={running} aria-label={tu("Fermer Z-Splitter", lang)}>
              <X size={14} />
            </button>
          </div>
        </header>

        {/* Zone 1 : Import CUE, Audio et Dossier sortie */}
        <div className="ztag-toolbar">
          <button type="button" className="ztag-btn ztag-btn-primary" disabled={!desktopAvailable || running} onClick={handlePickCue}>
            <FileText size={14} />
            {tu("Importer un .cue", lang)}
          </button>
          <button type="button" className="ztag-btn" disabled={!desktopAvailable || running} onClick={handlePickAudio}>
            <FileAudio size={14} />
            {tu("Fichier audio", lang)}
          </button>
          <button type="button" className="ztag-btn" disabled={!desktopAvailable || running} onClick={handlePickOutputDir}>
            <FolderOpen size={14} />
            {tu("Dossier de sortie", lang)}
          </button>
          <span className="ztag-sep" />
          {audioProbe && (
            <span className={`ztag-pill ${audioProbe.supported ? 'ztag-pill-green' : 'ztag-pill-err'}`}>
              {audioProbe.formatLabel} · {formatDuration(audioProbe.durationSecs)}
              {audioProbe.sampleRate ? ` · ${audioProbe.sampleRate} Hz` : ''}
            </span>
          )}
          {cuePath && <span className="ztag-pill">{tracks.length} piste(s)</span>}
        </div>

        <div className="ztag-pane" style={{ gap: 10 }}>
          {!desktopAvailable && (
            <div className="ztag-note-banner is-warn">
              <AlertTriangle size={13} style={{ display: 'inline', marginRight: 6 }} />
              {tu("Mode navigateur détecté : le découpage CUE sur disque nécessite l’application desktop Audio ToolZ (Tauri).", lang)}
            </div>
          )}
          {audioProbe && (
            <div className={`ztag-note-banner${audioProbe.supported ? '' : ' is-warn'}`}>
              <strong>{audioProbe.fileName}</strong> : {audioProbe.splitModeNote}
              {outputDir && (
                <div style={{ fontSize: 10.5, opacity: 0.78, marginTop: 3 }}>
                  {tu("Destination :", lang)} <code>{outputDir}</code>
                </div>
              )}
            </div>
          )}
          {errorMessage && (
            <div className="ztag-note-banner is-warn">
              <AlertTriangle size={13} style={{ display: 'inline', marginRight: 6 }} />
              {errorMessage}
            </div>
          )}
          {cueSheet && (cueSheet.errors.length > 0 || cueSheet.warnings.length > 0) && (
            <div className="ztag-note-banner is-warn">
              {cueSheet.errors.map((e, i) => (
                <div key={`e-${i}`}>{tu("Erreur CUE :", lang)} {e}</div>
              ))}
              {cueSheet.warnings.map((w, i) => (
                <div key={`w-${i}`}>{tu("Avertissement :", lang)} {w}</div>
              ))}
            </div>
          )}

          {/* Zones 4 & 5 : Options Format / Pregap / Nommage / Métadonnées */}
          <div className="ztag-grid-2">
            <div className="ztag-section-card">
              <div className="ztag-section-title">
                <span>{tu("Format de sortie & Pregaps", lang)}</span>
              </div>
              <div className="ztag-grid-2">
                <div className="ztag-field">
                  <label>{tu("Format de sortie", lang)}</label>
                  <select
                    className="ztag-select"
                    value={outputFormat}
                    disabled={running}
                    onChange={(e) => setOutputFormat(e.target.value as ZSplitterOutputFormat)}
                  >
                    <option value="auto">{tu("Auto / Natif (sans réencodage si WAV/AIFF/MP3)", lang)}</option>
                    <option value="wav16">{tu("WAV PCM 16 bits", lang)}</option>
                    <option value="wav24">{tu("WAV PCM 24 bits", lang)}</option>
                    <option value="flac">{tu("FLAC sans perte (Lossless)", lang)}</option>
                  </select>
                </div>
                <div className="ztag-field">
                  <label>{tu("Gestion des pregaps (INDEX 00)", lang)}</label>
                  <select
                    className="ztag-select"
                    value={pregapPolicy}
                    disabled={running}
                    onChange={(e) => setPregapPolicy(e.target.value as CuePregapPolicy)}
                  >
                    <option value="append-prev">{tu("Rattacher à la piste précédente (standard CD)", lang)}</option>
                    <option value="prepend-next">{tu("Inclure au début de la piste suivante", lang)}</option>
                    <option value="skip">{tu("Ignorer le silence (couper à INDEX 00)", lang)}</option>
                  </select>
                </div>
              </div>
              <div className="ztag-grid-2">
                <div className="ztag-field">
                  <label>Modèle de nommage (.{outputExt})</label>
                  <input
                    type="text"
                    className="ztag-input"
                    value={nameTemplate}
                    disabled={running}
                    onChange={(e) => setNameTemplate(e.target.value)}
                  />
                </div>
                <div className="ztag-field">
                  <label>{tu("Préréglages", lang)}</label>
                  <select
                    className="ztag-select"
                    value={NAME_TEMPLATES.includes(nameTemplate) ? nameTemplate : ''}
                    disabled={running}
                    onChange={(e) => e.target.value && setNameTemplate(e.target.value)}
                  >
                    <option value="">{tu("Choisir un modèle...", lang)}</option>
                    {NAME_TEMPLATES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {cueSheet?.hiddenTrack && (
                <label className="ztag-check-label" style={{ color: '#fbbf24' }}>
                  <input
                    type="checkbox"
                    checked={includeHiddenTrack}
                    disabled={running}
                    onChange={(e) => setIncludeHiddenTrack(e.target.checked)}
                  />
                  Piste cachée (HTOA) détectée ({cueSheet.hiddenTrack.startTimecode} → {cueSheet.hiddenTrack.endTimecode}) : extraire comme piste 00
                </label>
              )}
            </div>

            <div className="ztag-section-card">
              <div className="ztag-section-title">
                <span>{tu("Métadonnées (moteur Z-Tag)", lang)}</span>
                <label className="ztag-check-label">
                  <input
                    type="checkbox"
                    checked={writeTags}
                    disabled={running}
                    onChange={(e) => setWriteTags(e.target.checked)}
                  />
                  {tu("Écrire les tags", lang)}
                </label>
              </div>
              <div className="ztag-grid-2">
                <div className="ztag-field">
                  <label>{tu("Album", lang)}</label>
                  <input className="ztag-input" value={album} disabled={!writeTags || running} onChange={(e) => setAlbum(e.target.value)} />
                </div>
                <div className="ztag-field">
                  <label>{tu("Artiste de l’album", lang)}</label>
                  <input className="ztag-input" value={albumArtist} disabled={!writeTags || running} onChange={(e) => setAlbumArtist(e.target.value)} />
                </div>
              </div>
              <div className="ztag-grid-4">
                <div className="ztag-field">
                  <label>{tu("Genre", lang)}</label>
                  <input className="ztag-input" value={genre} disabled={!writeTags || running} onChange={(e) => setGenre(e.target.value)} />
                </div>
                <div className="ztag-field">
                  <label>{tu("Année", lang)}</label>
                  <input type="number" className="ztag-input" value={year} disabled={!writeTags || running} onChange={(e) => setYear(e.target.value)} />
                </div>
                <div className="ztag-field">
                  <label>{tu("Disque", lang)}</label>
                  <input type="number" className="ztag-input" value={discNumber} disabled={!writeTags || running} onChange={(e) => setDiscNumber(e.target.value)} />
                </div>
                <div className="ztag-field">
                  <label>{tu("Total disques", lang)}</label>
                  <input type="number" className="ztag-input" value={discTotal} disabled={!writeTags || running} onChange={(e) => setDiscTotal(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input ref={coverInputRef} type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" style={{ display: 'none' }} onChange={handleCoverUpload} />
                <button type="button" className="ztag-btn ztag-btn-sm" disabled={!writeTags || running} onClick={() => coverInputRef.current?.click()}>
                  <ImageIcon size={12} />
                  {coverAction ? tu("Changer pochette", lang) : tu("Ajouter pochette", lang)}
                </button>
                {coverInfo && <span className="ztag-pill ztag-pill-green">{coverInfo}</span>}
                {coverAction && (
                  <button
                    type="button"
                    className="ztag-btn ztag-btn-sm ztag-btn-danger"
                    disabled={running}
                    onClick={() => {
                      setCoverAction(null);
                      setCoverInfo(null);
                    }}
                  >
                    {tu("Retirer", lang)}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Zones 2 & 3 : Liste éditable des pistes et prévisualisation */}
          <div className="ztag-section-card">
            <div className="ztag-section-title">
              <span>Pistes et prévisualisation de la découpe ({previewPlan.items.length})</span>
              {previewPlan.collisionNames.length > 0 && (
                <span className="ztag-pill ztag-pill-err">
                  Collisions : {previewPlan.collisionNames.join(', ')}
                </span>
              )}
            </div>
            {previewPlan.items.length === 0 ? (
              <div style={{ fontSize: 11, opacity: 0.7 }}>
                Importez un fichier <code>.cue</code> (et son fichier audio si besoin) pour afficher la liste des pistes.
              </div>
            ) : (
              <table className="ztag-diff-table">
                <thead>
                  <tr>
                    <th style={{ width: 46 }}>{tu("N°", lang)}</th>
                    <th>{tu("Titre", lang)}</th>
                    <th>{tu("Artiste", lang)}</th>
                    <th style={{ width: 92 }}>{tu("Début", lang)}</th>
                    <th style={{ width: 64 }}>{tu("Durée", lang)}</th>
                    <th style={{ width: 78 }}>{tu("Fin", lang)}</th>
                    <th style={{ width: 62 }}>{tu("Pregap", lang)}</th>
                    <th>Fichier de sortie (.{outputExt})</th>
                  </tr>
                </thead>
                <tbody>
                  {previewPlan.items.map((item) => {
                    const editableIdx = item.track.isHiddenTrack
                      ? -1
                      : tracks.findIndex((t) => t.trackNumber === item.track.trackNumber && t.index01Sec === item.track.startSec || t.trackNumber === item.track.trackNumber);
                    return (
                      <tr key={`${item.track.isHiddenTrack ? 'htoa' : 't'}-${item.track.trackNumber}`}>
                        <td>
                          {editableIdx >= 0 ? (
                            <input
                              type="number"
                              className="ztag-input"
                              style={{ padding: '2px 5px', fontSize: 11 }}
                              value={tracks[editableIdx].trackNumber}
                              disabled={running}
                              onChange={(e) => {
                                const v = parseInt(e.target.value, 10);
                                if (Number.isFinite(v) && v >= 0) updateTrack(editableIdx, { trackNumber: v });
                              }}
                            />
                          ) : (
                            '00'
                          )}
                        </td>
                        <td>
                          {editableIdx >= 0 ? (
                            <input
                              type="text"
                              className="ztag-input"
                              style={{ padding: '2px 6px', fontSize: 11 }}
                              value={tracks[editableIdx].title}
                              disabled={running}
                              onChange={(e) => updateTrack(editableIdx, { title: e.target.value })}
                            />
                          ) : (
                            item.track.title
                          )}
                        </td>
                        <td>
                          {editableIdx >= 0 ? (
                            <input
                              type="text"
                              className="ztag-input"
                              style={{ padding: '2px 6px', fontSize: 11 }}
                              value={tracks[editableIdx].performer}
                              disabled={running}
                              onChange={(e) => updateTrack(editableIdx, { performer: e.target.value })}
                            />
                          ) : (
                            item.track.performer || '—'
                          )}
                        </td>
                        <td>
                          {editableIdx >= 0 ? (
                            <input
                              type="text"
                              className="ztag-input"
                              style={{ padding: '2px 5px', fontSize: 11 }}
                              value={tracks[editableIdx].index01Timecode}
                              disabled={running}
                              onChange={(e) => {
                                const tc = e.target.value;
                                const sec = parseCueTimecodeStrict(tc);
                                updateTrack(editableIdx, {
                                  index01Timecode: tc,
                                  ...(sec !== null ? { index01Sec: sec } : {}),
                                });
                              }}
                            />
                          ) : (
                            item.track.startTimecode
                          )}
                        </td>
                        <td>{formatDuration(item.track.durationSec)}</td>
                        <td>{item.track.endTimecode}</td>
                        <td>{item.track.pregapSec > 0 ? `${item.track.pregapSec.toFixed(1)}s` : '—'}</td>
                        <td>
                          <span className={item.error ? 'ztag-diff-before' : 'ztag-diff-after'}>
                            {item.outputFileName}
                          </span>
                          {item.error && (
                            <div style={{ fontSize: 10, color: '#f87171' }}>{item.error}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Zone 6 : Progression et Résultats */}
          {running && progress && (
            <div className="ztag-section-card">
              <div className="ztag-section-title">
                <span>
                  Découpage en cours : piste {progress.currentIndex}/{progress.totalTracks}
                  {progress.trackTitle ? ` — ${progress.trackTitle}` : ''}
                </span>
                <span className="ztag-pill ztag-pill-green">{Math.round(progress.percent)} %</span>
              </div>
              <div style={{ height: 7, borderRadius: 999, background: `rgba(${getThemePalette().secondaryRgb},0.22)`, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, Math.max(0, progress.percent))}%`,
                    height: '100%',
                    background: `linear-gradient(90deg, ${getThemePalette().secondary}, ${getThemePalette().primary})`,
                    transition: 'width 0.15s',
                  }}
                />
              </div>
            </div>
          )}

          {result && (
            <div className="ztag-section-card">
              <div className="ztag-section-title">
                <span>
                  Résultat : {result.succeededCount} réussie(s), {result.failedCount} échouée(s), {result.cancelledCount} annulée(s)
                </span>
              </div>
              {result.results.map((r) => (
                <div key={`${r.trackNumber}-${r.outputPath}`} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                  {r.status === 'ok' ? (
                    <CheckCircle2 size={13} color={getThemePalette().primary} />
                  ) : (
                    <AlertTriangle size={13} color={r.status === 'cancelled' ? '#fbbf24' : '#f87171'} />
                  )}
                  <span>{r.outputPath}</span>
                  <span className="ztag-pill">{r.methodUsed}</span>
                  {r.warning && <span style={{ color: '#fbbf24' }}>{r.warning}</span>}
                  {r.error && <span style={{ color: '#f87171' }}>{r.error}</span>}
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="ztag-footer">
          <div style={{ fontSize: 11, color: getThemePalette().primary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {statusMessage ?? tu("Le fichier audio source n’est jamais modifié ni supprimé.", lang)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {running && (
              <button type="button" className="ztag-btn ztag-btn-danger" onClick={handleCancel}>
                <StopCircle size={14} />
                {tu("Annuler", lang)}
              </button>
            )}
            <button type="button" className="ztag-btn" onClick={onClose} disabled={running}>
              {tu("Fermer", lang)}
            </button>
            <button type="button" className="ztag-btn ztag-btn-primary" disabled={!canExecute} onClick={handleExecute}>
              <Scissors size={14} />
              {running ? tu("Découpage...", lang) : `Découper (${previewPlan.items.length})`}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
