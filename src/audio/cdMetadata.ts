/**
 * Z-Ripper metadata lookup (MusicBrainz DiscID + text search, Cover Art Archive, Discogs),
 * standard .cue sheet generation, and WAV/MP3 tag embedding.
 */

export interface CdDriveInfo {
  letter: string;
  label: string;
  has_disc: boolean;
}

export interface CdTrackEntry {
  number: number;
  start_lba: number;
  end_lba: number;
  length_sectors: number;
  duration_seconds: number;
  is_audio: boolean;
}

export interface CdTocInfo {
  drive: string;
  disc_id: string;
  first_track: number;
  last_track: number;
  leadout_lba: number;
  total_seconds: number;
  tracks: CdTrackEntry[];
}

export interface CdTrackTag {
  number: number;
  title: string;
  artist: string;
  selected: boolean;
  startLba: number;
  endLba: number;
  durationSeconds: number;
  isAudio: boolean;
}

export interface CdAlbumMetadata {
  artist: string;
  album: string;
  year: string;
  genre: string;
  coverUrl: string;
  discId: string;
}

export interface CdReleaseTrack {
  number: number;
  title: string;
  artist: string;
  discNumber?: number;
  discTotal?: number;
  trackTotal?: number;
}

export interface CdReleaseCandidate {
  id: string;
  source: 'musicbrainz' | 'itunes' | 'discogs';
  artist: string;
  album: string;
  year: string;
  genre: string;
  country?: string;
  coverUrl: string;
  trackCount?: number;
  discCount?: number;
  tracks?: CdReleaseTrack[];
}

const MB_HEADERS: Record<string, string> = {
  Accept: 'application/json',
};

const DISCOGS_TOKEN_KEY = 'audio-toolz-discogs-token';

export function loadDiscogsToken(): string {
  try {
    return localStorage.getItem(DISCOGS_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveDiscogsToken(token: string): void {
  try {
    const clean = token.trim();
    if (clean) localStorage.setItem(DISCOGS_TOKEN_KEY, clean);
    else localStorage.removeItem(DISCOGS_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function sanitizeFilename(name: string): string {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'Track';
}

export function formatCdTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function lbaToCueMsf(lba: number): string {
  const safe = Math.max(0, Math.round(lba));
  const frames = safe % 75;
  const totalSec = Math.floor(safe / 75);
  const secs = totalSec % 60;
  const mins = Math.floor(totalSec / 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

function escapeCue(val: string): string {
  return val.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim();
}

export function generateCdCueSheet(params: {
  album: CdAlbumMetadata;
  tracks: CdTrackTag[];
  mode: 'single-image' | 'separate-tracks';
  imageFilename?: string;
  trackFilenames?: Map<number, string>;
  format: 'wav' | 'flac' | 'mp3' | 'ogg';
}): string {
  const { album, tracks, mode, imageFilename, trackFilenames, format } = params;
  const audioTracks = tracks.filter((t) => t.selected && t.isAudio);
  const fileType = format === 'mp3' ? 'MP3' : 'WAVE';
  const lines: string[] = [];

  if (album.genre.trim()) lines.push(`REM GENRE "${escapeCue(album.genre)}"`);
  if (album.year.trim()) lines.push(`REM DATE ${escapeCue(album.year)}`);
  if (album.discId.trim()) lines.push(`REM DISCID ${escapeCue(album.discId)}`);
  lines.push('REM COMMENT "Audio ToolZ 2.0 Z-Ripper"');
  lines.push(`PERFORMER "${escapeCue(album.artist || 'Unknown Artist')}"`);
  lines.push(`TITLE "${escapeCue(album.album || 'Audio CD')}"`);

  if (mode === 'single-image') {
    const baseLba = audioTracks[0]?.startLba ?? 0;
    lines.push(`FILE "${escapeCue(imageFilename || 'AudioCD.wav')}" ${fileType}`);
    audioTracks.forEach((tr, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      lines.push(`  TRACK ${num} AUDIO`);
      lines.push(`    TITLE "${escapeCue(tr.title || `Track ${num}`)}"`);
      lines.push(`    PERFORMER "${escapeCue(tr.artist || album.artist || 'Unknown Artist')}"`);
      lines.push(`    INDEX 01 ${lbaToCueMsf(Math.max(0, tr.startLba - baseLba))}`);
    });
  } else {
    audioTracks.forEach((tr, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const fname = trackFilenames?.get(tr.number) || `${num} - ${sanitizeFilename(tr.title)}.${format}`;
      lines.push(`FILE "${escapeCue(fname)}" ${fileType}`);
      lines.push(`  TRACK ${num} AUDIO`);
      lines.push(`    TITLE "${escapeCue(tr.title || `Track ${num}`)}"`);
      lines.push(`    PERFORMER "${escapeCue(tr.artist || album.artist || 'Unknown Artist')}"`);
      lines.push('    INDEX 01 00:00:00');
    });
  }

  return `${lines.join('\r\n')}\r\n`;
}

function parseMbArtistCredit(credits: unknown): string {
  if (!Array.isArray(credits)) return '';
  return credits
    .map((c: { name?: string; joinphrase?: string; artist?: { name?: string } }) =>
      `${c.name ?? c.artist?.name ?? ''}${c.joinphrase ?? ''}`
    )
    .join('')
    .trim();
}

export async function lookupMusicBrainzByDiscId(discId: string): Promise<CdReleaseCandidate[]> {
  if (!discId.trim()) return [];
  const url = `https://musicbrainz.org/ws/2/discid/${encodeURIComponent(discId.trim())}?inc=artists+recordings&fmt=json`;
  const resp = await fetch(url, { headers: MB_HEADERS });
  if (!resp.ok) {
    if (resp.status === 404) return [];
    throw new Error(`MusicBrainz HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const releases = Array.isArray(data.releases) ? data.releases : [];
  return releases.map((rel: Record<string, unknown>) => {
    const id = String(rel.id ?? '');
    const artist = parseMbArtistCredit(rel['artist-credit']) || 'Unknown Artist';
    const album = String(rel.title ?? 'Unknown Album');
    const year = String(rel.date ?? '').slice(0, 4);
    const media = Array.isArray(rel.media) ? (rel.media[0] as Record<string, unknown> | undefined) : undefined;
    const rawTracks = Array.isArray(media?.tracks) ? media.tracks : [];
    const tracks = rawTracks.map((tr: Record<string, unknown>, idx: number) => ({
      number: Number(tr.position ?? idx + 1),
      title: String(tr.title ?? (tr.recording as Record<string, unknown> | undefined)?.title ?? `Track ${idx + 1}`),
      artist: parseMbArtistCredit(tr['artist-credit']) || artist,
    }));
    return {
      id,
      source: 'musicbrainz' as const,
      artist,
      album,
      year,
      genre: '',
      country: typeof rel.country === 'string' ? rel.country : undefined,
      coverUrl: id ? `https://coverartarchive.org/release/${id}/front-250` : '',
      trackCount: tracks.length,
      tracks,
    };
  });
}

export async function searchMusicBrainz(artist: string, album: string): Promise<CdReleaseCandidate[]> {
  const parts: string[] = [];
  if (artist.trim()) parts.push(`artist:"${artist.trim()}"`);
  if (album.trim()) parts.push(`release:"${album.trim()}"`);
  if (parts.length === 0) return [];
  const q = encodeURIComponent(parts.join(' AND '));
  const url = `https://musicbrainz.org/ws/2/release/?query=${q}&limit=8&fmt=json`;
  const resp = await fetch(url, { headers: MB_HEADERS });
  if (!resp.ok) throw new Error(`MusicBrainz HTTP ${resp.status}`);
  const data = await resp.json();
  const releases = Array.isArray(data.releases) ? data.releases : [];
  return releases.map((rel: Record<string, unknown>) => {
    const id = String(rel.id ?? '');
    return {
      id,
      source: 'musicbrainz' as const,
      artist: parseMbArtistCredit(rel['artist-credit']) || artist.trim() || 'Unknown Artist',
      album: String(rel.title ?? album.trim() ?? 'Unknown Album'),
      year: String(rel.date ?? '').slice(0, 4),
      genre: '',
      country: typeof rel.country === 'string' ? rel.country : undefined,
      coverUrl: id ? `https://coverartarchive.org/release/${id}/front-250` : '',
      trackCount: typeof rel['track-count'] === 'number' ? rel['track-count'] : undefined,
    };
  });
}

export async function fetchMusicBrainzReleaseTracks(releaseId: string): Promise<CdReleaseCandidate> {
  const url = `https://musicbrainz.org/ws/2/release/${encodeURIComponent(releaseId)}?inc=artists+recordings+genres&fmt=json`;
  const resp = await fetch(url, { headers: MB_HEADERS });
  if (!resp.ok) throw new Error(`MusicBrainz HTTP ${resp.status}`);
  const rel = await resp.json();
  const artist = parseMbArtistCredit(rel['artist-credit']) || 'Unknown Artist';
  const mediaList = Array.isArray(rel.media) ? (rel.media as Record<string, unknown>[]) : [];
  const discTotal = Math.max(1, mediaList.length);
  const tracks: CdReleaseTrack[] = [];
  mediaList.forEach((media, mediaIdx) => {
    const discNumber = typeof media?.position === 'number' && media.position > 0 ? media.position : mediaIdx + 1;
    const rawTracks = Array.isArray(media?.tracks) ? (media.tracks as Record<string, unknown>[]) : [];
    const discTrackTotal = rawTracks.length;
    rawTracks.forEach((tr, idx) => {
      const recObj = tr.recording as Record<string, unknown> | undefined;
      const trackArtist =
        parseMbArtistCredit(tr['artist-credit']) ||
        parseMbArtistCredit(recObj?.['artist-credit']) ||
        artist;
      tracks.push({
        number: Number(tr.position ?? idx + 1),
        title: String(tr.title ?? recObj?.title ?? `Track ${idx + 1}`),
        artist: trackArtist,
        discNumber,
        discTotal,
        trackTotal: discTrackTotal,
      });
    });
  });
  const genres = Array.isArray(rel.genres) ? rel.genres : [];
  const genre = genres[0]?.name ? String(genres[0].name) : '';
  return {
    id: String(rel.id ?? releaseId),
    source: 'musicbrainz',
    artist,
    album: String(rel.title ?? 'Unknown Album'),
    year: String(rel.date ?? '').slice(0, 4),
    genre,
    coverUrl: `https://coverartarchive.org/release/${releaseId}/front-250`,
    trackCount: tracks.length,
    discCount: discTotal,
    tracks,
  };
}

export async function searchItunes(query: string): Promise<CdReleaseCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `https://itunes.apple.com/search?entity=album&limit=8&term=${encodeURIComponent(q)}`;
  const resp = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resp.ok) throw new Error(`Apple Music / iTunes HTTP ${resp.status}`);
  const data = await resp.json();
  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((item: Record<string, unknown>) => {
    const rawArt = typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : '';
    const coverUrl = rawArt ? rawArt.replace('100x100bb', '600x600bb') : '';
    return {
      id: String(item.collectionId ?? ''),
      source: 'itunes' as const,
      artist: String(item.artistName ?? 'Unknown Artist'),
      album: String(item.collectionName ?? 'Unknown Album'),
      year: typeof item.releaseDate === 'string' ? item.releaseDate.slice(0, 4) : '',
      genre: typeof item.primaryGenreName === 'string' ? item.primaryGenreName : '',
      country: typeof item.country === 'string' ? item.country : undefined,
      coverUrl,
      trackCount: typeof item.trackCount === 'number' ? item.trackCount : undefined,
    };
  });
}

export async function fetchItunesReleaseTracks(collectionId: string): Promise<CdReleaseCandidate> {
  const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(collectionId)}&entity=song`;
  const resp = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resp.ok) throw new Error(`Apple Music / iTunes HTTP ${resp.status}`);
  const data = await resp.json();
  const results = Array.isArray(data.results) ? data.results : [];
  const col = results.find((r: Record<string, unknown>) => r.wrapperType === 'collection') as Record<string, unknown> | undefined;
  const songs = results.filter((r: Record<string, unknown>) => r.wrapperType === 'track') as Record<string, unknown>[];
  const rawArt = typeof col?.artworkUrl100 === 'string' ? col.artworkUrl100 : '';
  const coverUrl = rawArt ? rawArt.replace('100x100bb', '600x600bb') : '';
  const artist = String(col?.artistName ?? songs[0]?.artistName ?? 'Unknown Artist');

  const discCounts = new Map<number, number>();
  let maxDisc = 1;
  for (const s of songs) {
    const dn = typeof s.discNumber === 'number' && s.discNumber > 0 ? s.discNumber : 1;
    const dc = typeof s.discCount === 'number' && s.discCount > 0 ? s.discCount : dn;
    if (dc > maxDisc) maxDisc = dc;
    if (dn > maxDisc) maxDisc = dn;
    discCounts.set(dn, (discCounts.get(dn) ?? 0) + 1);
  }

  return {
    id: String(col?.collectionId ?? collectionId),
    source: 'itunes',
    artist,
    album: String(col?.collectionName ?? 'Unknown Album'),
    year: typeof col?.releaseDate === 'string' ? col.releaseDate.slice(0, 4) : '',
    genre: typeof col?.primaryGenreName === 'string' ? col.primaryGenreName : '',
    coverUrl,
    trackCount: songs.length,
    discCount: maxDisc,
    tracks: songs.map((s, idx) => {
      const discNumber = typeof s.discNumber === 'number' && s.discNumber > 0 ? s.discNumber : 1;
      const trackTotal =
        typeof s.trackCount === 'number' && s.trackCount > 0
          ? s.trackCount
          : (discCounts.get(discNumber) ?? songs.length);
      return {
        number: typeof s.trackNumber === 'number' && s.trackNumber > 0 ? s.trackNumber : idx + 1,
        title: String(s.trackName ?? `Track ${idx + 1}`),
        artist: String(s.artistName ?? artist),
        discNumber,
        discTotal: maxDisc,
        trackTotal,
      };
    }),
  };
}

export interface HdCoverCandidate {
  id: string;
  source: 'Apple Music' | 'MusicBrainz';
  title: string;
  artist: string;
  thumbUrl: string;
  hdUrl: string;
}

export interface ValidatedCoverImage {
  bytes: Uint8Array;
  base64: string;
  mime: 'image/jpeg' | 'image/png';
  width: number | null;
  height: number | null;
  sizeBytes: number;
}

/**
 * Détecte le format réel (JPEG/PNG) et les dimensions exactes depuis l'en-tête binaire.
 * Utilisable dans le navigateur et dans les tests Node sans dépendance DOM.
 */
export function validateCoverImageBytes(bytes: Uint8Array): ValidatedCoverImage {
  if (!bytes || bytes.length < 16) {
    throw new Error('Fichier image vide ou tronqué.');
  }
  if (bytes.length > 12 * 1024 * 1024) {
    throw new Error('Image trop volumineuse (maximum 12 Mo).');
  }

  let mime: 'image/jpeg' | 'image/png' | null = null;
  let width: number | null = null;
  let height: number | null = null;

  // PNG : 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    mime = 'image/png';
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    width = view.getUint32(16, false);
    height = view.getUint32(20, false);
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    // JPEG : marqueur SOF0..SOF3
    mime = 'image/jpeg';
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      i += 2;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (i + 2 > bytes.length) break;
      const segLen = (bytes[i] << 8) | bytes[i + 1];
      if (segLen < 2 || i + segLen > bytes.length) break;
      if (marker >= 0xc0 && marker <= 0xc3 && segLen >= 7) {
        height = (bytes[i + 3] << 8) | bytes[i + 4];
        width = (bytes[i + 5] << 8) | bytes[i + 6];
        break;
      }
      i += segLen;
    }
  }

  if (!mime) {
    throw new Error('Format d’image non pris en charge (utilisez JPEG ou PNG).');
  }

  // Encodage Base64 portable (navigateur & Node)
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64 =
    typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');

  return { bytes, base64, mime, width, height, sizeBytes: bytes.length };
}

/**
 * Télécharge et valide une pochette HD issue du moteur mutualisé Z-Ripper / Z-Tag.
 */
export async function fetchHdCoverImage(url: string): Promise<ValidatedCoverImage> {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Impossible de télécharger la pochette (HTTP ${resp.status}).`);
  }
  const buf = await resp.arrayBuffer();
  return validateCoverImageBytes(new Uint8Array(buf));
}

/**
 * Privacy-clean, tracker-free HD album cover search combining Apple Music (1200x1200)
 * and MusicBrainz Cover Art Archive (500/1200px) with zero external browser or trackers.
 * Mutualisé entre Z-Ripper et Z-Tag (le 3e paramètre `title` est optionnel).
 */
export async function searchHdCovers(artist: string, album: string, title?: string): Promise<HdCoverCandidate[]> {
  const effectiveAlbum = album.trim() || (title ?? '').trim();
  const q = `${artist} ${effectiveAlbum}`.trim();
  if (!q) return [];
  const results: HdCoverCandidate[] = [];
  const seen = new Set<string>();

  const [itunesRes, mbRes] = await Promise.allSettled([
    fetch(`https://itunes.apple.com/search?entity=album&limit=12&term=${encodeURIComponent(q)}`, {
      headers: { Accept: 'application/json' },
    }).then((r) => (r.ok ? r.json() : null)),
    searchMusicBrainz(artist, effectiveAlbum).catch(() => []),
  ]);

  if (itunesRes.status === 'fulfilled' && itunesRes.value && Array.isArray(itunesRes.value.results)) {
    for (const item of itunesRes.value.results as Record<string, unknown>[]) {
      const raw = typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : '';
      if (!raw) continue;
      const thumbUrl = raw.replace('100x100bb', '300x300bb');
      const hdUrl = raw.replace('100x100bb', '1200x1200bb');
      if (seen.has(hdUrl)) continue;
      seen.add(hdUrl);
      results.push({
        id: `it-${String(item.collectionId ?? results.length)}`,
        source: 'Apple Music',
        title: String(item.collectionName ?? ''),
        artist: String(item.artistName ?? ''),
        thumbUrl,
        hdUrl,
      });
    }
  }

  if (mbRes.status === 'fulfilled' && Array.isArray(mbRes.value)) {
    for (const rel of mbRes.value.slice(0, 6)) {
      if (!rel.id) continue;
      const thumbUrl = `https://coverartarchive.org/release/${rel.id}/front-250`;
      const hdUrl = `https://coverartarchive.org/release/${rel.id}/front-1200`;
      if (seen.has(hdUrl)) continue;
      seen.add(hdUrl);
      results.push({
        id: `mb-${rel.id}`,
        source: 'MusicBrainz',
        title: rel.album,
        artist: rel.artist,
        thumbUrl,
        hdUrl,
      });
    }
  }

  return results;
}

export async function searchDiscogs(query: string, token?: string): Promise<CdReleaseCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const params = new URLSearchParams({ type: 'release', q, per_page: '8' });
  if (token?.trim()) params.set('token', token.trim());
  const url = `https://api.discogs.com/database/search?${params.toString()}`;
  const resp = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error('Discogs requiert un jeton personnel gratuit (discogs.com/settings/developers).');
    }
    throw new Error(`Discogs HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((item: Record<string, unknown>) => {
    const rawTitle = String(item.title ?? '');
    const dashIdx = rawTitle.indexOf(' - ');
    const artist = dashIdx > 0 ? rawTitle.slice(0, dashIdx).trim() : 'Unknown Artist';
    const album = dashIdx > 0 ? rawTitle.slice(dashIdx + 3).trim() : rawTitle;
    const genreArr = Array.isArray(item.genre) ? item.genre : [];
    return {
      id: String(item.id ?? ''),
      source: 'discogs' as const,
      artist,
      album,
      year: item.year ? String(item.year).slice(0, 4) : '',
      genre: genreArr[0] ? String(genreArr[0]) : '',
      country: typeof item.country === 'string' ? item.country : undefined,
      coverUrl: typeof item.thumb === 'string' ? item.thumb : typeof item.cover_image === 'string' ? item.cover_image : '',
    };
  });
}

export async function fetchDiscogsReleaseTracks(releaseId: string, token?: string): Promise<CdReleaseCandidate> {
  const params = new URLSearchParams();
  if (token?.trim()) params.set('token', token.trim());
  const qs = params.toString() ? `?${params.toString()}` : '';
  const url = `https://api.discogs.com/releases/${encodeURIComponent(releaseId)}${qs}`;
  const resp = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resp.ok) throw new Error(`Discogs HTTP ${resp.status}`);
  const rel = await resp.json();
  const artists = Array.isArray(rel.artists) ? rel.artists : [];
  const artist = artists
    .map((a: { name?: string }) => String(a.name ?? '').replace(/\s*\(\d+\)$/, ''))
    .filter(Boolean)
    .join(', ') || 'Unknown Artist';
  const genres = Array.isArray(rel.genres) ? rel.genres : [];
  const images = Array.isArray(rel.images) ? rel.images : [];
  const rawTracks = Array.isArray(rel.tracklist) ? rel.tracklist : [];
  const tracks = rawTracks
    .filter((t: { type_?: string }) => !t.type_ || t.type_ === 'track')
    .map((t: Record<string, unknown>, idx: number) => ({
      number: idx + 1,
      title: String(t.title ?? `Track ${idx + 1}`),
      artist:
        Array.isArray(t.artists) && t.artists.length > 0
          ? t.artists.map((a: { name?: string }) => String(a.name ?? '').replace(/\s*\(\d+\)$/, '')).join(', ')
          : artist,
    }));
  return {
    id: String(rel.id ?? releaseId),
    source: 'discogs',
    artist,
    album: String(rel.title ?? 'Unknown Album'),
    year: rel.year ? String(rel.year).slice(0, 4) : '',
    genre: genres[0] ? String(genres[0]) : '',
    coverUrl: images[0]?.uri150 ? String(images[0].uri150) : images[0]?.uri ? String(images[0].uri) : '',
    tracks,
  };
}

/**
 * Prepends a clean ID3v2.4 UTF-8 tag block to an encoded MP3 buffer.
 */
export function prependId3v2ToMp3(
  mp3Bytes: Uint8Array,
  tags: { title: string; artist: string; album: string; track: string; year: string; genre: string }
): Uint8Array {
  const enc = new TextEncoder();
  const frames: Uint8Array[] = [];

  const pushTextFrame = (id: string, value: string) => {
    const clean = value.trim();
    if (!clean) return;
    const textBytes = enc.encode(clean);
    const bodyLen = 1 + textBytes.length; // 0x03 (UTF-8) + text
    const frame = new Uint8Array(10 + bodyLen);
    for (let i = 0; i < 4; i++) frame[i] = id.charCodeAt(i);
    // Syncsafe size (ID3v2.4)
    frame[4] = (bodyLen >> 21) & 0x7f;
    frame[5] = (bodyLen >> 14) & 0x7f;
    frame[6] = (bodyLen >> 7) & 0x7f;
    frame[7] = bodyLen & 0x7f;
    frame[10] = 0x03; // UTF-8
    frame.set(textBytes, 11);
    frames.push(frame);
  };

  pushTextFrame('TIT2', tags.title);
  pushTextFrame('TPE1', tags.artist);
  pushTextFrame('TALB', tags.album);
  pushTextFrame('TRCK', tags.track);
  pushTextFrame('TDRC', tags.year);
  pushTextFrame('TCON', tags.genre);

  if (frames.length === 0) return mp3Bytes;
  const totalFrameBytes = frames.reduce((s, f) => s + f.length, 0);
  const out = new Uint8Array(10 + totalFrameBytes + mp3Bytes.length);
  out[0] = 0x49; // I
  out[1] = 0x44; // D
  out[2] = 0x33; // 3
  out[3] = 4; // v2.4
  out[4] = 0;
  out[5] = 0;
  out[6] = (totalFrameBytes >> 21) & 0x7f;
  out[7] = (totalFrameBytes >> 14) & 0x7f;
  out[8] = (totalFrameBytes >> 7) & 0x7f;
  out[9] = totalFrameBytes & 0x7f;
  let off = 10;
  for (const f of frames) {
    out.set(f, off);
    off += f.length;
  }
  out.set(mp3Bytes, off);
  return out;
}

/**
 * Appends a standard RIFF LIST/INFO metadata chunk to a WAV buffer.
 */
export function appendWavInfoChunk(
  wavBytes: Uint8Array,
  tags: { title: string; artist: string; album: string; track: string; year: string; genre: string }
): Uint8Array {
  if (wavBytes.length < 44) return wavBytes;
  const enc = new TextEncoder();
  const subChunks: Uint8Array[] = [];

  const pushInfo = (fourCC: string, value: string) => {
    const clean = value.trim();
    if (!clean) return;
    const bytes = enc.encode(clean);
    const dataLen = bytes.length + 1; // null-terminated
    const padded = dataLen + (dataLen & 1);
    const chunk = new Uint8Array(8 + padded);
    for (let i = 0; i < 4; i++) chunk[i] = fourCC.charCodeAt(i);
    new DataView(chunk.buffer).setUint32(4, dataLen, true);
    chunk.set(bytes, 8);
    subChunks.push(chunk);
  };

  pushInfo('INAM', tags.title);
  pushInfo('IART', tags.artist);
  pushInfo('IPRD', tags.album);
  pushInfo('ITRK', tags.track);
  pushInfo('ICRD', tags.year);
  pushInfo('IGNR', tags.genre);

  if (subChunks.length === 0) return wavBytes;
  const listBodySize = 4 + subChunks.reduce((s, c) => s + c.length, 0);
  const wavPad = wavBytes.length & 1;
  const out = new Uint8Array(wavBytes.length + wavPad + 8 + listBodySize);
  out.set(wavBytes, 0);
  let off = wavBytes.length + wavPad;
  out[off] = 0x4c; // L
  out[off + 1] = 0x49; // I
  out[off + 2] = 0x53; // S
  out[off + 3] = 0x54; // T
  new DataView(out.buffer).setUint32(off + 4, listBodySize, true);
  off += 8;
  out[off] = 0x49; // I
  out[off + 1] = 0x4e; // N
  out[off + 2] = 0x46; // F
  out[off + 3] = 0x4f; // O
  off += 4;
  for (const sc of subChunks) {
    out.set(sc, off);
    off += sc.length;
  }
  // Update RIFF chunk size at bytes 4..7
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}
