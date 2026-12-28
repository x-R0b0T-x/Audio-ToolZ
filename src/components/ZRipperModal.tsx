import React, { useCallback, useEffect, useRef, useState } from 'react';
import { tx } from '../i18n/uiStrings';
import { Disc3, FolderOpen, RefreshCw, Search, Download, X, Upload, Sparkles, Image as ImageIcon, ShieldCheck } from 'lucide-react';
import {
  appendWavInfoChunk,
  fetchDiscogsReleaseTracks,
  fetchItunesReleaseTracks,
  fetchMusicBrainzReleaseTracks,
  formatCdTime,
  generateCdCueSheet,
  loadDiscogsToken,
  lookupMusicBrainzByDiscId,
  prependId3v2ToMp3,
  sanitizeFilename,
  saveDiscogsToken,
  searchDiscogs,
  searchHdCovers,
  searchItunes,
  searchMusicBrainz,
  type CdAlbumMetadata,
  type CdDriveInfo,
  type CdReleaseCandidate,
  type CdTocInfo,
  type CdTrackTag,
  type HdCoverCandidate,
} from '../audio/cdMetadata';
import { encodeAudioDocument } from '../audio/encoders';
import { EffectName } from './EffectName';
import { EffectHelp } from './EffectHelp';
import { useI18n } from '../i18n';
import './zRipper.css';

interface ZRipperModalProps {
  open: boolean;
  onClose: () => void;
  onOpenRippedAudio?: (name: string, channels: Float32Array[], sampleRate: number, cueText?: string) => void;
}

type TauriBridge = {
  invoke: <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
};

function getTauriBridge(): TauriBridge | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: TauriBridge }).__TAURI_INTERNALS__;
}

function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(getTauriBridge());
}

async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const bridge = getTauriBridge();
  if (!bridge) throw new Error('Tauri desktop runtime required');
  return bridge.invoke<T>(command, args);
}

/**
 * Decodes a 16-bit stereo 44.1 kHz PCM WAV buffer (produced by cd_rip_sector_range) into Float32Array[2].
 */
function decodeCdWavPcm16(bytes: Uint8Array): [Float32Array, Float32Array] {
  const dataOffset = 44;
  const frames = Math.max(0, Math.floor((bytes.byteLength - dataOffset) / 4));
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const dv = new DataView(bytes.buffer, bytes.byteOffset + dataOffset, frames * 4);
  for (let i = 0; i < frames; i++) {
    left[i] = dv.getInt16(i * 4, true) / 32768;
    right[i] = dv.getInt16(i * 4 + 2, true) / 32768;
  }
  return [left, right];
}

export const ZRipperModal: React.FC<ZRipperModalProps> = ({ open, onClose, onOpenRippedAudio }) => {
  const { lang } = useI18n();
  const en = lang === 'en';
  const desktop = isTauriDesktop();

  const [drives, setDrives] = useState<CdDriveInfo[]>([]);
  const [selectedDrive, setSelectedDrive] = useState<string>('');
  const [toc, setToc] = useState<CdTocInfo | null>(null);
  const [tracks, setTracks] = useState<CdTrackTag[]>([]);
  const [album, setAlbum] = useState<CdAlbumMetadata>({
    artist: '',
    album: '',
    year: '',
    genre: '',
    coverUrl: '',
    discId: '',
  });
  const [discogsToken, setDiscogsToken] = useState<string>(() => loadDiscogsToken());
  const [showTokenInput, setShowTokenInput] = useState(false);

  const [candidates, setCandidates] = useState<CdReleaseCandidate[]>([]);
  const [busyMsg, setBusyMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  const [format, setFormat] = useState<'wav' | 'flac' | 'mp3' | 'ogg'>('wav');
  const [wavBitDepth, setWavBitDepth] = useState<16 | 24 | 32>(16);
  const [flacCompression, setFlacCompression] = useState<0 | 2 | 5>(5);
  const [mp3Bitrate, setMp3Bitrate] = useState<128 | 192 | 256 | 320>(320);
  const [oggQuality, setOggQuality] = useState<number>(0.85);
  const [ripMode, setRipMode] = useState<'separate-tracks' | 'single-image'>('separate-tracks');
  const [createCue, setCreateCue] = useState<boolean>(true);
  const [openAfterRip, setOpenAfterRip] = useState<boolean>(false);
  const [outputDir, setOutputDir] = useState<string>('');
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const [ripping, setRipping] = useState<boolean>(false);
  const [ripPercent, setRipPercent] = useState<number>(0);
  const [ripStatus, setRipStatus] = useState<string>('');
  const cancelRef = useRef<boolean>(false);
  const modalRef = useRef<HTMLDivElement | null>(null);

  const [coverModalOpen, setCoverModalOpen] = useState<boolean>(false);
  const [coverQueryArtist, setCoverQueryArtist] = useState<string>('');
  const [coverQueryAlbum, setCoverQueryAlbum] = useState<string>('');
  const [coverLoading, setCoverLoading] = useState<boolean>(false);
  const [coverHits, setCoverHits] = useState<HdCoverCandidate[]>([]);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  const applyReleaseToTags = useCallback((rel: CdReleaseCandidate) => {
    setAlbum((prev) => ({
      ...prev,
      artist: rel.artist || prev.artist,
      album: rel.album || prev.album,
      year: rel.year || prev.year,
      genre: rel.genre || prev.genre,
      coverUrl: rel.coverUrl || prev.coverUrl,
    }));
    if (rel.tracks && rel.tracks.length > 0) {
      setTracks((prev) => {
        if (prev.length === 0) {
          return rel.tracks!.map((t, idx) => ({
            number: t.number || idx + 1,
            title: t.title,
            artist: t.artist || rel.artist,
            selected: true,
            startLba: idx * 75 * 210,
            endLba: (idx + 1) * 75 * 210,
            durationSeconds: 210,
            isAudio: true,
          }));
        }
        return prev.map((tr, idx) => {
          const match = rel.tracks![idx];
          if (!match) return tr;
          return {
            ...tr,
            title: match.title || tr.title,
            artist: match.artist || rel.artist || tr.artist,
          };
        });
      });
    }
    const sourceLabel =
      rel.source === 'discogs' ? 'Discogs' : rel.source === 'itunes' ? 'Apple Music' : 'MusicBrainz';
    setCandidates([]);
    setSuccessMsg(
      tx('Tags chargés depuis {source} : {artist} - {album}', 'Tags loaded from {source}: {artist} - {album}', lang, {
        source: sourceLabel,
        artist: rel.artist,
        album: rel.album,
      })
    );
  }, [lang]);

  const readDriveToc = useCallback(
    async (driveLetter: string) => {
      if (!desktop || !driveLetter) return;
      setErrorMsg('');
      setSuccessMsg('');
      setBusyMsg(tx('Lecture de la table des matières du CD ({drive})...', 'Reading Audio CD TOC on {drive}...', lang, { drive: driveLetter }));
      try {
        const info = await tauriInvoke<CdTocInfo>('cd_read_toc', { drive: driveLetter });
        setToc(info);
        setAlbum((prev) => ({
          ...prev,
          discId: info.disc_id,
          album: prev.album || (tx("CD Audio", "Audio CD", lang)),
        }));
        const nextTracks: CdTrackTag[] = info.tracks.map((tr) => ({
          number: tr.number,
          title: `${tx("Piste", "Track", lang)} ${String(tr.number).padStart(2, '0')}`,
          artist: '',
          selected: tr.is_audio,
          startLba: tr.start_lba,
          endLba: tr.end_lba,
          durationSeconds: tr.duration_seconds,
          isAudio: tr.is_audio,
        }));
        setTracks(nextTracks);

        // Automatic MusicBrainz DiscID lookup!
        if (info.disc_id) {
          setBusyMsg(tx("Identification automatique du CD sur MusicBrainz (DiscID)...", "Looking up CD on MusicBrainz (DiscID)...", lang));
          try {
            const hits = await lookupMusicBrainzByDiscId(info.disc_id);
            if (hits.length === 1) {
              applyReleaseToTags(hits[0]);
            } else if (hits.length > 1) {
              setCandidates(hits);
            }
          } catch {
            // Silent fallback if offline
          }
        }
      } catch (err) {
        setToc(null);
        setTracks([]);
        setErrorMsg(String(err));
      } finally {
        setBusyMsg('');
      }
    },
    [applyReleaseToTags, desktop, en]
  );

  const scanDrives = useCallback(async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (!desktop) {
      setDrives([]);
      return;
    }
    setBusyMsg(tx("Recherche des lecteurs CD/DVD...", "Scanning CD/DVD drives...", lang));
    try {
      const list = await tauriInvoke<CdDriveInfo[]>('cd_list_drives');
      setDrives(list);
      const preferred = list.find((d) => d.has_disc) ?? list[0];
      if (preferred) {
        setSelectedDrive(preferred.letter);
        if (preferred.has_disc) {
          await readDriveToc(preferred.letter);
        }
      } else {
        setSelectedDrive('');
        setToc(null);
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyMsg('');
    }
  }, [desktop, en, readDriveToc]);

  useEffect(() => {
    if (!open) return;
    void scanDrives();
  }, [open, scanDrives]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (coverModalOpen) setCoverModalOpen(false);
      else if (!ripping) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, ripping, coverModalOpen]);

  const handleMusicBrainzAuto = async () => {
    if (!album.discId) {
      setErrorMsg(tx("Aucun DiscID détecté. Insérez un CD Audio ou lancez une recherche par titre.", "No CD DiscID available. Insert an Audio CD or use text search.", lang));
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setBusyMsg('MusicBrainz DiscID...');
    try {
      const hits = await lookupMusicBrainzByDiscId(album.discId);
      if (hits.length === 0) {
        setErrorMsg(tx("Aucune édition exacte trouvée par DiscID sur MusicBrainz. Essayez la recherche par nom !", "No exact DiscID match found on MusicBrainz. Try text search!", lang));
      } else if (hits.length === 1) {
        applyReleaseToTags(hits[0]);
      } else {
        setCandidates(hits);
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyMsg('');
    }
  };

  const handleMusicBrainzSearch = async () => {
    if (!album.artist.trim() && !album.album.trim()) {
      setErrorMsg(tx("Saisissez d’abord un Artiste ou un titre d’Album.", "Enter an Artist or Album name first.", lang));
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setBusyMsg(tx("Recherche sur MusicBrainz...", "Searching MusicBrainz...", lang));
    try {
      const hits = await searchMusicBrainz(album.artist, album.album);
      if (hits.length === 0) {
        setErrorMsg(tx("Aucun album trouvé sur MusicBrainz.", "No releases found on MusicBrainz.", lang));
      } else {
        setCandidates(hits);
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyMsg('');
    }
  };

  const handleItunesSearch = async () => {
    const q = `${album.artist} ${album.album}`.trim();
    if (!q) {
      setErrorMsg(tx("Saisissez d’abord un Artiste ou un titre d’Album.", "Enter an Artist or Album name first.", lang));
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setBusyMsg(tx("Recherche sur Apple Music / iTunes...", "Searching Apple Music / iTunes...", lang));
    try {
      const hits = await searchItunes(q);
      if (hits.length === 0) {
        setErrorMsg(tx("Aucun album trouvé sur Apple Music.", "No releases found on Apple Music.", lang));
      } else {
        setCandidates(hits);
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyMsg('');
    }
  };

  const runHdCoverSearch = useCallback(async (artistQ: string, albumQ: string) => {
    if (!artistQ.trim() && !albumQ.trim()) {
      setCoverHits([]);
      return;
    }
    setCoverLoading(true);
    setFailedCovers({});
    try {
      const hits = await searchHdCovers(artistQ, albumQ);
      setCoverHits(hits);
    } catch {
      setCoverHits([]);
    } finally {
      setCoverLoading(false);
    }
  }, []);

  const handleOpenCoverModal = () => {
    setCoverQueryArtist(album.artist);
    setCoverQueryAlbum(album.album);
    setCoverModalOpen(true);
    void runHdCoverSearch(album.artist, album.album);
  };

  const handleDiscogsSearch = async () => {
    const q = `${album.artist} ${album.album}`.trim();
    if (!q) {
      setErrorMsg(tx("Saisissez d’abord un Artiste ou un titre d’Album.", "Enter an Artist or Album name first.", lang));
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setBusyMsg(tx("Recherche sur Discogs...", "Searching Discogs...", lang));
    try {
      const hits = await searchDiscogs(q, discogsToken);
      if (hits.length === 0) {
        setErrorMsg(tx("Aucun album trouvé sur Discogs.", "No releases found on Discogs.", lang));
      } else {
        setCandidates(hits);
      }
    } catch (err) {
      setErrorMsg(String(err));
      if (String(err).toLowerCase().includes('jeton') || String(err).toLowerCase().includes('token')) {
        setShowTokenInput(true);
      }
    } finally {
      setBusyMsg('');
    }
  };

  const handleSelectCandidate = async (cand: CdReleaseCandidate) => {
    if (cand.tracks && cand.tracks.length > 0) {
      applyReleaseToTags(cand);
      return;
    }
    setBusyMsg(tx("Chargement de la liste des pistes...", "Loading tracklist...", lang));
    setErrorMsg('');
    try {
      const full =
        cand.source === 'discogs'
          ? await fetchDiscogsReleaseTracks(cand.id, discogsToken)
          : cand.source === 'itunes'
          ? await fetchItunesReleaseTracks(cand.id)
          : await fetchMusicBrainzReleaseTracks(cand.id);
      applyReleaseToTags(full);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusyMsg('');
    }
  };

  const handleEject = async () => {
    if (!desktop || !selectedDrive) return;
    try {
      await tauriInvoke('cd_eject_drive', { drive: selectedDrive });
      setToc(null);
      setTracks([]);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handlePickOutputDir = async () => {
    if (!desktop) return;
    try {
      const dir = await tauriInvoke<string | null>('cd_pick_output_dir');
      if (dir) setOutputDir(dir);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleExportCueOnly = () => {
    const selectedAudio = tracks.filter((t) => t.selected && t.isAudio);
    if (selectedAudio.length === 0) {
      setErrorMsg(tx("Aucune piste audio sélectionnée.", "No audio tracks selected.", lang));
      return;
    }
    const baseName = sanitizeFilename(album.album || album.artist || 'AudioCD');
    const cueText = generateCdCueSheet({
      album,
      tracks,
      mode: ripMode,
      imageFilename: `${baseName}.${format}`,
      format,
    });
    const blob = new Blob([cueText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName}.cue`;
    a.click();
    URL.revokeObjectURL(url);
    setSuccessMsg(tx('Fichier CUE « {name}.cue » exporté.', 'CUE sheet "{name}.cue" exported.', lang, { name: baseName }));
  };

  const handleStartRip = async () => {
    if (!desktop || !selectedDrive || !toc) {
      setErrorMsg(tx("L’extraction physique d’un CD nécessite l’application bureau Windows (.exe).", "Physical CD ripping requires the Windows desktop app (.exe).", lang));
      return;
    }
    const selectedTracks = tracks.filter((t) => t.selected && t.isAudio);
    if (selectedTracks.length === 0) {
      setErrorMsg(tx("Sélectionnez au moins une piste audio à extraire.", "Select at least one audio track to rip.", lang));
      return;
    }

    let destDir = outputDir.trim();
    if (!destDir) {
      const picked = await tauriInvoke<string | null>('cd_pick_output_dir');
      if (!picked) return;
      destDir = picked;
      setOutputDir(destDir);
    }

    cancelRef.current = false;
    setRipping(true);
    setRipPercent(0);
    setErrorMsg('');
    setSuccessMsg('');

    let unlisten: (() => void) | null = null;
    try {
      const baseAlbumName = sanitizeFilename(
        album.artist && album.album ? `${album.artist} - ${album.album}` : album.album || 'AudioCD'
      );

      if (ripMode === 'single-image') {
        const startLba = selectedTracks[0].startLba;
        const endLba = selectedTracks[selectedTracks.length - 1].endLba;
        const wavPath = `${destDir}\\${baseAlbumName}.wav`;
        setRipStatus(tx('Extraction de l’image CD complète ({n} pistes)...', 'Ripping full CD image ({n} tracks)...', lang, { n: selectedTracks.length }));

        const onProg = (e: Event) => {
          const pct = (e as CustomEvent<{ percent?: number }>).detail?.percent ?? 0;
          setRipPercent(Math.min(95, pct * 0.9));
        };
        window.addEventListener('audio-toolz:cd-rip-progress', onProg);
        unlisten = () => window.removeEventListener('audio-toolz:cd-rip-progress', onProg);

        await tauriInvoke<number>('cd_rip_sector_range', {
          drive: selectedDrive,
          startLba,
          endLba,
          outputWavPath: wavPath,
        });

        let finalFileName = `${baseAlbumName}.wav`;
        let openedChannels: [Float32Array, Float32Array] | null = null;

        if (format !== 'wav' || openAfterRip) {
          setRipStatus(tx('Encodage en {fmt}...', 'Encoding {fmt}...', lang, { fmt: format.toUpperCase() }));
          const rawBytes = new Uint8Array(await tauriInvoke<number[]>('cd_read_file_bytes', { path: wavPath }));
          const channels = decodeCdWavPcm16(rawBytes);
          openedChannels = channels;

          if (format !== 'wav' || wavBitDepth !== 16) {
            const encoded = await encodeAudioDocument(channels, 44100, {
              format,
              wavBitDepth,
              flacCompression,
              mp3Bitrate,
              oggQuality,
              exportSelectionOnly: false,
              fileName: baseAlbumName,
            });
            let outBytes = encoded.bytes;
            if (format === 'mp3') {
              outBytes = prependId3v2ToMp3(outBytes, {
                title: album.album || baseAlbumName,
                artist: album.artist,
                album: album.album,
                track: `1/${selectedTracks.length}`,
                year: album.year,
                genre: album.genre,
              });
            }
            finalFileName = `${baseAlbumName}.${encoded.extension}`;
            await tauriInvoke('cd_write_file', {
              path: `${destDir}\\${finalFileName}`,
              data: Array.from(outBytes),
            });
          } else {
            const taggedWav = appendWavInfoChunk(rawBytes, {
              title: album.album || baseAlbumName,
              artist: album.artist,
              album: album.album,
              track: `1/${selectedTracks.length}`,
              year: album.year,
              genre: album.genre,
            });
            await tauriInvoke('cd_write_file', { path: wavPath, data: Array.from(taggedWav) });
          }
        }

        let cueText = '';
        if (createCue) {
          cueText = generateCdCueSheet({
            album,
            tracks,
            mode: 'single-image',
            imageFilename: finalFileName,
            format,
          });
          await tauriInvoke('cd_write_file', {
            path: `${destDir}\\${baseAlbumName}.cue`,
            data: Array.from(new TextEncoder().encode(cueText)),
          });
        }

        setRipPercent(100);
        setSuccessMsg(
          en
            ? `CD image ripped to ${destDir}\\${finalFileName}${createCue ? ' (+ .cue)' : ''}!`
            : `Image CD extraite dans ${destDir}\\${finalFileName}${createCue ? ' (+ .cue)' : ''} !`
        );

        if (openAfterRip && openedChannels && onOpenRippedAudio) {
          onOpenRippedAudio(finalFileName, openedChannels, 44100, cueText || undefined);
          onClose();
        }
      } else {
        const trackFilenames = new Map<number, string>();
        let currentTrackIdx = 0;

        const onProg = (e: Event) => {
          const pct = (e as CustomEvent<{ percent?: number }>).detail?.percent ?? 0;
          const baseP = (currentTrackIdx / selectedTracks.length) * 100;
          const slice = pct / selectedTracks.length;
          setRipPercent(Math.min(99, baseP + slice));
        };
        window.addEventListener('audio-toolz:cd-rip-progress', onProg);
        unlisten = () => window.removeEventListener('audio-toolz:cd-rip-progress', onProg);

        let lastOpened: { name: string; channels: [Float32Array, Float32Array] } | null = null;

        for (let i = 0; i < selectedTracks.length; i++) {
          if (cancelRef.current) break;
          currentTrackIdx = i;
          const tr = selectedTracks[i];
          const numStr = String(tr.number).padStart(2, '0');
          const cleanTitle = sanitizeFilename(tr.title || `Track ${numStr}`);
          const trackBase = `${numStr} - ${cleanTitle}`;
          const wavPath = `${destDir}\\${trackBase}.wav`;

          setRipStatus(
            en
              ? `Ripping track ${i + 1}/${selectedTracks.length}: ${tr.title}`
              : `Extraction piste ${i + 1}/${selectedTracks.length} : ${tr.title}`
          );

          await tauriInvoke<number>('cd_rip_sector_range', {
            drive: selectedDrive,
            startLba: tr.startLba,
            endLba: tr.endLba,
            outputWavPath: wavPath,
          });

          const rawBytes = new Uint8Array(await tauriInvoke<number[]>('cd_read_file_bytes', { path: wavPath }));
          const tagMeta = {
            title: tr.title || `Track ${numStr}`,
            artist: tr.artist || album.artist,
            album: album.album,
            track: `${tr.number}/${tracks.filter((x) => x.isAudio).length}`,
            year: album.year,
            genre: album.genre,
          };

          if (format === 'wav' && wavBitDepth === 16) {
            const taggedWav = appendWavInfoChunk(rawBytes, tagMeta);
            await tauriInvoke('cd_write_file', { path: wavPath, data: Array.from(taggedWav) });
            trackFilenames.set(tr.number, `${trackBase}.wav`);
            if (openAfterRip && i === 0) {
              lastOpened = { name: `${trackBase}.wav`, channels: decodeCdWavPcm16(rawBytes) };
            }
          } else {
            const channels = decodeCdWavPcm16(rawBytes);
            const encoded = await encodeAudioDocument(channels, 44100, {
              format,
              wavBitDepth,
              flacCompression,
              mp3Bitrate,
              oggQuality,
              exportSelectionOnly: false,
              fileName: trackBase,
            });
            let outBytes = encoded.bytes;
            if (format === 'mp3') {
              outBytes = prependId3v2ToMp3(outBytes, tagMeta);
            }
            const outFile = `${trackBase}.${encoded.extension}`;
            await tauriInvoke('cd_write_file', {
              path: `${destDir}\\${outFile}`,
              data: Array.from(outBytes),
            });
            trackFilenames.set(tr.number, outFile);
            if (openAfterRip && i === 0) {
              lastOpened = { name: outFile, channels };
            }
          }
        }

        if (!cancelRef.current && createCue) {
          const cueText = generateCdCueSheet({
            album,
            tracks,
            mode: 'separate-tracks',
            trackFilenames,
            format,
          });
          await tauriInvoke('cd_write_file', {
            path: `${destDir}\\${baseAlbumName}.cue`,
            data: Array.from(new TextEncoder().encode(cueText)),
          });
        }

        setRipPercent(100);
        if (!cancelRef.current) {
          setSuccessMsg(
            en
              ? `${selectedTracks.length} track(s) ripped to ${destDir}${createCue ? ' (+ .cue)' : ''}!`
              : `${selectedTracks.length} piste(s) extraite(s) dans ${destDir}${createCue ? ' (+ .cue)' : ''} !`
          );
          if (openAfterRip && lastOpened && onOpenRippedAudio) {
            onOpenRippedAudio(lastOpened.name, lastOpened.channels, 44100);
            onClose();
          }
        } else {
          setRipStatus(tx("Extraction annulée.", "Ripping cancelled.", lang));
        }
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      if (unlisten) unlisten();
      setRipping(false);
    }
  };

  if (!open) return null;

  const audioTrackCount = tracks.filter((t) => t.isAudio).length;
  const selectedCount = tracks.filter((t) => t.selected && t.isAudio).length;

  return (
    <div className="zr-backdrop" role="dialog" aria-modal="true" aria-labelledby="zripper-title">
      <div ref={modalRef} className="zr-modal">
        <header className="zr-header">
          <div className="zr-header-left" />
          <h2 id="zripper-title" className="zr-brand">
            <EffectName name="Z-Ripper" />
          </h2>
          <div className="zr-header-right">
            <EffectHelp panelRef={modalRef} />
            <button
              type="button"
              className="zr-close-btn"
              disabled={ripping}
              onClick={onClose}
              aria-label={tx("Fermer Z-Ripper", "Close Z-Ripper", lang)}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        <div className="zr-body">
          {errorMsg && <div className="zr-banner is-error">{errorMsg}</div>}
          {successMsg && <div className="zr-banner is-success">{successMsg}</div>}
          {busyMsg && <div className="zr-banner is-info">{busyMsg}</div>}

          <div className="zr-toolbar">
            <select
              className="zr-select"
              value={selectedDrive}
              disabled={!desktop || ripping || drives.length === 0}
              onChange={(e) => {
                setSelectedDrive(e.target.value);
                void readDriveToc(e.target.value);
              }}
              aria-label={tx("Lecteur CD", "CD Drive", lang)}
            >
              {drives.length === 0 ? (
                <option value="">{tx("Aucun lecteur CD détecté", "No CD drive detected", lang)}</option>
              ) : (
                drives.map((d) => (
                  <option key={d.letter} value={d.letter}>
                    {d.label} {d.has_disc ? (tx("• CD prêt", "• CD ready", lang)) : (tx("• Vide", "• Empty", lang))}
                  </option>
                ))
              )}
            </select>

            <button type="button" className="zr-btn" disabled={!desktop || ripping} onClick={() => void scanDrives()}>
              <RefreshCw className="w-3.5 h-3.5" />
              {tx("Actualiser", "Refresh", lang)}
            </button>

            <button
              type="button"
              className="zr-btn"
              disabled={!desktop || !selectedDrive || ripping}
              onClick={() => void handleEject()}
            >
              <Upload className="w-3.5 h-3.5" />
              {tx("Éjecter", "Eject CD", lang)}
            </button>

            <div className="flex items-center gap-1.5 text-[11px] leading-tight opacity-85 flex-1 min-w-[220px] pl-1">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--t-accent, #39ff14)' }} />
              <span>
                {tx("Internet sert uniquement aux tags et jaquettes. Aucune donnée collectée ni envoyée.", "Internet is used solely for tags & covers. No data is ever collected or sent.", lang)}
              </span>
            </div>

            {album.discId && (
              <span className="zr-discid" title="MusicBrainz DiscID">
                DiscID: {album.discId}
              </span>
            )}
          </div>

          <div className="zr-meta-grid">
            <div className="flex flex-col gap-1.5">
              <div
                className="zr-cover cursor-pointer"
                title={tx("Cliquer pour charger une pochette locale", "Click to load a local cover image", lang)}
                onClick={() => coverInputRef.current?.click()}
              >
                {album.coverUrl ? (
                  <img
                    src={album.coverUrl}
                    alt={album.album || 'Cover'}
                    onError={() => setAlbum((prev) => ({ ...prev, coverUrl: '' }))}
                  />
                ) : (
                  <Disc3 className="w-11 h-11 opacity-60" />
                )}
              </div>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const url = URL.createObjectURL(file);
                    setAlbum((p) => ({ ...p, coverUrl: url }));
                  }
                }}
              />
              <button
                type="button"
                className="zr-btn justify-center"
                style={{ height: 24, fontSize: 10.5, padding: '0 6px' }}
                onClick={handleOpenCoverModal}
                title={tx("Chercher des jaquettes HD directement dans Z-Ripper (sans pisteurs)", "Search HD album covers directly inside Z-Ripper (no trackers)", lang)}
              >
                <Search className="w-3 h-3" style={{ color: 'var(--t-accent, #39ff14)' }} />
                {tx("Jaquettes HD", "HD Covers", lang)}
              </button>
              <button
                type="button"
                className="zr-btn justify-center"
                style={{ height: 24, fontSize: 10.5, padding: '0 6px' }}
                onClick={() => coverInputRef.current?.click()}
                title={tx("Importer une jaquette depuis votre PC", "Import a cover image from your computer", lang)}
              >
                <ImageIcon className="w-3 h-3" />
                {tx("Importer du PC", "Import PC", lang)}
              </button>
            </div>

            <div className="zr-fields">
              <div className="zr-field is-span-2">
                <label>{tx("Artiste", "Artist", lang)}</label>
                <input
                  className="zr-input"
                  value={album.artist}
                  placeholder={tx("ex. Daft Punk", "e.g. Daft Punk", lang)}
                  onChange={(e) => setAlbum((p) => ({ ...p, artist: e.target.value }))}
                />
              </div>
              <div className="zr-field is-span-2">
                <label>{tx("Album", "Album", lang)}</label>
                <input
                  className="zr-input"
                  value={album.album}
                  placeholder={tx("ex. Discovery", "e.g. Discovery", lang)}
                  onChange={(e) => setAlbum((p) => ({ ...p, album: e.target.value }))}
                />
              </div>
              <div className="zr-field">
                <label>{tx("Année", "Year", lang)}</label>
                <input
                  className="zr-input"
                  value={album.year}
                  placeholder="2001"
                  onChange={(e) => setAlbum((p) => ({ ...p, year: e.target.value }))}
                />
              </div>
              <div className="zr-field is-span-2">
                <label>{tx("Genre", "Genre", lang)}</label>
                <input
                  className="zr-input"
                  value={album.genre}
                  placeholder="Electronic"
                  onChange={(e) => setAlbum((p) => ({ ...p, genre: e.target.value }))}
                />
              </div>
              <div className="zr-field">
                <label>Discogs Token</label>
                <button
                  type="button"
                  className="zr-btn"
                  onClick={() => setShowTokenInput((v) => !v)}
                  title={tx("Jeton personnel Discogs optionnel", "Optional personal Discogs token for higher rate limits", lang)}
                >
                  {discogsToken ? (tx("Configuré ✓", "Configured ✓", lang)) : (tx("Optionnel...", "Optional...", lang))}
                </button>
              </div>

              {showTokenInput && (
                <div className="zr-field" style={{ gridColumn: '1 / -1' }}>
                  <label>
                    {tx("Jeton personnel Discogs (gratuit sur discogs.com/settings/developers)", "Personal Discogs token (free at discogs.com/settings/developers)", lang)}
                  </label>
                  <input
                    className="zr-input"
                    type="password"
                    value={discogsToken}
                    placeholder="Discogs personal access token..."
                    onChange={(e) => {
                      setDiscogsToken(e.target.value);
                      saveDiscogsToken(e.target.value);
                    }}
                  />
                </div>
              )}

              <div className="zr-lookup-row">
                <button
                  type="button"
                  className="zr-btn"
                  disabled={!album.discId || Boolean(busyMsg)}
                  onClick={() => void handleMusicBrainzAuto()}
                >
                  <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--t-accent, #39ff14)' }} />
                  {tx("Auto DiscID (MusicBrainz)", "Auto DiscID (MusicBrainz)", lang)}
                </button>
                <button
                  type="button"
                  className="zr-btn"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleItunesSearch()}
                  title={tx("Recherche gratuite avec jaquettes HD & pistes (sans jeton)", "Free search with HD covers & tracklists (no token needed)", lang)}
                >
                  <Search className="w-3.5 h-3.5" style={{ color: 'var(--t-accent, #39ff14)' }} />
                  Apple Music
                </button>
                <button
                  type="button"
                  className="zr-btn"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleMusicBrainzSearch()}
                  title={tx("Base ouverte gratuite (sans jeton)", "Free open database (no token needed)", lang)}
                >
                  <Search className="w-3.5 h-3.5" />
                  MusicBrainz
                </button>
                <button
                  type="button"
                  className="zr-btn"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleDiscogsSearch()}
                >
                  <Search className="w-3.5 h-3.5" />
                  Discogs
                </button>
              </div>
            </div>
          </div>

          {candidates.length > 0 && (
            <div className="zr-candidates">
              <div className="text-[11px] font-bold" style={{ color: 'var(--t-accent, #39ff14)' }}>
                {tx("Choisissez l’édition correspondante :", "Select the matching release:", lang)}
              </div>
              {candidates.map((cand) => (
                <button
                  key={`${cand.source}-${cand.id}`}
                  type="button"
                  className="zr-candidate-btn"
                  onClick={() => void handleSelectCandidate(cand)}
                >
                  <span>
                    <strong>{cand.artist}</strong> · {cand.album}
                    {cand.year ? ` (${cand.year})` : ''}
                    {cand.country ? ` [${cand.country}]` : ''}
                  </span>
                  <span className="text-[10.5px] opacity-75">
                    {cand.source === 'discogs' ? 'Discogs' : cand.source === 'itunes' ? 'Apple Music' : 'MusicBrainz'}
                    {cand.trackCount ? ` · ${cand.trackCount} ${tx("p.", "tr.", lang)}` : ''}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="zr-tracks-wrap">
            <div className="zr-tracks-head">
              <span>
                {en
                  ? `Audio Tracks (${selectedCount}/${audioTrackCount} selected)`
                  : `Pistes Audio (${selectedCount}/${audioTrackCount} sélectionnées)`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="zr-btn"
                  style={{ height: 24, fontSize: 11 }}
                  disabled={tracks.length === 0 || ripping}
                  onClick={() => setTracks((prev) => prev.map((t) => ({ ...t, selected: t.isAudio })))}
                >
                  {tx("Tout", "All", lang)}
                </button>
                <button
                  type="button"
                  className="zr-btn"
                  style={{ height: 24, fontSize: 11 }}
                  disabled={tracks.length === 0 || ripping}
                  onClick={() => setTracks((prev) => prev.map((t) => ({ ...t, selected: false })))}
                >
                  {tx("Aucune", "None", lang)}
                </button>
              </div>
            </div>

            {tracks.length === 0 ? (
              <div className="zr-tracks-empty">
                {tx("Insérez un CD Audio puis cliquez sur Actualiser, ou lancez une recherche Apple Music / MusicBrainz / Discogs ci-dessus.", "Insert an Audio CD and click Refresh, or search Apple Music / MusicBrainz / Discogs above.", lang)}
              </div>
            ) : (
              <div className="zr-tracks-scroll">
                <table className="zr-tracks-table">
                <thead>
                  <tr>
                    <th style={{ width: 32 }} />
                    <th style={{ width: 42 }}>#</th>
                    <th>{tx("Titre", "Title", lang)}</th>
                    <th style={{ width: '30%' }}>{tx("Artiste", "Track Artist", lang)}</th>
                    <th style={{ width: 70 }}>{tx("Durée", "Duration", lang)}</th>
                  </tr>
                </thead>
                <tbody>
                  {tracks.map((tr, idx) => (
                    <tr key={tr.number} style={{ opacity: tr.isAudio ? 1 : 0.4 }}>
                      <td>
                        <input
                          type="checkbox"
                          checked={tr.selected}
                          disabled={!tr.isAudio || ripping}
                          className="cursor-pointer"
                        style={{ accentColor: 'var(--t-accent, #39ff14)' }}
                          onChange={(e) =>
                            setTracks((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, selected: e.target.checked } : item))
                            )
                          }
                        />
                      </td>
                      <td className="font-mono-tabular">{String(tr.number).padStart(2, '0')}</td>
                      <td>
                        <input
                          className="zr-track-input"
                          value={tr.title}
                          disabled={ripping}
                          onChange={(e) =>
                            setTracks((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="zr-track-input"
                          value={tr.artist}
                          placeholder={album.artist}
                          disabled={ripping}
                          onChange={(e) =>
                            setTracks((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, artist: e.target.value } : item))
                            )
                          }
                        />
                      </td>
                      <td className="font-mono-tabular">{formatCdTime(tr.durationSeconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>
        </div>

        <footer className="zr-footer">
          {ripping && (
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span>{ripStatus}</span>
                <span className="font-mono-tabular" style={{ color: 'var(--t-accent, #39ff14)' }}>{Math.round(ripPercent)}%</span>
              </div>
              <div className="zr-progress-bar">
                <div className="zr-progress-fill" style={{ width: `${ripPercent}%` }} />
              </div>
            </div>
          )}

          <div className="zr-export-options">
            <select
              className="zr-select"
              value={format}
              disabled={ripping}
              onChange={(e) => setFormat(e.target.value as 'wav' | 'flac' | 'mp3' | 'ogg')}
            >
              <option value="wav">WAV (PCM)</option>
              <option value="flac">FLAC (Sans perte)</option>
              <option value="mp3">MP3 (+ ID3v2)</option>
              <option value="ogg">OGG Vorbis</option>
            </select>

            {format === 'wav' && (
              <select
                className="zr-select"
                value={wavBitDepth}
                disabled={ripping}
                onChange={(e) => setWavBitDepth(Number(e.target.value) as 16 | 24 | 32)}
              >
                <option value={16}>16-bit CD (Bit-exact)</option>
                <option value={24}>24-bit Studio</option>
                <option value={32}>32-bit Float</option>
              </select>
            )}
            {format === 'flac' && (
              <select
                className="zr-select"
                value={flacCompression}
                disabled={ripping}
                onChange={(e) => setFlacCompression(Number(e.target.value) as 0 | 2 | 5)}
              >
                <option value={0}>{tx("Niveau 0 (Rapide)", "Level 0 (Fast)", lang)}</option>
                <option value={2}>{tx("Niveau 2 (Équilibré)", "Level 2 (Balanced)", lang)}</option>
                <option value={5}>{tx("Niveau 5 (Max)", "Level 5 (Max)", lang)}</option>
              </select>
            )}
            {format === 'mp3' && (
              <select
                className="zr-select"
                value={mp3Bitrate}
                disabled={ripping}
                onChange={(e) => setMp3Bitrate(Number(e.target.value) as 128 | 192 | 256 | 320)}
              >
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps</option>
                <option value={256}>256 kbps</option>
                <option value={320}>320 kbps (Max)</option>
              </select>
            )}
            {format === 'ogg' && (
              <select
                className="zr-select"
                value={oggQuality}
                disabled={ripping}
                onChange={(e) => setOggQuality(Number(e.target.value))}
              >
                <option value={0.6}>{tx("Qualité 60%", "Quality 60%", lang)}</option>
                <option value={0.85}>{tx("Qualité 85%", "Quality 85%", lang)}</option>
                <option value={1}>{tx("Qualité 100%", "Quality 100%", lang)}</option>
              </select>
            )}

            <select
              className="zr-select"
              value={ripMode}
              disabled={ripping}
              onChange={(e) => setRipMode(e.target.value as 'separate-tracks' | 'single-image')}
            >
              <option value="separate-tracks">
                {tx("Pistes séparées", "Separate track files", lang)}
              </option>
              <option value="single-image">
                {tx("Image album unique + .cue", "Single album image + .cue", lang)}
              </option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={createCue}
                disabled={ripping}
                style={{ accentColor: 'var(--t-accent, #39ff14)' }}
                onChange={(e) => setCreateCue(e.target.checked)}
              />
              {tx("Générer le fichier .cue", "Generate .cue sheet", lang)}
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={openAfterRip}
                disabled={ripping}
                style={{ accentColor: 'var(--t-accent-2, #b34dff)' }}
                onChange={(e) => setOpenAfterRip(e.target.checked)}
              />
              {tx("Ouvrir dans Audio ToolZ", "Open in Audio ToolZ", lang)}
            </label>

            <div className="ml-auto flex items-center gap-2">
              {desktop && (
                <button
                  type="button"
                  className="zr-btn"
                  disabled={ripping}
                  onClick={() => void handlePickOutputDir()}
                  title={outputDir || (tx("Choisir le dossier de sortie", "Choose destination folder", lang))}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  {outputDir ? outputDir.split(/[\\/]/).pop() : (tx("Dossier...", "Folder...", lang))}
                </button>
              )}

              <button
                type="button"
                className="zr-btn"
                disabled={selectedCount === 0 || ripping}
                onClick={handleExportCueOnly}
              >
                <Download className="w-3.5 h-3.5" />
                {tx("Exporter .cue", "Export .cue", lang)}
              </button>

              {ripping ? (
                <button
                  type="button"
                  className="zr-btn"
                  style={{ borderColor: '#ff5555' }}
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                >
                  {tx("Annuler", "Cancel", lang)}
                </button>
              ) : (
                <button
                  type="button"
                  className="zr-btn zr-btn-primary"
                  disabled={!desktop || !toc || selectedCount === 0}
                  onClick={() => void handleStartRip()}
                >
                  <Disc3 className="w-4 h-4" />
                  {tx("Extraire le CD", "Rip Audio CD", lang)}
                </button>
              )}
            </div>
          </div>
        </footer>

        {coverModalOpen && (
          <div className="zr-overlay-backdrop" onClick={() => setCoverModalOpen(false)}>
            <div className="zr-overlay-card is-wide" onClick={(e) => e.stopPropagation()}>
              <div className="zr-overlay-head">
                <strong>
                  {tx("Recherche de jaquettes HD (sans pisteurs)", "HD Cover Art Finder (tracker-free)", lang)}
                </strong>
                <button type="button" className="zr-close-btn" onClick={() => setCoverModalOpen(false)} aria-label="Close">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="zr-overlay-body space-y-3">
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runHdCoverSearch(coverQueryArtist, coverQueryAlbum);
                  }}
                >
                  <input
                    className="zr-input flex-1 min-w-[140px]"
                    value={coverQueryArtist}
                    placeholder={tx("Artiste", "Artist", lang)}
                    onChange={(e) => setCoverQueryArtist(e.target.value)}
                  />
                  <input
                    className="zr-input flex-1 min-w-[140px]"
                    value={coverQueryAlbum}
                    placeholder={tx("Album", "Album", lang)}
                    onChange={(e) => setCoverQueryAlbum(e.target.value)}
                  />
                  <button type="submit" className="zr-btn zr-btn-primary" disabled={coverLoading}>
                    <Search className="w-3.5 h-3.5" />
                    {tx("Chercher", "Search", lang)}
                  </button>
                  <button
                    type="button"
                    className="zr-btn"
                    onClick={() => coverInputRef.current?.click()}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    {tx("Fichier PC...", "Local file...", lang)}
                  </button>
                </form>

                {coverLoading ? (
                  <div className="p-8 text-center text-xs opacity-75">
                    {tx("Recherche des jaquettes HD...", "Searching HD covers...", lang)}
                  </div>
                ) : coverHits.length === 0 ? (
                  <div className="p-8 text-center text-xs opacity-70">
                    {tx("Saisissez un artiste et un album ci-dessus puis cliquez sur Chercher.", "Enter an artist and album name above, then click Search.", lang)}
                  </div>
                ) : (
                  <div className="zr-cover-grid">
                    {coverHits.map((c) => {
                      if (failedCovers[c.id]) return null;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          className="zr-cover-tile"
                          onClick={() => {
                            setAlbum((p) => ({ ...p, coverUrl: c.hdUrl }));
                            setCoverModalOpen(false);
                          }}
                          title={`${c.artist} - ${c.title} (${c.source} 1200×1200)`}
                        >
                          <img
                            src={c.thumbUrl}
                            alt={c.title}
                            loading="lazy"
                            onError={() => setFailedCovers((prev) => ({ ...prev, [c.id]: true }))}
                          />
                          <div className="zr-cover-tile-meta">
                            <span className="truncate">{c.title || c.artist}</span>
                            <span className="text-[9.5px]" style={{ color: 'var(--t-accent, #39ff14)' }}>{c.source} HD</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
