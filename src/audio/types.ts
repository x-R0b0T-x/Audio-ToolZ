export interface AudioSelection {
  startSample: number;
  endSample: number; // exclusive; equal bounds represent the cursor
}
export type KickCandidateClass =
  | 'kick'
  | 'ornament'
  | 'bass'
  | 'snare'
  | 'clap'
  | 'other-perc'
  | 'uncertain'
  | 'other';

export type MusicalSegmentLabel =
  | 'silence'
  | 'intro'
  | 'buildup'
  | 'rhythmic'
  | 'drop'
  | 'break'
  | 'bass-only'
  | 'instrumental'
  | 'outro';

export interface MusicalSegment {
  id: number;
  startSample: number;
  endSample: number;
  startSec: number;
  endSec: number;
  label: MusicalSegmentLabel;
  energy: number;
  subEnergy: number;
  percussiveDensity: number;
  harmonicRatio: number;
  onsetDensityPerSec: number;
  spectralCentroidHz: number;
  isTransition: boolean;
  localBpm: number;
  localBpmConfidence: number;
  /** Ratio of inter-beat subdivision energy vs main beat energy (separates subdivisions from double-tempo) */
  subdivisionRatio?: number;
  /** Top local BPM hypotheses for this segment */
  localHypotheses?: Array<{ bpm: number; score: number; oddEvenRatio: number; midpointRatio: number }>;
  confidence: number;
}

export interface KickCandidateFeatures {
  subRms: number;
  punchRms: number;
  midRms: number;
  highRms: number;
  subOnsetJump: number;
  atkJump: number;
  highOnsetJump: number;
  subToBodyRatio: number;
  snareNoiseRatio: number;
  decayRatio: number;
  pitchDropMs: number;
  gridCoherence: number;
  /** Spectral flux & HPSS features from integral STFT analysis */
  fluxSub?: number;
  fluxBody?: number;
  fluxHigh?: number;
  percussiveRatio?: number;
  highFlatness?: number;
  attackSlope?: number;
}

export interface KickCandidateDiagnostic {
  sample: number;
  /** Theoretical principal-pulse beat sample (when associated with a beat) */
  beatSample?: number;
  /** Natural musical offset in ms between real acoustic attack and theoretical beat */
  musicalOffsetMs?: number;
  timeSec: number;
  segmentId?: number;
  segmentLabel?: MusicalSegmentLabel;
  gridRole: 'beat' | 'half-beat' | 'sixteenth' | 'triplet' | 'ornament' | 'onset';
  classification: KickCandidateClass;
  accepted: boolean;
  confidence: number; // 0..1
  reason: string;
  attackShiftMs: number;
  features: KickCandidateFeatures;
}

export interface TempoOctaveHypothesis {
  bpm: number;
  relation: 'half' | 'base' | 'double';
  spectralSupport: number;
  oddEvenRatio: number;
  phaseStability: number;
  score: number;
  selected: boolean;
}

export interface KickDetectionDiagnostics {
  mode: 'tempo' | 'kicks';
  sampleRate: number;
  gridState?: 'locked' | 'variable' | 'weak' | 'none';
  hasTempoVariation?: boolean;
  dominantBpm?: number;
  bpmConfidence?: number;
  tempoDecisionReason?: string;
  octaveHypotheses?: TempoOctaveHypothesis[];
  segments?: MusicalSegment[];
  candidateCount: number;
  acceptedKicks: number;
  rejectedOrnaments?: number;
  rejectedBass: number;
  rejectedSnare: number;
  rejectedClap?: number;
  rejectedOtherPerc?: number;
  rejectedUncertain?: number;
  rejectedOther: number;
  backbeatSnareParity: 0 | 1 | null;
  medianAttackShiftMs: number;
  candidates: KickCandidateDiagnostic[];
}

export interface BpmDetectionResult {
  bpm: number;
  confidence: number;
  firstBeatSample: number;
  beatSamples: number[];
  kickSamples: number[];
  mode?: 'tempo' | 'kicks';
  attackRefined?: boolean;
  diagnostics?: KickDetectionDiagnostics;
}
export interface AudioSnapshot {
  channels: Float32Array[]; sampleRate: number; selection: AudioSelection; label: string;
}
export interface CueTrackEntry {
  trackNumber: number; title: string; performer?: string; startSample: number;
}
export type VisualAnalyzerMode = 'oscilloscope' | 'spectrum' | 'colored-waveform' | 'vectorscope' | 'spectrogram' | 'vu-meter';
import type { PreservedAudioTags } from './preserveTags';

export interface WritableFileHandleLike {
  getFile?: () => Promise<File>;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

export interface AudioDocument {
  id: string; name: string; sampleRate: number; channels: Float32Array[]; selection: AudioSelection;
  viewStartSample: number; viewEndSample: number; undoStack: AudioSnapshot[]; redoStack: AudioSnapshot[];
  dirty: boolean; sourceFormat: string; bpmInfo?: BpmDetectionResult | null; showBeatGrid?: boolean;
  snapToBeats?: boolean; cueTracks?: CueTrackEntry[];
  sourcePath?: string; fileHandle?: WritableFileHandleLike | null; preservedTags?: PreservedAudioTags | null;
}
export type AudioExportFormat = 'wav' | 'mp3' | 'flac' | 'ogg';
export interface ExportSettings {
  format: AudioExportFormat; fileName: string; wavBitDepth: 16 | 24 | 32;
  mp3Bitrate: 128 | 192 | 256 | 320; flacCompression: 0 | 2 | 5;
  oggQuality: number; exportSelectionOnly: boolean;
}
export type FadeDirection = 'in' | 'out';
export type FadeCurve = 'linear' | 'exponential' | 'scurve';
export type MasteringSlotEffect =
  | 'maximizer'
  | 'bass-control'
  | 'unlimiter'
  | 'eq'
  | 'limiter'
  | 'filter' // Alias de compatibilité hérité (ex-Z-Limit/Comp -> Z-Limiter)
  | 'compressor'
  | 'softclip'
  | 'multiband'
  | 'stereo'
  | 'deesser'
  | 'reviver'
  | 'vox'
  | 'transient'
  | 'reverb'
  | 'echo'
  | 'chorus'
  | 'flanger'
  | 'speed-pitch'
  | 'declick'
  | 'noise-reduction';

export interface MasteringSlot {
  uid: string;
  effect: MasteringSlotEffect | null;
  enabled: boolean;
  mix: number; // 0-100 %
  params: Record<string, unknown>;
  output?: Float32Array[] | null;
}

export type MasteringCodecPreview = 'off' | 'mp3-128' | 'aac-128' | 'mp3-320';

export interface MasteringChain {
  inputGainDb: number; // -18 .. +6 dB (IN fader)
  outputGainDb?: number; // -18 .. +6 dB (OUT fader)
  trimDb: [number, number]; // per-channel IN trim
  outputTrimDb?: [number, number]; // per-channel OUT trim
  pan: number; // -1 .. +1 (0 = neutral, -1 = wide Stereo 200%, +1 = pure Mono 0%)
  mono: boolean;
  swapLR?: boolean;
  codecPreview?: MasteringCodecPreview;
  dither?: boolean;
  slots: MasteringSlot[];
}

export type EffectModalId = 'fade' | 'speed-pitch' | 'eq' | 'limiter' | 'filter' | 'compressor' | 'softclip' | 'multiband' | 'noise-reduction' | 'vox' | 'declick' | 'echo' | 'reverb' | 'reviver' | 'chorus' | 'flanger' | 'stereo' | 'transient' | 'deesser' | 'mastering' | null;
export interface AudioStats {
  durationSeconds: number; totalSamples: number; sampleRate: number; channelCount: number;
  peakLinear: number; peakDb: number; rmsDb: number; dcOffset: number; clippedSamples: number;
}
