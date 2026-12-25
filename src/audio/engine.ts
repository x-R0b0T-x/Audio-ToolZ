import {startDecodedLoop} from './bufferLoop.mjs';
import {balanceGains,kickPulseAt,smoothPulse} from '../utils/workspaceMath.mjs';
import { detectBpmAndBeats, computeChannelMuteGains, computePlaybackSamplePosition, dbToLinear, reverseChannelsRange } from './dsp';
export interface PreviewBand { type: BiquadFilterType; frequency: number; gainDb?: number; q?: number; }
export interface MeterLevels { leftPeak: number; rightPeak: number; leftRms: number; rightRms: number; }
export interface AudioInputDevice { deviceId: string; label: string; groupId?: string; }
export interface AudioOutputDevice { deviceId: string; label: string; groupId?: string; }
export interface RecordingConstraints { echoCancellation: boolean; noiseSuppression: boolean; autoGainControl: boolean; }
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private currentBuffer: AudioBuffer | null = null;
  private previewNodes: BiquadFilterNode[] = [];
  private currentTotalSamples = 0;
  private currentChannelCount = 2;
  private preSplitGain: GainNode | null = null;
  private preSplitter: ChannelSplitterNode | null = null;
  private insertDryGain: GainNode | null = null;
  private insertWetGains: [GainNode, GainNode] | null = null;
  private activeWetBus: 0 | 1 = 0;
  private wetBusChains: [AudioNode[], AudioNode[]] = [[], []];
  private wetBusEndpoints: [{ input: AudioNode; output: AudioNode } | null, { input: AudioNode; output: AudioNode } | null] = [null, null];
  private insertSwapGen = 0;
  private liveInsertNode: AudioNode | null = null;
  private liveInsertChain: AudioNode[] = [];
  private liveInsertEndpoints: { input: AudioNode; output: AudioNode } | null = null;
  private liveInsertBypassed = false;
  private liveInsertLatencySamples = 0;
  private loadedWorklets = new WeakMap<AudioContext, Map<string, Promise<void>>>();
  private leftMuteGain: GainNode | null = null;
  private rightMuteGain: GainNode | null = null;
  private channelMerger: ChannelMergerNode | null = null;
  private gainNode: GainNode | null = null;
  private pannerNode: StereoPannerNode | null = null;
  private analyserLeft: AnalyserNode | null = null;
  private analyserRight: AnalyserNode | null = null;
  private analyserMix: AnalyserNode | null = null;
  private isPlayingState = false;
  private isPausedState = false;
  private isLooping = false;
  private isReverse = false;
  private playbackStartSample = 0;
  private playbackEndSample = 0;
  private currentDocSampleRate = 44100;
  private startedAtCtxTime = 0;
  private offsetSamplesAtStart = 0;
  private speedRatio = 1;
  private volumeDb = 0;
  private balance = 0;
  private enabledChannels: [boolean, boolean] = [true, true];
  private preferredOutputDeviceId = '';
  private onEndedCallback: (() => void) | null = null;
  private isRecordingState = false;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private recorderProcessor: ScriptProcessorNode | null = null;
  private recordedChunks: Float32Array[] = [];
  private recordSampleRate = 44100;
  private timeDomainBufL = new Float32Array(1024);
  private timeDomainBufR = new Float32Array(1024);
  private freqBuf = new Uint8Array(256);
  private freqBufL = new Uint8Array(512);
  private freqBufR = new Uint8Array(512);
  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (!this.gainNode) {
      this.preSplitGain = this.ctx.createGain();
      this.preSplitGain.channelCount = 2;
      this.preSplitGain.channelCountMode = 'explicit';
      this.preSplitGain.channelInterpretation = 'speakers';
      const preSplitter = this.ctx.createChannelSplitter(2);
      this.preSplitter = preSplitter;
      this.leftMuteGain = this.ctx.createGain(); this.rightMuteGain = this.ctx.createGain();
      this.channelMerger = this.ctx.createChannelMerger(2);
      this.gainNode = this.ctx.createGain(); this.pannerNode = this.ctx.createStereoPanner();
      this.analyserMix = this.ctx.createAnalyser(); this.analyserMix.fftSize = 1024;
      this.analyserMix.minDecibels = -84; this.analyserMix.maxDecibels = -6; this.analyserMix.smoothingTimeConstant = 0.72;
      this.analyserLeft = this.ctx.createAnalyser(); this.analyserLeft.fftSize = 1024;
      this.analyserLeft.minDecibels = -84; this.analyserLeft.maxDecibels = -6; this.analyserLeft.smoothingTimeConstant = 0.72;
      this.analyserRight = this.ctx.createAnalyser(); this.analyserRight.fftSize = 1024;
      this.analyserRight.minDecibels = -84; this.analyserRight.maxDecibels = -6; this.analyserRight.smoothingTimeConstant = 0.72;
      const postSplitter = this.ctx.createChannelSplitter(2);
      this.insertDryGain = this.ctx.createGain();
      const wetA = this.ctx.createGain();
      const wetB = this.ctx.createGain();
      // Forcer le routage stéréo speakers pour qu'un nœud ou fichier mono ne reste jamais uniquement à gauche
      // en entrant dans preSplitter (ChannelSplitterNode utilise toujours channelInterpretation = 'discrete').
      for (const bus of [this.insertDryGain, wetA, wetB]) {
        bus.channelCount = 2;
        bus.channelCountMode = 'explicit';
        bus.channelInterpretation = 'speakers';
      }
      this.insertWetGains = [wetA, wetB];
      this.insertDryGain.gain.setValueAtTime(1, this.ctx.currentTime);
      wetA.gain.setValueAtTime(0, this.ctx.currentTime);
      wetB.gain.setValueAtTime(0, this.ctx.currentTime);
      this.preSplitGain.connect(this.insertDryGain);
      this.insertDryGain.connect(preSplitter);
      wetA.connect(preSplitter);
      wetB.connect(preSplitter);
      if (this.hasActiveInsertTarget()) {
        this.connectInsertTargetToBus(this.activeWetBus, this.liveInsertChain, this.liveInsertEndpoints);
        const wetActive = !this.liveInsertBypassed;
        this.insertDryGain.gain.setValueAtTime(wetActive ? 0 : 1, this.ctx.currentTime);
        this.insertWetGains[this.activeWetBus].gain.setValueAtTime(wetActive ? 1 : 0, this.ctx.currentTime);
      }
      preSplitter.connect(this.leftMuteGain, 0); preSplitter.connect(this.rightMuteGain, 1);
      this.leftMuteGain.connect(this.channelMerger, 0, 0); this.rightMuteGain.connect(this.channelMerger, 0, 1);
      this.channelMerger.connect(this.gainNode); this.gainNode.connect(this.pannerNode);
      this.pannerNode.connect(this.analyserMix); this.pannerNode.connect(postSplitter);
      postSplitter.connect(this.analyserLeft, 0); postSplitter.connect(this.analyserRight, 1);
      this.analyserMix.connect(this.ctx.destination);
      if (this.preferredOutputDeviceId) void this.applyOutputSinkId(this.preferredOutputDeviceId);
    }
    return this.ctx;
  }
  private async applyOutputSinkId(deviceId: string): Promise<boolean> {
    if (!this.ctx) return false;
    const ctxWithSink = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (typeof ctxWithSink.setSinkId !== 'function') return false;
    try { await ctxWithSink.setSinkId(deviceId); return true; } catch { return false; }
  }
  get isPlaying(): boolean { return this.isPlayingState; }
  get isPaused(): boolean { return this.isPausedState; }
  get isRecording(): boolean { return this.isRecordingState; }
  async createWorkletNode(
    name: string,
    moduleCode: string,
    options?: AudioWorkletNodeOptions
  ): Promise<AudioWorkletNode | null> {
    const ctx = this.ensureContext();
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return null;
    let loaded = this.loadedWorklets.get(ctx);
    if (!loaded) {
      loaded = new Map<string, Promise<void>>();
      this.loadedWorklets.set(ctx, loaded);
    }
    let pending = loaded.get(name);
    if (!pending) {
      const blob = new Blob([moduleCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      pending = ctx.audioWorklet
        .addModule(url)
        .finally(() => {
          URL.revokeObjectURL(url);
        });
      loaded.set(name, pending);
    }
    try {
      await pending;
    } catch {
      loaded.delete(name);
      return null;
    }
    try {
      return new AudioWorkletNode(ctx, name, options);
    } catch {
      return null;
    }
  }
  private hasActiveInsertTarget(): boolean {
    return this.liveInsertChain.length > 0 || this.liveInsertEndpoints !== null;
  }
  private rampParam(param: AudioParam, target: number, rampSeconds: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (typeof param.cancelScheduledValues === 'function') {
      try { param.cancelScheduledValues(now); } catch { /* ignore */ }
    }
    if (!this.isPlayingState || rampSeconds <= 0) {
      param.setValueAtTime(target, now);
      return;
    }
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + rampSeconds);
  }
  private connectInsertTargetToBus(
    busIndex: 0 | 1,
    nodes: AudioNode[],
    endpoints: { input: AudioNode; output: AudioNode } | null
  ): void {
    if (!this.preSplitGain || !this.insertWetGains) return;
    const wetGain = this.insertWetGains[busIndex];
    if (endpoints) {
      this.preSplitGain.connect(endpoints.input);
      endpoints.output.connect(wetGain);
      this.wetBusChains[busIndex] = [];
      this.wetBusEndpoints[busIndex] = endpoints;
      return;
    }
    if (nodes.length === 0) return;
    this.preSplitGain.connect(nodes[0]);
    for (let i = 0; i < nodes.length - 1; i++) {
      nodes[i].connect(nodes[i + 1]);
    }
    nodes[nodes.length - 1].connect(wetGain);
    this.wetBusChains[busIndex] = nodes;
    this.wetBusEndpoints[busIndex] = null;
  }
  private disconnectBus(busIndex: 0 | 1): void {
    const wetGain = this.insertWetGains?.[busIndex];
    const ep = this.wetBusEndpoints[busIndex];
    if (ep) {
      if (this.preSplitGain) {
        try { this.preSplitGain.disconnect(ep.input); } catch { /* already disconnected */ }
      }
      if (wetGain) {
        try { ep.output.disconnect(wetGain); } catch { /* already disconnected */ }
      } else {
        try { ep.output.disconnect(); } catch { /* already disconnected */ }
      }
      this.wetBusEndpoints[busIndex] = null;
    }
    const nodes = this.wetBusChains[busIndex];
    if (nodes.length > 0) {
      if (this.preSplitGain) {
        try { this.preSplitGain.disconnect(nodes[0]); } catch { /* already disconnected */ }
      }
      for (const n of nodes) {
        try { n.disconnect(); } catch { /* already disconnected */ }
      }
      this.wetBusChains[busIndex] = [];
    }
  }
  private applyInsertTarget(
    nextNodes: AudioNode[],
    nextEndpoints: { input: AudioNode; output: AudioNode } | null,
    options: { latencySamples?: number; bypassed?: boolean; rampMs?: number } = {}
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.preSplitGain || !this.insertDryGain || !this.insertWetGains) return;
    const sameEndpoints =
      this.liveInsertEndpoints?.input === nextEndpoints?.input &&
      this.liveInsertEndpoints?.output === nextEndpoints?.output;
    const sameChain =
      nextEndpoints === null &&
      this.liveInsertEndpoints === null &&
      nextNodes.length === this.liveInsertChain.length &&
      nextNodes.every((n, i) => n === this.liveInsertChain[i]);
    const sameTarget = nextEndpoints !== null ? sameEndpoints : sameChain;

    if (options.latencySamples !== undefined) {
      this.setLiveInsertLatencySamples(options.latencySamples);
    } else if (nextNodes.length === 0 && !nextEndpoints) {
      this.liveInsertLatencySamples = 0;
    }
    if (options.bypassed !== undefined) {
      this.liveInsertBypassed = Boolean(options.bypassed);
    }

    const rampMs = Math.max(0, Math.min(50, options.rampMs ?? 8));
    const rampSec = rampMs / 1000;
    const hasNext = nextNodes.length > 0 || nextEndpoints !== null;
    const wetActive = hasNext && !this.liveInsertBypassed;

    if (!sameTarget) {
      const prevBus = this.activeWetBus;
      const nextBus: 0 | 1 = prevBus === 0 ? 1 : 0;
      const gen = ++this.insertSwapGen;

      this.disconnectBus(nextBus);
      this.liveInsertChain = nextNodes;
      this.liveInsertEndpoints = nextEndpoints;
      this.liveInsertNode = !nextEndpoints && nextNodes.length === 1 ? nextNodes[0] : null;

      if (hasNext) {
        this.connectInsertTargetToBus(nextBus, nextNodes, nextEndpoints);
        this.activeWetBus = nextBus;
        this.rampParam(this.insertWetGains[nextBus].gain, wetActive ? 1 : 0, rampSec);
        this.rampParam(this.insertWetGains[prevBus].gain, 0, rampSec);
        this.rampParam(this.insertDryGain.gain, wetActive ? 0 : 1, rampSec);
      } else {
        this.rampParam(this.insertWetGains[prevBus].gain, 0, rampSec);
        this.rampParam(this.insertWetGains[nextBus].gain, 0, rampSec);
        this.rampParam(this.insertDryGain.gain, 1, rampSec);
      }

      const scheduleDisconnect = () => {
        if (this.insertSwapGen !== gen) return;
        this.disconnectBus(prevBus);
      };
      if (this.isPlayingState && rampMs > 0 && typeof setTimeout === 'function') {
        setTimeout(scheduleDisconnect, Math.ceil(rampMs) + 20);
      } else {
        scheduleDisconnect();
      }
      return;
    }

    this.rampParam(this.insertDryGain.gain, wetActive ? 0 : 1, rampSec);
    this.rampParam(this.insertWetGains[this.activeWetBus].gain, wetActive ? 1 : 0, rampSec);
    const otherBus: 0 | 1 = this.activeWetBus === 0 ? 1 : 0;
    this.rampParam(this.insertWetGains[otherBus].gain, 0, rampSec);
  }
  getAudioContext(): AudioContext {
    return this.ensureContext();
  }
  getLiveInsertLatencySamples(): number {
    return this.hasActiveInsertTarget() && !this.liveInsertBypassed ? this.liveInsertLatencySamples : 0;
  }
  setLiveInsertLatencySamples(samples: number): void {
    this.liveInsertLatencySamples = Number.isFinite(samples) ? Math.max(0, Math.round(samples)) : 0;
  }
  setLiveInsertBypass(bypassed: boolean, rampMs = 8): void {
    this.liveInsertBypassed = Boolean(bypassed);
    if (!this.ctx || !this.insertDryGain || !this.insertWetGains) return;
    const wetActive = this.hasActiveInsertTarget() && !this.liveInsertBypassed;
    const rampSec = Math.max(0, Math.min(0.05, rampMs / 1000));
    this.rampParam(this.insertDryGain.gain, wetActive ? 0 : 1, rampSec);
    this.rampParam(this.insertWetGains[this.activeWetBus].gain, wetActive ? 1 : 0, rampSec);
  }
  setLiveInsertEndpoints(
    input: AudioNode,
    output: AudioNode,
    options: { latencySamples?: number; bypassed?: boolean; rampMs?: number } = {}
  ): void {
    this.applyInsertTarget([], { input, output }, options);
  }
  setLiveInsertChain(
    nodes: AudioNode[],
    options: { latencySamples?: number; bypassed?: boolean; rampMs?: number } = {}
  ): void {
    this.applyInsertTarget(nodes.filter(Boolean), null, options);
  }
  clearLiveInsertChain(rampMs = 8): void {
    this.applyInsertTarget([], null, { latencySamples: 0, bypassed: false, rampMs });
  }
  setLiveInsert(node: AudioNode | null): void {
    this.applyInsertTarget(node ? [node] : [], null, { latencySamples: 0, bypassed: false, rampMs: 8 });
  }
  getChannelMuteGains(): [number, number] { return computeChannelMuteGains(this.currentChannelCount, this.enabledChannels); }
  setEnabledChannels(enabledChannels: [boolean, boolean], channelCount = this.currentChannelCount): void {
    this.enabledChannels = [enabledChannels[0], enabledChannels[1]]; this.currentChannelCount = channelCount;
    const [gL, gR] = computeChannelMuteGains(channelCount, this.enabledChannels);
    const [bL,bR]=balanceGains(this.balance);
    if (this.ctx && this.leftMuteGain && this.rightMuteGain) {
      this.leftMuteGain.gain.setTargetAtTime(gL*bL, this.ctx.currentTime, 0.01);
      this.rightMuteGain.gain.setTargetAtTime(gR*bR, this.ctx.currentTime, 0.01);
    }
  }
  play(channels: Float32Array[], sampleRate: number, startSample: number, endSample: number,
    options: { loop?: boolean; reverse?: boolean; offsetSamples?: number; volumeDb?: number; balance?: number; speedRatio?: number; enabledChannels?: [boolean, boolean]; onEnded?: () => void; previewBands?: PreviewBand[] } = {}): void {
    this.stop(false);
    const total = channels[0]?.length ?? 0; if (total === 0) return;
    const ctx = this.ensureContext(), reverse = Boolean(options.reverse), loop = Boolean(options.loop);
    const safeStart = Math.max(0, Math.min(total - 1, Math.floor(startSample)));
    const safeEnd = endSample > safeStart ? Math.min(total, Math.floor(endSample)) : total;
    const segLen = safeEnd - safeStart; if (segLen <= 0) return;
    const initialOffset = Math.max(0, Math.min(segLen - 1, Math.floor(options.offsetSamples ?? 0)));
    const buffer = ctx.createBuffer(channels.length, loop ? total : segLen, sampleRate);
    if (reverse) {
      const reversed = loop ? reverseChannelsRange(channels, 0, total) : reverseChannelsRange(channels, safeStart, safeEnd);
      for (let c = 0; c < channels.length; c++) buffer.getChannelData(c).set(reversed[c]);
    } else {
      for (let c = 0; c < channels.length; c++) buffer.getChannelData(c).set(loop ? channels[c] : channels[c].subarray(safeStart, safeEnd));
    }
    const src = ctx.createBufferSource(); src.buffer = buffer; src.loop = loop;
    if (loop) {
      src.loopStart = (reverse ? total - safeEnd : safeStart) / sampleRate;
      src.loopEnd = (reverse ? total - safeStart : safeEnd) / sampleRate;
    }
    this.speedRatio = Math.max(0.25, Math.min(4, options.speedRatio ?? 1));
    this.volumeDb = options.volumeDb ?? 0; this.balance = Math.max(-1, Math.min(1, options.balance ?? 0));
    this.currentChannelCount = channels.length;
    if (options.enabledChannels) this.enabledChannels = [options.enabledChannels[0], options.enabledChannels[1]];
    src.playbackRate.value = this.speedRatio;
    const [gL, gR] = computeChannelMuteGains(channels.length, this.enabledChannels);
    const [bL,bR]=balanceGains(this.balance);
    if (this.leftMuteGain && this.rightMuteGain) {
      this.leftMuteGain.gain.setValueAtTime(gL*bL, ctx.currentTime); this.rightMuteGain.gain.setValueAtTime(gR*bR, ctx.currentTime);
    }
    this.pannerNode?.pan.setValueAtTime(0, ctx.currentTime);
    this.gainNode?.gain.setValueAtTime(dbToLinear(this.volumeDb), ctx.currentTime);
    this.currentDocSampleRate = sampleRate;
    if (this.preSplitGain) {
      let tail: AudioNode = src;
      for (const band of options.previewBands ?? []) {
        const node = ctx.createBiquadFilter(); this.setPreviewBand(ctx, node, band, true);
        tail.connect(node); this.previewNodes.push(node); tail = node;
      }
      tail.connect(this.preSplitGain);
    }
    this.sourceNode = src; this.currentBuffer = loop ? buffer : null; this.currentTotalSamples = total;
    this.isPlayingState = true; this.isPausedState = false; this.isLooping = loop; this.isReverse = reverse;
    this.playbackStartSample = safeStart; this.playbackEndSample = safeEnd;
    this.startedAtCtxTime = ctx.currentTime; this.offsetSamplesAtStart = initialOffset; this.onEndedCallback = options.onEnded ?? null;
    src.onended = () => {
      if (this.sourceNode === src && this.isPlayingState && !this.isLooping) {
        this.offsetSamplesAtStart=this.playbackEndSample-this.playbackStartSample;
        this.isPlayingState = false; this.isPausedState = false; this.isReverse = false;
        this.sourceNode = null; this.currentBuffer = null; this.onEndedCallback?.();
      }
    };
    const bufferStartSample = loop ? (reverse ? total - safeEnd + initialOffset : safeStart + initialOffset) : initialOffset;
    src.start(0, bufferStartSample / sampleRate);
  }
  replacePreviewAudio(channels:Float32Array[],sampleRate:number,options:{position?:number;loop?:boolean;loopStart?:number;loopEnd?:number;volumeDb?:number}={}):boolean {
    const ctx=this.ctx,old=this.sourceNode,destination=this.preSplitGain,total=channels[0]?.length??0;
    if(!ctx||!old||!destination||!this.isPlayingState||this.isReverse||!total||!Number.isFinite(sampleRate)||sampleRate<=0||channels.some(c=>c.length!==total))return false;
    const captured=ctx.currentTime,base=options.position??this.getCurrentSample(),buffer=ctx.createBuffer(channels.length,total,sampleRate);channels.forEach((ch,i)=>buffer.getChannelData(i).set(ch));
    const loop=options.loop??this.isLooping,start=loop?Math.max(0,Math.min(total-1,Math.floor(options.loopStart??this.playbackStartSample))):0,end=loop?Math.max(start+1,Math.min(total,Math.floor(options.loopEnd??this.playbackEndSample))):total,now=ctx.currentTime;
    let position=Math.max(0,base+(now-captured)*sampleRate*this.speedRatio);position=loop&&position>=end?start+(position-start)%(end-start):Math.min(total-1,position);
    const incoming=ctx.createGain(),outgoing=ctx.createGain(),next=ctx.createBufferSource();incoming.gain.setValueAtTime(0,now);incoming.gain.linearRampToValueAtTime(1,now+.02);outgoing.gain.setValueAtTime(1,now);outgoing.gain.linearRampToValueAtTime(0,now+.02);
    next.buffer=buffer;next.loop=loop;next.loopStart=start/sampleRate;next.loopEnd=end/sampleRate;next.playbackRate.setValueAtTime(this.speedRatio,now);next.connect(incoming);incoming.connect(destination);outgoing.connect(destination);old.onended=null;old.disconnect();old.connect(outgoing);
    for(const node of this.previewNodes)node.disconnect();this.previewNodes=[];
    this.sourceNode=next;this.currentBuffer=buffer;this.currentTotalSamples=total;this.currentChannelCount=channels.length;this.currentDocSampleRate=sampleRate;this.playbackStartSample=start;this.playbackEndSample=end;this.offsetSamplesAtStart=position-start;this.startedAtCtxTime=now;this.isPlayingState=true;this.isPausedState=false;this.isLooping=loop;this.isReverse=false;
    next.onended=()=>{if(this.sourceNode!==next||this.isLooping)return;this.offsetSamplesAtStart=total-this.playbackStartSample;this.isPlayingState=false;this.isPausedState=false;this.sourceNode=null;this.currentBuffer=null;incoming.disconnect();this.onEndedCallback?.();};
    if(options.volumeDb!==undefined)this.setVolumeDb(options.volumeDb);this.setEnabledChannels(this.enabledChannels,channels.length);next.start(now,position/sampleRate);old.stop(now+.02);
    window.setTimeout(()=>{try{old.disconnect();}catch{}outgoing.disconnect();if(this.sourceNode===next){next.disconnect();next.connect(destination);}incoming.disconnect();},70);return true;
  }
  updateLoopRegion(startSample: number, endSample: number, restartFromStart: boolean): void {
    if (!this.isPlayingState || !this.isLooping || !this.ctx || !this.currentBuffer || !this.gainNode) return;
    const total = this.currentTotalSamples;
    if (total <= 1 || !Number.isFinite(startSample) || !Number.isFinite(endSample)) return;
    const safeStart = Math.max(0, Math.min(total - 1, Math.floor(startSample)));
    const safeEnd = endSample > safeStart ? Math.min(total, Math.floor(endSample)) : total;
    const current = this.getCurrentSample();
    const sr = this.currentDocSampleRate;
    const withinForward = !this.isReverse && current < safeEnd;
    const withinReverse = this.isReverse && current > safeStart && current <= safeEnd;
    if (!restartFromStart && (withinForward || withinReverse) && this.sourceNode) {
      this.sourceNode.loopStart = (this.isReverse ? total - safeEnd : safeStart) / sr;
      this.sourceNode.loopEnd = (this.isReverse ? total - safeStart : safeEnd) / sr;
      this.playbackStartSample = safeStart; this.playbackEndSample = safeEnd;
      this.offsetSamplesAtStart = this.isReverse ? safeEnd - current : current - safeStart;
      this.startedAtCtxTime = this.ctx.currentTime;
      return;
    }
    if (this.sourceNode) {
      const old = this.sourceNode; this.sourceNode = null; old.onended = null;
      try { old.stop(); old.disconnect(); } catch { /* Already stopped. */ }
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.currentBuffer; src.loop = true;
    src.loopStart = (this.isReverse ? total - safeEnd : safeStart) / sr;
    src.loopEnd = (this.isReverse ? total - safeStart : safeEnd) / sr;
    src.playbackRate.value = this.speedRatio;
    src.connect(this.previewNodes[0] ?? this.preSplitGain ?? this.gainNode);
    this.sourceNode = src; this.playbackStartSample = safeStart; this.playbackEndSample = safeEnd;
    this.offsetSamplesAtStart = 0; this.startedAtCtxTime = this.ctx.currentTime;
    src.start(0, (this.isReverse ? total - safeEnd : safeStart) / sr);
  }
  pause(): number {
    if (!this.isPlayingState || !this.ctx) return this.playbackStartSample;
    const current = this.getCurrentSample(); this.stop(false); this.isPausedState = true;
    this.offsetSamplesAtStart = this.isReverse ? this.playbackEndSample - current : current - this.playbackStartSample;
    return current;
  }
  stop(resetPaused = true): void {
    if (this.sourceNode) {
      const s = this.sourceNode; this.sourceNode = null; s.onended = null;
      try { s.stop(); s.disconnect(); } catch { /* Already stopped. */ }
    }
    for (const node of this.previewNodes) node.disconnect(); this.previewNodes = [];
    this.isPlayingState = false;
    if (resetPaused) { this.isPausedState = false; this.isLooping = false; this.isReverse = false; this.currentBuffer = null; this.offsetSamplesAtStart = 0; }
  }
  private setPreviewBand(ctx: AudioContext, node: BiquadFilterNode, band: PreviewBand, initial: boolean): void {
    if (node.type !== band.type) node.type = band.type;
    const now = ctx.currentTime;
    const set = (param: AudioParam, value: number) => {
      if (initial) param.setValueAtTime(value, now);
      else { param.cancelAndHoldAtTime(now); param.setTargetAtTime(value, now, 0.015); }
    };
    const q = Math.max(0.1, Math.min(24, band.q ?? 0.707));
    set(node.frequency, Math.max(10, Math.min(this.currentDocSampleRate * 0.45, ctx.sampleRate * 0.45, band.frequency)));
    set(node.Q, band.type === 'lowpass' || band.type === 'highpass' ? 20 * Math.log10(q) : q);
    set(node.gain, band.gainDb ?? 0);
  }
  updatePreviewBands(bands: PreviewBand[]): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.isPlayingState || !this.sourceNode || bands.length !== this.previewNodes.length) return false;
    bands.forEach((band, i) => this.setPreviewBand(ctx, this.previewNodes[i], band, false)); return true;
  }
  setVolumeDb(db: number): void { this.volumeDb = db; if (this.ctx && this.gainNode) this.gainNode.gain.setTargetAtTime(dbToLinear(db), this.ctx.currentTime, 0.015); }
  setBalance(pan: number): void { this.balance = Number.isFinite(pan)?Math.max(-1,Math.min(1,pan)):0; this.setEnabledChannels(this.enabledChannels); if(this.ctx&&this.pannerNode)this.pannerNode.pan.setValueAtTime(0,this.ctx.currentTime); }
  setSpeedRatio(ratio: number): void {
    const clamped = Math.max(0.25, Math.min(4, ratio));
    if (this.ctx && this.isPlayingState && this.sourceNode) {
      const current = this.getCurrentSample();
      this.offsetSamplesAtStart = this.isReverse ? this.playbackEndSample - current : current - this.playbackStartSample;
      this.startedAtCtxTime = this.ctx.currentTime; this.sourceNode.playbackRate.setValueAtTime(clamped, this.ctx.currentTime);
    }
    this.speedRatio = clamped;
  }
  getCurrentSample(): number {
    if (!this.isPlayingState || !this.ctx) return this.isReverse
      ? Math.max(this.playbackStartSample, this.playbackEndSample - this.offsetSamplesAtStart)
      : this.playbackStartSample + this.offsetSamplesAtStart;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startedAtCtxTime);
    const playedSamples = this.offsetSamplesAtStart + elapsed * this.currentDocSampleRate * this.speedRatio;
    if (this.isLooping && !this.isReverse) {
      const absolute = this.playbackStartSample + playedSamples;
      // Keep a possibly negative relative offset until the next natural wrap.
      if (absolute < this.playbackEndSample) return Math.max(0, absolute);
      const length = Math.max(1, this.playbackEndSample - this.playbackStartSample);
      return this.playbackStartSample + (absolute - this.playbackEndSample) % length;
    }
    return computePlaybackSamplePosition({ isReverse: this.isReverse, isLooping: this.isLooping,
      startSample: this.playbackStartSample, endSample: this.playbackEndSample, playedSamples });
  }
  getAudibleSample(): number {
    if (!this.isPlayingState || !this.ctx) return this.getCurrentSample();
    let audibleCtxTime = this.ctx.currentTime;
    const ctxWithExtras = this.ctx as AudioContext & {
      getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number };
      outputLatency?: number;
      baseLatency?: number;
    };
    let compensated = false;
    if (typeof ctxWithExtras.getOutputTimestamp === 'function') {
      try {
        const ts = ctxWithExtras.getOutputTimestamp();
        if (
          typeof ts?.contextTime === 'number' &&
          ts.contextTime > 0 &&
          typeof ts?.performanceTime === 'number' &&
          ts.performanceTime > 0
        ) {
          const dtPerf = Math.max(0, Math.min(0.15, (performance.now() - ts.performanceTime) / 1000));
          audibleCtxTime = ts.contextTime + dtPerf;
          compensated = true;
        }
      } catch {
        // Fallback below
      }
    }
    if (!compensated) {
      const latency = (ctxWithExtras.outputLatency || 0) + (ctxWithExtras.baseLatency || 0);
      audibleCtxTime = this.ctx.currentTime - latency;
    }
    const insertLatencySec = this.getLiveInsertLatencySamples() / Math.max(1, this.ctx.sampleRate);
    // Slight 1-frame (12ms) lead to match next vsync screen paint right on the audible kick
    const elapsed = Math.max(0, audibleCtxTime - insertLatencySec + 0.012 - this.startedAtCtxTime);
    const playedSamples = this.offsetSamplesAtStart + elapsed * this.currentDocSampleRate * this.speedRatio;
    if (this.isLooping && !this.isReverse) {
      const absolute = this.playbackStartSample + playedSamples;
      if (absolute < this.playbackEndSample) return Math.max(0, absolute);
      const length = Math.max(1, this.playbackEndSample - this.playbackStartSample);
      return this.playbackStartSample + (absolute - this.playbackEndSample) % length;
    }
    return computePlaybackSamplePosition({ isReverse: this.isReverse, isLooping: this.isLooping,
      startSample: this.playbackStartSample, endSample: this.playbackEndSample, playedSamples });
  }
  async listInputDevices(): Promise<AudioInputDevice[]> { return (await this.listAudioDevices()).inputs; }
  async listAudioDevices(): Promise<{ inputs: AudioInputDevice[]; outputs: AudioOutputDevice[]; supportsOutputSelect: boolean }> {
    const supportsOutputSelect = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
    if (!navigator.mediaDevices?.enumerateDevices) return { inputs: [], outputs: [], supportsOutputSelect };
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === 'audioinput').map((d, idx) => ({ deviceId: d.deviceId,
        label: d.label || (d.deviceId === 'default' ? 'Entrée audio par défaut' : `Entrée / Carte son ${idx + 1}`), groupId: d.groupId }));
      const outputs = devices.filter((d) => d.kind === 'audiooutput').map((d, idx) => ({ deviceId: d.deviceId,
        label: d.label || (d.deviceId === 'default' ? 'Sortie audio par défaut' : `Sortie audio ${idx + 1}`), groupId: d.groupId }));
      return { inputs, outputs, supportsOutputSelect };
    } catch { return { inputs: [], outputs: [], supportsOutputSelect }; }
  }
  async requestMicrophonePermission(deviceId?: string): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { ideal: deviceId } } : true }); for (const track of stream.getTracks()) track.stop(); return true; }
    catch { return false; }
  }
  async setOutputDevice(deviceId: string): Promise<boolean> {
    this.preferredOutputDeviceId = deviceId;
    if (!this.ctx) return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
    return this.applyOutputSinkId(deviceId);
  }
  async startRecording(deviceId?: string, constraintsOpt?: Partial<RecordingConstraints>): Promise<number> {
    if (this.isRecordingState) return this.recordSampleRate;
    this.stop(true); const ctx = this.ensureContext();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("L'accès au microphone n'est pas disponible dans ce navigateur.");
    const echoCancellation = constraintsOpt?.echoCancellation ?? false, noiseSuppression = constraintsOpt?.noiseSuppression ?? false, autoGainControl = constraintsOpt?.autoGainControl ?? false;
    const constraints: MediaStreamConstraints = { audio: deviceId ? { deviceId: { exact: deviceId }, echoCancellation, noiseSuppression, autoGainControl } : { echoCancellation, noiseSuppression, autoGainControl } };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    const micSrc = ctx.createMediaStreamSource(stream), processor = ctx.createScriptProcessor(2048, 1, 1);
    this.recordedChunks = []; this.recordSampleRate = ctx.sampleRate;
    processor.onaudioprocess = (ev) => { if (this.isRecordingState) this.recordedChunks.push(new Float32Array(ev.inputBuffer.getChannelData(0))); };
    const silentGain = ctx.createGain(); silentGain.gain.value = 0; micSrc.connect(processor);
    if (this.analyserLeft && this.analyserRight && this.analyserMix) { micSrc.connect(this.analyserLeft); micSrc.connect(this.analyserRight); micSrc.connect(this.analyserMix); }
    processor.connect(silentGain); silentGain.connect(ctx.destination);
    this.micStream = stream; this.micSource = micSrc; this.recorderProcessor = processor; this.isRecordingState = true;
    return this.recordSampleRate;
  }
  stopRecording(): { channels: Float32Array[]; sampleRate: number } {
    this.isRecordingState = false;
    if (this.recorderProcessor) { this.recorderProcessor.disconnect(); this.recorderProcessor.onaudioprocess = null; this.recorderProcessor = null; }
    if (this.micSource) { this.micSource.disconnect(); this.micSource = null; }
    if (this.micStream) { for (const track of this.micStream.getTracks()) track.stop(); this.micStream = null; }
    const total = this.recordedChunks.reduce((acc, c) => acc + c.length, 0), mono = new Float32Array(total);
    let offset = 0; for (const chunk of this.recordedChunks) { mono.set(chunk, offset); offset += chunk.length; }
    this.recordedChunks = [];
    return { channels: [mono, new Float32Array(mono)], sampleRate: this.recordSampleRate };
  }
  getRecordedPreviewSamples(): Float32Array {
    if (!this.recordedChunks.length) return new Float32Array(0);
    const out = new Float32Array(this.recordedChunks.reduce((acc, c) => acc + c.length, 0));
    let offset = 0; for (const c of this.recordedChunks) { out.set(c, offset); offset += c.length; } return out;
  }
  readLiveMeters(): MeterLevels {
    if ((!this.isPlayingState && !this.isRecordingState) || !this.analyserLeft || !this.analyserRight) return { leftPeak: 0, rightPeak: 0, leftRms: 0, rightRms: 0 };
    this.analyserLeft.getFloatTimeDomainData(this.timeDomainBufL); this.analyserRight.getFloatTimeDomainData(this.timeDomainBufR);
    let peakL = 0, peakR = 0, sumL = 0, sumR = 0;
    const len = this.timeDomainBufL.length;
    for (let i = 0; i < len; i++) { const vl = Math.abs(this.timeDomainBufL[i]), vr = Math.abs(this.timeDomainBufR[i]); peakL = Math.max(peakL, vl); peakR = Math.max(peakR, vr); sumL += vl * vl; sumR += vr * vr; }
    return { leftPeak: Math.min(1, peakL), rightPeak: Math.min(1, peakR), leftRms: Math.min(1, Math.sqrt(sumL / len)), rightRms: Math.min(1, Math.sqrt(sumR / len)) };
  }
  readWaveformSnapshot(): Float32Array {
    if (!this.analyserMix || (!this.isPlayingState && !this.isRecordingState)) { this.timeDomainBufL.fill(0); return this.timeDomainBufL; }
    this.analyserMix.getFloatTimeDomainData(this.timeDomainBufL); return this.timeDomainBufL;
  }
  readSpectrumSnapshot(): Uint8Array {
    if (!this.analyserMix || (!this.isPlayingState && !this.isRecordingState)) { this.freqBuf.fill(0); return this.freqBuf; }
    if (this.freqBuf.length !== this.analyserMix.frequencyBinCount) this.freqBuf = new Uint8Array(this.analyserMix.frequencyBinCount);
    this.analyserMix.getByteFrequencyData(this.freqBuf); return this.freqBuf;
  }
  getContextSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }
  readStereoWaveformSnapshots(): { left: Float32Array; right: Float32Array } {
    if ((!this.isPlayingState && !this.isRecordingState) || !this.analyserLeft || !this.analyserRight) { this.timeDomainBufL.fill(0); this.timeDomainBufR.fill(0); return { left: this.timeDomainBufL, right: this.timeDomainBufR }; }
    this.analyserLeft.getFloatTimeDomainData(this.timeDomainBufL); this.analyserRight.getFloatTimeDomainData(this.timeDomainBufR);
    return { left: this.timeDomainBufL, right: this.timeDomainBufR };
  }
  readStereoSpectrumSnapshots(): { left: Uint8Array; right: Uint8Array } {
    if ((!this.isPlayingState && !this.isRecordingState) || !this.analyserLeft || !this.analyserRight) { this.freqBufL.fill(0); this.freqBufR.fill(0); return { left: this.freqBufL, right: this.freqBufR }; }
    if (this.freqBufL.length !== this.analyserLeft.frequencyBinCount) this.freqBufL = new Uint8Array(this.analyserLeft.frequencyBinCount);
    if (this.freqBufR.length !== this.analyserRight.frequencyBinCount) this.freqBufR = new Uint8Array(this.analyserRight.frequencyBinCount);
    this.analyserLeft.getByteFrequencyData(this.freqBufL); this.analyserRight.getByteFrequencyData(this.freqBufR);
    return { left: this.freqBufL, right: this.freqBufR };
  }
  resumeContext(): void {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }
  async playAuxiliaryLoop(data:ArrayBuffer,options:{volume?:number;signal?:AbortSignal;onPulse?:(value:number)=>void;onWaveform?:(samples:Float32Array)=>void}={}):Promise<()=>void>{
    const ctx=this.ensureContext(),buffer=await ctx.decodeAudioData(data.slice(0));
    if(options.signal?.aborted)throw new DOMException('Aborted','AbortError');
    if(ctx.state==='suspended')void ctx.resume().catch(()=>{});
    if(!options.onPulse&&!options.onWaveform)return startDecodedLoop(ctx,buffer,options);
    const waveform=new Float32Array(512);
    const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
    const ch0=channels[0],ch1=channels[1]??ch0;
    const detected=detectBpmAndBeats(channels,buffer.sampleRate);
    const targets=detected.kickSamples.length?detected.kickSamples:detected.beatSamples;
    if(options.signal?.aborted)throw new DOMException('Aborted','AbortError');
    let started=ctx.currentTime,wasRunning=ctx.state==='running';
    const end=startDecodedLoop(ctx,buffer,options);
    const unlock=()=>{if(ctx.state==='suspended')void ctx.resume().catch(()=>{});};
    window.addEventListener('pointerdown',unlock,true);
    window.addEventListener('keydown',unlock,true);
    let frame=0,last=0,level=0,stopped=false;
    const stop=()=>{if(stopped)return;stopped=true;cancelAnimationFrame(frame);window.removeEventListener('pointerdown',unlock,true);window.removeEventListener('keydown',unlock,true);options.signal?.removeEventListener('abort',stop);end();options.onPulse?.(0);};
    const SPAN_SAMPLES=4096,STRIDE=SPAN_SAMPLES/waveform.length;
    const tick=(now:number)=>{
      if(stopped)return;
      const elapsed=last?(now-last)/1000:1/60;last=now;
      const running=ctx.state==='running';
      if(running&&!wasRunning){started=ctx.currentTime;wasRunning=true;}
      const sample=Math.max(0,((ctx.currentTime-started)%buffer.duration)*buffer.sampleRate);
      const desired=running?kickPulseAt(sample,buffer.sampleRate,targets):0;
      level=smoothPulse(level,desired,elapsed);options.onPulse?.(level);
      if(options.onWaveform){
        if(!running){
          waveform.fill(0);
        }else{
          const head=Math.floor(sample);
          for(let i=0;i<waveform.length;i++){
            const base=head-SPAN_SAMPLES+i*STRIDE;
            let best=0,absBest=-1;
            for(let k=0;k<STRIDE;k++){
              const at=((base+k)%buffer.length+buffer.length)%buffer.length;
              const v=((ch0[at]??0)+(ch1[at]??0))*0.5;
              const av=Math.abs(v);
              if(av>absBest){absBest=av;best=v;}
            }
            waveform[i]=best;
          }
        }
        options.onWaveform(waveform);
      }
      frame=requestAnimationFrame(tick);
    };
    options.signal?.addEventListener('abort',stop,{once:true});
    if(options.signal?.aborted)stop();else frame=requestAnimationFrame(tick);
    return stop;
  }
  async decodeFile(arrayBuffer: ArrayBuffer): Promise<{ channels: Float32Array[]; sampleRate: number }> {
    const ctx = this.ensureContext(), audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channels: Float32Array[] = [];
    for (let c = 0; c < audioBuffer.numberOfChannels; c++) channels.push(new Float32Array(audioBuffer.getChannelData(c)));
    return { channels, sampleRate: audioBuffer.sampleRate };
  }
}
export const audioEngine = new AudioEngine();
