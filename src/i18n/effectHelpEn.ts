import type { Lang } from './languages';

export type Topic = [string, string];

export interface HelpUiStrings {
  trigger: string;
  offer: string;
  close: string;
  prof: string;
  region: string;
  fallback: string;
}

export interface EffectHelpPack {
  introLabel: string;
  introDefault: string;
  intro: Record<string, string>;
  richIntro: Record<string, string>;
  entries: Record<string, Topic[]>;
  extras: Record<string, Topic[]>;
  reverb: Topic[];
  popClick: Topic[];
  popExtras: Topic[];
  ripper: Topic[];
  zone: Topic;
  gestures: Topic;
}

export const helpUi: Record<Lang, HelpUiStrings> = {
  fr: {
    trigger: 'Mes conseils pour cet effet',
    offer: 'Besoin d’aide ?',
    close: 'Fermer l’aide',
    prof: 'Je vous accompagne dans les réglages',
    region: 'Mes explications sur cet effet',
    fallback: 'Effet',
  },
  en: {
    trigger: 'My tips for this effect',
    offer: 'Need help?',
    close: 'Close help',
    prof: 'I’m here to help you with the settings',
    region: 'My explanations for this effect',
    fallback: 'Effect',
  },
  es: {
    trigger: 'Mis consejos para este efecto',
    offer: '¿Necesitas ayuda?',
    close: 'Cerrar la ayuda',
    prof: 'Te acompaño con los ajustes',
    region: 'Mis explicaciones sobre este efecto',
    fallback: 'Efecto',
  },
  de: {
    trigger: 'Meine Tipps für diesen Effekt',
    offer: 'Brauchst du Hilfe?',
    close: 'Hilfe schließen',
    prof: 'Ich helfe dir bei den Einstellungen',
    region: 'Meine Erklärungen zu diesem Effekt',
    fallback: 'Effekt',
  },
  it: {
    trigger: 'I miei consigli per questo effetto',
    offer: 'Hai bisogno di aiuto?',
    close: 'Chiudi la guida',
    prof: 'Ti accompagno nelle regolazioni',
    region: 'Le mie spiegazioni su questo effetto',
    fallback: 'Effetto',
  },
  pt: {
    trigger: 'As minhas dicas para este efeito',
    offer: 'Precisas de ajuda?',
    close: 'Fechar ajuda',
    prof: 'Ajudo-te a ajustar os parâmetros',
    region: 'As minhas explicações sobre este efeito',
    fallback: 'Efeito',
  },
  nl: {
    trigger: 'Mijn tips voor dit effect',
    offer: 'Hulp nodig?',
    close: 'Hulp sluiten',
    prof: 'Ik help je met de instellingen',
    region: 'Mijn uitleg over dit effect',
    fallback: 'Effect',
  },
  ja: {
    trigger: 'このエフェクトのアドバイス',
    offer: 'ヘルプが必要ですか？',
    close: 'ヘルプを閉じる',
    prof: '設定をサポートします',
    region: 'このエフェクトの解説',
    fallback: 'エフェクト',
  },
  zh: {
    trigger: '此效果器的调节建议',
    offer: '需要帮助吗？',
    close: '关闭帮助',
    prof: '我来陪你一起调参数',
    region: '关于此效果器的说明',
    fallback: '效果器',
  },
  ko: {
    trigger: '이 이펙트에 대한 조언',
    offer: '도움이 필요하신가요?',
    close: '도움말 닫기',
    prof: '설정을 함께 도와드릴게요',
    region: '이 이펙트에 대한 설명',
    fallback: '이펙트',
  },
};

export const normalizeEffectTitle = (v: string) =>
  String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const kindOfEffectTitle = (n: string) =>
  /clic|click|klick|klik|pop\//.test(n) ? 'popclick'
  : n.includes('multiband') ? 'multiband'
  : n.includes('transient') ? 'transient'
  : n.includes('reviv') ? 'reviver'
  : n.includes('deess') || n.includes('de-ess') ? 'deesser'
  : n.includes('stereo') ? 'stereo'
  : n.includes('reverb') ? 'reverb'
  : n.includes('chorus') ? 'chorus'
  : n.includes('flanger') ? 'flanger'
  : n.includes('delay') ? 'delay'
  : /egaliseur|equali[sz]er|ecualizador|equalizzatore|equalizador/.test(n) ? 'eq'
  : /limit|compress|kompress/.test(n) ? 'dynamics'
  : /fondu|fade|fundido|dissolvenza/.test(n) ? 'fade'
  : /pitch|vitesse|hauteur|speed|velocidad|geschwindigkeit|velocita|velocidade|snelheid/.test(n) ? 'pitch'
  : /bruit|denoiser|noise|ruido|rausch|rumore|ruis/.test(n) ? 'noise'
  : n.includes('master') ? 'mastering'
  : '';

export function buildEffectHelp(pack: EffectHelpPack, title: string): { title: string; topics: Topic[] } {
  const norm = normalizeEffectTitle(title);
  if (norm.includes('ripper')) {
    return { title: 'Z-Ripper', topics: pack.ripper.map(([a, b]) => [a, b]) };
  }
  const kind = kindOfEffectTitle(norm);
  const copy = (list: Topic[]): Topic[] => list.map(([a, b]) => [a, b]);
  if (kind === 'popclick') {
    return {
      title,
      topics: copy([...pack.popClick.slice(0, -1), ...pack.popExtras, ...pack.popClick.slice(-1), pack.gestures]),
    };
  }
  if (kind === 'reverb') {
    return {
      title,
      topics: copy([[pack.introLabel, pack.richIntro.reverb], ...pack.reverb, ...(pack.extras.reverb ?? []), pack.zone, pack.gestures]),
    };
  }
  return {
    title,
    topics: copy([
      [pack.introLabel, pack.richIntro[kind] ?? pack.intro[kind] ?? pack.introDefault],
      ...(pack.entries[kind] ?? []),
      ...(pack.extras[kind] ?? []),
      pack.zone,
      pack.gestures,
    ]),
  };
}

const introLabel = 'What is this effect for?';
const intro: Record<string, string> = {
  multiband: 'Shape dynamics, saturation and stereo width across 3, 4 or 5 independent frequency bands followed by a dedicated MASTER stage and 4x True Peak guard.',
  reverb: 'Add a sense of space with early reflections and a tail. Set the Direct / Reflections / Reverb mix in preview.',
  delay: 'Add rhythmic echoes and choose their placement. Detect the BPM before enabling musical repeats.',
  eq: 'Balance the sound with seven bands to boost or attenuate the useful areas.',
  mastering: 'Finalize your entire track in one mastering rack: input gain, L/R trims, Stereo/Mono width, hierarchical effects chain, luminous spectrum scope, and BS.1770 LUFS/LRA Master meters with Peak Hold.',
  dynamics: 'Control dynamics and peaks. Choose LIMIT for the ceiling or COMP for adjustable compression.',
  fade: 'Soften the start or end of the area with a fade.',
  pitch: 'Change the speed or pitch of the passage, then check the result before confirming.',
  noise: 'Attenuate constant noise from a captured profile and listen for possible artifacts.',
  chorus: 'Thicken a sound with slightly offset copies whose delay varies. Ideal on a voice, a guitar or a pad.',
  flanger: 'Sweep a very short delay to create a moving comb effect. Set the feedback to emphasize resonances.',
  stereo: 'Shape the stereo image across four independent frequency bands with mono-compatible Stereoize synthesis, polar vectorscope and correlation metering.',
  transient: 'Shape the punch, post-transient pocket (Pump) and sustain of drums or instruments with a dual-envelope detector and live gain scope.',
  deesser: 'Tame vocal sibilance and harsh highs transparently without dulling the rest of the mix using phase-coherent split-band processing and Filter/Diff audition.',
  reviver: 'Lift muffled tracks and restore warmth, punch, clarity and air with gain-compensated analog drive, dynamic shaping and harmonic excitement.',
};
const introDefault = 'Review the controls in this window before confirming the processing.';

const reverb: Topic[] = [
  ['Size', 'Change the room’s acoustic dimensions and its representation. A small size gives a tight space; a large size spreads out the reflections. Set Decay separately to choose their duration.'],
  ['Tempo', 'First detect the BPM and kicks in Audio ToolZ (Tools or Ctrl+B). Tempo uses this result and starts no analysis. Hiding the grid afterwards does not disable this result. When on, it syncs the pre-delay to the chosen division and enables the visual pulse on detected kicks.'],
  ['Decay', 'Choose in seconds the decay time of the reverb. Raise it for a longer tail; lower it to keep fast passages clear.'],
  ['Pre-delay', 'Choose the delay in milliseconds before the reverberated signal arrives. Raise it to separate the original attack more from the reverb.'],
  ['Diffusion', 'Set the dispersion of the late reverb. Raise it to change its density and texture; compare the result in preview.'],
  ['Low cut', 'Attenuate the bass entering the reverb. Raise the frequency to lighten the tail, without filtering the Direct signal.'],
  ['High damp.', 'Set the frequency of the reverb’s high-frequency filtering. Lower it for a darker sound and highs that fade sooner.'],
  ['Modulation', 'Set the depth of the small variations in the internal delays. Raise it for a more moving texture; keep a moderate value for a discreet space.'],
  ['Rate', 'Choose in hertz the speed of these variations. A low value gives slow movement; a higher value speeds it up.'],
  ['Direct', 'Set the level of the original signal in the processed area. At 100%, you keep its original amplitude; at 0%, you only hear the enabled reverberated components.'],
  ['Early refl.', 'Set the level of the first reflections, which give an impression of proximity and dimensions. At 0%, you cut them.'],
  ['Reverb', 'Set the level of the late reverb. Raise it to make the tail more present. Watch for going over 0 dBFS when you mix the levels.'],
  ['Stereo', 'On the right, Mono side: 0%. In the center, at noon: 50%. Fully left: 100%. The Direct signal stays unchanged.'],
  ['Tail and export', 'After applying, the tail blends into the following audio without shifting it; the document is extended if needed. Export the whole document to keep everything: an export limited to the selection may cut the tail.'],
  ['Circle and grid', 'On a black background, the white grid is a space reference. Size sets the diameter of the empty green circle. The background turns purple with the reverberated signal you hear. With Tempo, the kicks already detected make the circle pulse slightly without changing the acoustic size.'],
];

const delay: Topic[] = [
  ['Time', 'Choose a musical division relative to the detected BPM, from 18 steps: triplet, straight or dotted, from 1/32 to 1/1. A short interval brings the repeats closer together; a long one spreads them out.'],
  ['Repeats', 'Choose the number of echoes, from 0 to 16. At zero, no repeat is added.'],
  ['Effect volume', 'Set the level of the echoes added to the original signal. At zero, no echo is added.'],
  ['Mono', 'Choose repeats in mono mode. Compare their placement with the Stereo and Ping-pong modes.'],
  ['Stereo', 'Choose the stereo repeat mode. Listen to the left and right channels to adjust the space.'],
  ['Ping-pong', 'Alternate the repeats between left and right. Choose their starting side with Start pan.'],
  ['Off', 'Turn the delay off without changing the other values.'],
  ['Start pan', 'Choose the starting placement of the echoes: negative values to the left, positive to the right, zero at the center. The original signal does not change position.'],
];

const eq: Topic[] = [
  ['Frequency', 'Move a band point horizontally in the graph to choose the part of the spectrum to process, from lows on the left to highs on the right. The left and right arrows on a selected point move the frequency, with Shift for a fine step.'],
  ['Gain', 'Adjust the band’s fader, or move its point vertically: a positive value boosts the area, a negative value attenuates it. Some filter types do not use gain. Shift sets the fader to hundredths of a dB.'],
  ['Q width', 'Use the mouse wheel on a point in the graph to change its Q width. A high Q targets a narrow area; a low Q covers a wider area. Hold Shift for fine adjustment.'],
  ['Filter shape', 'Choose the shape of each band: bell for a targeted area, shelf for one end of the spectrum, low cut or high cut to attenuate one side of the spectrum.'],
  ['Slope', 'Choose the slope in dB/octave for compatible shapes. A higher slope makes the transition steeper. The control is disabled for incompatible shapes.'],
  ['Snapping and axis', 'While dragging a point: Shift adjusts finely, Ctrl snaps the frequency to the grid (20, 50, 100 Hz…) and the gain in 3 dB steps, Alt locks movement to the dominant axis, frequency only or gain only.'],
  ['Bands 1 to 7', 'Each band has its own settings. Start with a moderate correction, then compare the result. The spectrum shows the signal’s content and the curve shows the corrections. All bands open at 0 dB: the sound is not changed before your first adjustment.'],
];

const dynamics: Topic[] = [
  ['LIMIT', 'Choose the limiter to control peaks relative to the Ceiling. It works on sample peaks and does not guarantee a true-peak ceiling.'],
  ['COMP', 'Choose the compressor to reduce the level difference above the Threshold according to the Ratio, with Attack and Release times. It opens at 1:1: no compression until you raise the Ratio.'],
  ['Gain', 'Set the input gain in dB. Raise it to send more signal into the processing; watch the gain reduction and the output.'],
  ['Ceiling', 'Set the maximum target level in dBFS. Lower it to keep more headroom below 0 dBFS.'],
  ['Threshold', 'In COMP mode, choose the level from which the signal is compressed. A lower threshold makes the compressor work on a larger part of the signal.'],
  ['Ratio', 'In COMP mode, choose the compression strength above the threshold. At 1:1, no ratio compression is applied; a higher value reduces differences more.'],
  ['Knee', 'Soften the onset of compression around the threshold. A low value gives a sharper transition; a high value makes it more gradual.'],
  ['Makeup', 'Compensate the level after compression, in dB. Compare at a similar listening level and avoid pushing the output unnecessarily.'],
  ['Attack', 'Set the reaction time in milliseconds. A short attack controls transients faster; a long attack lets more through.'],
  ['Release', 'Set the release time after gain reduction. A short time reacts quickly; a long time makes the return to normal level slower.'],
  ['Scroll', 'Set the scrolling of the graph display. This control affects the visualization, not the sound level.'],
  ['Graph lines', 'Drag with the mouse the orange line (Gain), the green line (Ceiling) or the dotted blue line (Threshold, COMP mode). Shift adjusts finely, Ctrl snaps in 3 dB steps. When two lines overlap, priority goes to Threshold, then Ceiling, then Gain.'],
  ['Graph and gain reduction', 'Compare input and output. Purple shows gain reduction and the green line the threshold or ceiling. The level colors help you spot loud passages.'],
];

const fade: Topic[] = [
  ['Fade in', 'Gradually raise the level from the start to the end of the area to create a fade-in. Choose Fade in or Fade out to enable the fade: Apply stays grayed out until something is chosen.'],
  ['Fade out', 'Gradually lower the level across the area to create a fade-out.'],
  ['Linear', 'Choose a linear gain progression. Watch the curve, then listen to the result.'],
  ['Exponential', 'Choose an exponential progression to distribute the level change differently over time.'],
  ['S-curve', 'Choose an S-shaped transition, smoother at the ends. The fade length depends on the processed area.'],
];

const pitch: Topic[] = [
  ['Speed', 'Set the speed ratio: 1× is the original speed. A higher value speeds up the passage; a lower value slows it down. Check the duration and the selection after applying.'],
  ['Pitch', 'Set the transposition in semitones. A positive value raises the pitch; a negative value lowers it. Zero means no transposition.'],
];

const noise: Topic[] = [
  ['Capture profile', 'Select a passage in the waveform that contains only the noise (hiss, hum), open Z-Denoiser and click Capture profile. The profile stays remembered when you close the window: then select the area to clean and reopen the effect.'],
  ['Recapture profile', 'Replace the remembered profile with the one from the currently selected area.'],
  ['Attenuation', 'Choose the noise reduction in dB, from 0 to 36. Raise it gradually; too much reduction can alter the useful signal. This fader appears when a profile is remembered and starts at 0 dB.'],
  ['No profile', 'As long as no profile is remembered, attenuation is hidden and Apply stays grayed out: Z-Denoiser no longer estimates the noise from the processed area.'],
  ['Constant noise', 'Z-Denoiser handles steady noise. It is less suited to noise that changes over time.'],
];

const chorus: Topic[] = [
  ['Rate', 'Set in hertz the speed of the oscillator that varies the copies’ delay. A low value gives slow movement; a high value an effect close to vibrato. With Tempo on, this setting is replaced by Time.'],
  ['Time', 'With Tempo on, choose the duration of one oscillator cycle from the 18 musical divisions, the same as Z-Delay (triplet, straight, dotted, from 1/32 to 1/1).'],
  ['Tempo', 'Sync the oscillator to the BPM already detected. First detect the tempo in Audio ToolZ (Tools or Ctrl+B): the button stays grayed out without a BPM. This control does not start any analysis.'],
  ['Depth', 'Set the amplitude of the delay variation, from 0 to 100%. At 0%, the delay does not move; a high value gives a more pronounced effect.'],
  ['Delay', 'Set in milliseconds the average delay of the copies, from 5 to 30 ms. A short delay gives a subtle thickening; a long delay, a more audible effect.'],
  ['Voices', 'Choose the number of copies, from 1 to 4. Each copy is offset in the oscillator cycle for a wider result.'],
  ['Stereo width', 'Offset the oscillator between the left and right channels. At 0%, they are identical; at 100%, they are in opposition. No effect on a mono track.'],
  ['Mix', 'Blend the copies with the original sound. At 0%, you hear the original; at 100%, only the copies. The effect opens at 0%: Apply becomes active after your first adjustment.'],
  ['Oscillator diagram', 'The drawing shows two cycles of the oscillator. The text below gives the delay range covered and the speed in hertz.'],
];

const flanger: Topic[] = [
  ['Rate', 'Set in hertz the sweep speed of the effect. A low value gives a slow, wide sweep; a high value a more vibrant effect. With Tempo on, this setting is replaced by Time.'],
  ['Time', 'With Tempo on, choose the duration of one sweep cycle from the 18 musical divisions, the same as Z-Delay (triplet, straight, dotted, from 1/32 to 1/1).'],
  ['Tempo', 'Sync the sweep to the BPM already detected. First detect the tempo in Audio ToolZ (Tools or Ctrl+B): the button stays grayed out without a BPM. This control does not start any analysis.'],
  ['Depth', 'Set the extent of the delay sweep, from 0 to 100%. At 100%, the delay varies from zero up to twice the center Delay.'],
  ['Delay', 'Set in milliseconds the center delay, from 0.1 to 10 ms. A short delay gives a metallic sound; a longer delay, a more hollow effect.'],
  ['Feedback', 'Send part of the delayed signal back to the input, from −95% to +95%. A positive value emphasizes resonances; a negative value gives a different, more hollow timbre. At 0%, the effect is gentle.'],
  ['Through-zero', 'Off by default. When on, the original sound itself is delayed by the center Delay: the sweep passes on both sides of the original sound, giving the characteristic jet effect of tape flangers. The processed area is then shifted by this delay.'],
  ['Stereo width', 'Offset the sweep between the left and right channels. At 0%, they are identical; at 100%, they are in opposition. No effect on a mono track.'],
  ['Mix', 'Blend the swept signal with the original sound. At 0%, you hear the original; at 50%, both equally for a pronounced comb effect. The effect opens at 0%: Apply becomes active after your first adjustment.'],
  ['Oscillator diagram', 'The drawing shows two cycles of the sweep. The text below gives the delay range covered and the speed in hertz.'],
];

const popClick: Topic[] = [
  ['What is this tool for?', 'Repair clicks and pops caused by dust and scratches on a vinyl record. Pop/Click detects each defect, then rebuilds the missing sound from what surrounds it.'],
  ['Selection required', 'Select on the waveform the portion that contains spikes, from 0.1 s to 60 s. The Pop/Click button stays grayed out without a selection.'],
  ['Cleaning levels', 'Choose a level: Gentle (2000%), Standard (1000%), Sensitive (700%), Strong (500%) or Very strong (300%). Start with Standard, then move to a more sensitive level only if clicks remain audible. Below 500%, keep selections short: dry sounds, like a drumstick hit, may be affected.'],
  ['Tolerance', 'Fine-tune the threshold, from 100% to 5000%. A high value only catches very abrupt changes; a low value detects more defects.'],
  ['Maximum size', 'Choose the maximum duration of a repaired defect, from 1 to 20 ms. A longer defect is considered music and left intact.'],
  ['Red markers', 'The drawing shows your selection in purple and each detected click as a red line. The green line follows playback.'],
  ['Before Z-Denoiser', 'Repair the clicks first, then capture the noise profile: clicks in the profile would degrade noise reduction.'],
  ['Limits', 'Pop/Click detects abrupt defects. Continuous hiss is handled with Z-Denoiser. Always listen to the result before confirming.'],
];

const stereo: Topic[] = [
  ['Mid / Side spectrum and crossovers', 'Inspect center (top) and side (bottom) energy across four frequency bands. Drag the three crossover handles (120 Hz, 1.0 kHz, 5.0 kHz by default) to split Lows, Low Mids, High Mids and Highs. Double-click a handle to reset it.'],
  ['Width faders (−100% to +100%)', 'Adjust stereo width independently for each band. At −100%, the band collapses to pure mono (ideal for tightening lows). At 0%, the stereo image is unchanged. Toward +100%, side energy expands.'],
  ['Link Bands', 'Move all four band width faders together while preserving their relative offsets.'],
  ['Stereoize and Amount', 'Generate natural, 100% mono-compatible stereo width even on narrow or mono tracks. Amount scales the effect from 0 to 100%.'],
  ['Mode I and Delay', 'Classic micro-delay decorrelation controlled by the Delay knob (0.5 to 20.0 ms) for spacious stereo width.'],
  ['Mode II', 'Modern all-pass decorrelation with no comb filtering, staying completely transparent when summed to mono.'],
  ['Polar vectorscope and correlation', 'Monitor L / M / R balance and stereo phase in real time. Click the button beneath the vectorscope to cycle between Polar Level, Polar Sample and Lissajous. The vertical meter and trace turn red when out-of-phase energy appears.'],
];

const transient: Topic[] = [
  ['Attack (−100% to +100%)', 'Boost or soften the initial impact of each transient (kick click, snare crack, string pluck). Positive values add punch; negative values smooth sharp hits.'],
  ['Pump (−100% to +100%)', 'Carve a brief dip (positive) or lift (negative) directly behind each transient. Positive Pump makes hits pop out without raising peak level.'],
  ['Sustain (−100% to +100%)', 'Expand or tighten the body and tail following the attack. Positive values bring out room and resonance; negative values shorten and tighten decay.'],
  ['Speed (10% to 200%)', 'Control how fast and tightly transients are detected. Higher speeds lock onto snappy percussion; lower speeds produce smoother envelope curves.'],
  ['Clip (0 dBFS ceiling)', 'Enable the 0 dBFS safety clipper to prevent digital overs when boosting Attack or Sustain aggressively.'],
  ['Output and Mix', 'Trim output gain (−12 to +12 dB) for level-matched comparison and blend parallel processing with Mix (0 to 100%).'],
  ['Gain scope', 'The grey silhouette shows the dry input, green/orange shows the shaped output, and the central line displays dynamic gain shaping in dB.'],
];

const deesser: Topic[] = [
  ['Frequency Range', 'Select the target band from four focused ranges: Low-Hi (1–4 kHz), Mid-Hi (2–4 kHz), High (5–10 kHz, ideal for vocal sibilance) and Hi-End (5–20 kHz, for cymbals and air).'],
  ['Processing (0 to 100%)', 'The large central dial sets de-essing sensitivity. At 0%, audio stays untouched; raise it until the gain-reduction meter triggers strictly on harsh peaks.'],
  ['Intensity (0 to 100%)', 'Set the attenuation strength once a peak crosses the threshold: lower for gentle smoothing, higher for firmer control.'],
  ['Sharpness (0 to 100%)', 'Adjust the compression knee and attack speed. Lower values yield a silky gradual response; higher values catch razor-sharp spikes instantly.'],
  ['Listen Mode (Normal, Filter, Diff)', 'Filter solos the target frequency band so you can pinpoint sibilance. Diff solos only the removed harshness to verify vocal tone stays intact. Apply always commits the full normal mix.'],
  ['Mix and gain reduction', 'Mix blends phase-coherent parallel processing. The monitor highlights the active band and traces real-time gain reduction in dB.'],
];

const reviver: Topic[] = [
  ['Input (0 to 100%)', 'Adjust gain-compensated analog saturation to add body, weight and warm harmonics without overloading output level.'],
  ['Shape (0 to 100%)', 'Apply dynamic tonal contouring: tightens sub/low weight, clears muddy low-mids and opens upper presence smoothly.'],
  ['Life (0 to 100%)', 'Restore micro-transients and excite upper harmonics to bring dull, compressed tracks forward with crisp punch and air.'],
  ['Mix and Output', 'Mix blends parallel revitalized audio with the original (0 to 100%). Output trims final gain (−12 to +12 dB) with a smooth safety ceiling.'],
  ['4x OS (4× Oversampling)', 'Engage 4× oversampling on nonlinear stages for smooth, aliasing-free highs.'],
  ['Clarification waveform frame', 'Compare the muted original waveform behind against the bright, illuminated revived waveform as clarity increases.'],
];

const multiband: Topic[] = [
  ['Band organization (3B, 4B, 5B)', 'Choose 3, 4 or 5 bands at the top right: 3B provides Low, Mid and High; 4B provides Low, L-Mid, H-Mid and High; 5B adds Sub. Click a band button on the left (or scroll with the mouse wheel) to edit it. Set crossover frequencies F1 to F4 using the Crossover & Master knobs or by dragging the white vertical bars directly inside the BANDS view. Double-click any F1–F4 knob to restore its factory default frequency.'],
  ['Transfer curve, Envelope and LMH', 'The left graph displays the input (IN) to output (OUT) transfer curve around the 1:1 unity diagonal. Drag nodes to shape threshold and downward or upward compression, drag a segment’s midpoint handle to bend its tension, and double-click or right-click to add or remove points. Use Copy, Paste and 1:1 to manage curves, FRZ to lock points and SNP to snap to dB steps. The ENVELOPE card controls ATT (attack), REL (primary release), SUSTAIN (hold), REL 2 (secondary release), PEAK/RMS and RMS WIN. The LMH card controls DELAY (0–10 ms lookahead) and LMH MIX (parallel band blend before MASTER).'],
  ['Per-band controls', 'Each band has independent PRE and POST gain (±12 dB), phase-aligned parallel BAND MIX (0–100%), M/S STEREO width (−100% mono to +100% wide), SAT saturation (click the badge to cycle OFF, SOFT or HARD) with THRES, and UPFLOOR (−72 to −36 dB floor that prevents upward compression from boosting noise). Use ON, COMP OFF (bypasses dynamics while keeping gain/sat/stereo), MUTED, OFF (band bypass) and SOLO (automatically neutralized on export). The monitor shows live IN, OUT, GR and toggleable LEVEL, GAIN and ALL traces.'],
  ['MASTER stage and 4x True Peak', 'After band recombination, the MASTER stage applies its own transfer curve, saturation, MASTER post-gain and 4x True Peak protector (TP 4x) set by CEILING (−12 to 0 dBTP). In the monitor HUD, TP displays the real measured 4x True Peak output level (2 s peak hold, click to reset), CEIL shows the configured ceiling target, and TP GR shows the actual True Peak gain reduction. Use STD / HQ and 2x Sat. Oversampling (⚙ menu) to control anti-aliasing precision.'],
  ['Standalone mode and Z-Mastering', 'In standalone Audio ToolZ mode, the green/red power switch at bottom-right toggles the effect clicklessly, GLOBAL blends overall Wet/Dry, and Apply renders the selection with exact latency compensation. When inserted inside Z-Mastering, the Z-Mastering slot Mix fader is the single source of truth for external Wet/Dry: the internal GLOBAL knob is intentionally disabled ("Controlled by Slot Mix") to prevent double Wet/Dry processing.'],
  ['Factory and user presets', 'The top-left preset selector includes 45 factory presets organized by category (Neutral, Mastering, Musical styles, Technical), strictly protected against editing or deletion. Click Save to store your own settings as a user preset. When a user preset is selected, discreet Rename and Delete buttons appear so you can manage your library without affecting factory presets.'],
];

const entries: Record<string, Topic[]> = { multiband, delay, eq, dynamics, fade, pitch, noise, chorus, flanger, stereo, transient, deesser, reviver };

const zone: Topic = ['Processed area', 'With a non-empty selection, you process that area. With no selection, these effects target the entire document. Check the area before clicking Apply.'];
const gestures: Topic = ['Adjustment gestures', 'Double-click a knob, fader, point or selector: back to its original value. Shift while dragging, with the wheel or with the arrow keys: fine adjustment, about ten times more precise. Mouse wheel on most knobs and faders: step-by-step adjustment. Ctrl while dragging an equalizer point or a Z-Limit/Comp line: snapping. Alt while dragging an equalizer point: axis lock.'];
const live: Topic = ['Live preview', 'While playing in the window, your settings are heard in real time. The effect power switch compares processed and original sound at equal level. Apply writes the result into the document (Edit then Undo takes it back); Cancel or Close discards the current settings.'];

const richIntro: Record<string, string> = {
  multiband: 'Full multiband dynamics processor: unlike a single-band compressor that reacts to the whole mix at once (for instance a loud kick pumping the highs), Z-Multiband Monster splits audio into 3, 4 or 5 flat-recombining frequency bands (LR4 24 dB/oct), shapes each band with its own multipoint transfer curve, and sums them into an independent MASTER stage with 4x True Peak protection.',
  reverb: 'Places the sound in a space: tight early reflections that convey room size, then a diffuse tail that fades out. Useful to blend a dry voice, add air to a percussion hit or build an ambience. Set the Direct / Reflections / Reverb mix in preview, and keep reverb subtle on speech.',
  delay: 'Repeats the sound as echoes locked to the tempo. Useful to give a voice space without drowning the lyrics, for a lead, or for a rhythmic effect. Detect the BPM first (Tools or Ctrl+B) so musical divisions are accurate.',
  eq: 'Rebalances the spectrum with seven parametric bands: bell, shelves, low-cut and high-cut. Useful to remove rumble, clear up a voice, soften harsh highs or make room between instruments. Prefer small moves of 1 to 4 dB.',
  dynamics: 'Controls level differences. LIMIT pins peaks under a ceiling to gain loudness without clipping; COMP narrows the gap between quiet and loud passages for a steadier result (voice, podcast, mix). Both show gain reduction live.',
  fade: 'Raises (In) or lowers (Out) the level across the processed area to avoid abrupt starts and ends, or to join two passages without a click. Choose the curve shape for the feel you want.',
  pitch: 'Changes playback speed and pitch, together or separately depending on the window settings. Useful to fix a voice that is slightly too low or high, match a sample to a key, or slow a passage down to study it.',
  noise: 'Attenuates constant noise (hiss, hum, fan) from a profile captured on a passage that contains only that noise. Useful to clean a voice or field recording before editing.',
  chorus: 'Layers slightly delayed copies whose delay oscillates, thickening and widening the sound. Useful on backing vocals, guitars, pads or synth bass. The more Depth and Voices, the more pronounced the effect.',
  flanger: 'Mixes the sound with a copy whose very short delay is swept, creating a moving, jet-like comb effect. Useful on guitars, drums, synths and transitions. Feedback strengthens the resonances.',
  stereo: 'Adjusts stereo width separately on four frequency bands. Useful to center the bass, widen the highs of a mix, or give a mono source width with Stereoize while keeping mono compatibility. Watch the correlation meter.',
  transient: 'Shapes the attack, pump and sustain of transients. Useful to add punch to drums, dry out a room that is too present, soften harsh attacks or revive an instrument flattened by compression.',
  deesser: 'Attenuates sibilance (S, Sh, T) and harsh highs of a voice, reducing only the targeted band when it exceeds the threshold. Useful after compression or EQ has emphasized the S sounds. Adjust in small steps to avoid a lisp.',
  reviver: 'Lifts dull or muffled audio by combining gain-compensated harmonic warmth, dynamic low-mid clearing, micro-transient recovery and top-end air. Great on older mixes, stems or dull busses.',
  mastering: 'Full mastering console applied to the entire track. First set input gain, L/R trims and Stereo/Mono width (Stereo to the left, neutral in the center, Mono to the right), then stack effects in the hierarchical rack with individual Mix knobs and instant A/B comparison.',
};

const extras: Record<string, Topic[]> = {
  reverb: [
    ['Starting values', 'Spoken voice: medium Size, Decay 0.8 to 1.5 s, Pre-delay 20 to 40 ms, Reverb 10 to 20%, Low-cut around 200 Hz. Drums: Decay 1 to 2 s with more Reflections. Wide ambience: Decay 3 s and up, High damping lowered.'],
    ['Common pitfalls', 'Too much reverb blurs speech; a short Pre-delay brings it closer to the listener, a long one separates it. A very long tail on a dense track piles onto other elements: cut the reverb lows to keep the mix clean.'],
  ],
  delay: [
    ['Starting values', 'Voice: Time 1/4 or dotted 1/8, Repeats 2 to 3, Effect volume 10 to 20%. Lead or guitar: dotted 1/8 with Ping-pong. Pronounced rhythmic echo: Repeats 6 or more, Volume 30%.'],
    ['Common pitfalls', 'Too many or too loud repeats clutter the mix and mask the following words. Without a detected BPM, musical divisions will not match the track.'],
    live,
  ],
  eq: [
    ['Use cases', 'Voice: low-cut around 80 to 100 Hz to remove rumble, a slight dip around 250 to 400 Hz against boxiness, a high shelf near 10 kHz for air. Drums: kick body around 60 to 100 Hz, snare crack around 3 to 5 kHz. Mix: carve out a little of one instrument to make room for another.'],
    ['Starting values', 'Start with Q of 1 for a wide, natural move, and Q of 4 to 8 to hunt a precise resonance. Find a resonance by boosting a narrow band strongly, sweep the frequency, then cut where it hurts.'],
    ['Common pitfalls', 'Big boosts raise the level and may clip: compensate with a negative gain elsewhere. Cutting is often better than boosting. Always compare with the power switch to judge at equal level.'],
    live,
  ],
  dynamics: [
    ['Starting values', 'Limiter: Ceiling −1 dBFS, Gain to approach the desired loudness without gain reduction exceeding 3 to 6 dB. Voice compressor: Threshold −20 dB, Ratio 3:1 to 4:1, Attack 10 to 30 ms, Release 80 to 150 ms, medium Knee.'],
    ['Use cases', 'Podcast or voice: gentle compression for a steady level, then a final limiter. Drums: slow attack to keep the snap. Full mix: limiter as the last link, with headroom under 0 dBFS.'],
    ['Common pitfalls', 'A very short attack squashes transients and flattens the sound; too short a release causes pumping. An over-driven limiter distorts. LIMIT mode does not guarantee true peak: keep headroom before exporting to a compressed format.'],
    live,
  ],
  fade: [
    ['Starting values', 'For a natural music fade, try S-curve or Exponential over 2 to 5 s. For a voice, a short Linear fade is enough to remove a click. Select exactly the area that should rise or fall.'],
    ['Common pitfalls', 'The fade spans the whole processed area: with no selection it covers the entire document. Choose In or Out, otherwise Apply stays disabled.'],
    live,
  ],
  pitch: [
    ['Starting values', 'Voice correction: ±1 to ±2 semitones stay natural. Beyond 4 semitones the timbre turns artificial. To slow a passage down for study, a speed of 0.5× to 0.8× stays intelligible.'],
    ['Common pitfalls', 'Changing the speed changes the passage length: check the selection after applying. Strong transpositions create artifacts on consonants and transients.'],
    live,
  ],
  noise: [
    ['Starting values', 'Capture 1 to 2 s of pure noise, with no voice or breathing. Start with an Attenuation of 6 to 12 dB and raise it gradually. Beyond 20 dB, artifacts (metallic voice, watery effect) become likely.'],
    ['Use cases', 'Podcast voice with mic hiss, field recording with hum, digitized old tape. For clicks, use Pop/Click first, before capturing the profile.'],
    ['Common pitfalls', 'A profile that contains a little useful signal will destroy it when applied. Varying noise (passing car, wind) is not handled well. Listen to the result and compare with the original using the power switch.'],
    live,
  ],
  chorus: [
    ['Starting values', 'Subtle thickening: Rate 0.5 Hz, Depth 30%, Delay 15 ms, Voices 2, Width 50%, Mix 25%. Wide pad effect: Voices 4, Depth 60%, Mix 40%. Slow, dreamy effect: Rate 0.2 Hz.'],
    ['Common pitfalls', 'A high Mix on a voice makes it distant or unstable. On a mono track, Stereo width has no effect. Check mono compatibility: copies in opposition can hollow the sound.'],
    live,
  ],
  flanger: [
    ['Starting values', 'Classic flanger: Rate 0.3 Hz, Depth 70%, Delay 2 ms, Feedback 50%, Mix 50%. Subtle effect: Feedback 0 to 20%, Mix 25%. Tape jet: enable Through-zero.'],
    ['Common pitfalls', 'High feedback creates sharp resonances and a rising level: watch the peaks. A 50% Mix gives a very strong comb effect that sounds artificial on speech.'],
    live,
  ],
  stereo: [
    ['Starting values', 'Mix to widen: Lows −100% (mono), Mids 0 to +20%, Upper mids +20 to +40%, Highs +30 to +60%. Mono source: enable Stereoize with Amount 30 to 50%.'],
    ['Common pitfalls', 'Excessive width hollows the sound in mono (phone, Bluetooth speaker): listen in mono before confirming and keep the correlation meter positive. Bass should stay centered for a solid mix.'],
    live,
  ],
  transient: [
    ['Starting values', 'Drums: Attack +30 to +50%, Sustain −10 to −30%. Room too present: negative Sustain. Harsh acoustic guitar: Attack −30%. Keep Mix at 100% except for parallel processing.'],
    ['Common pitfalls', 'A strong positive attack raises peaks: keep Clip on or lower Output. A very negative Sustain cuts the end of notes. On a full mix the settings act on everything; prefer isolated tracks.'],
    live,
  ],
  deesser: [
    ['Starting values', 'Male voice: Mid-Hi or High band. Female or whispered voice: High. Cymbals or air: Hi-End. Start with Processing near 30%, Intensity 50%, then raise until gain reduction reacts only on the S sounds.'],
    ['Recommended method', 'Switch to Filter mode to find the right band, then to Diff to hear what is removed: if you hear consonants or vowels, reduce the processing. Return to Normal before confirming.'],
    ['Common pitfalls', 'Excessive processing causes a lisp. S sounds still strong after a compressor are better fixed by de-essing before the compression.'],
    live,
  ],
  reviver: [
    ['Starting values', 'Muffled track: Input ~35%, Shape ~55%, Life ~55%, 4x OS active. Full mix: keep Shape and Life around 25 to 45% for balanced clarity.'],
    ['Common pitfalls', 'Pushing Shape and Life to 100% on an already bright mix can sound harsh: reduce Mix or engage 4x OS for smoother highs.'],
    live,
  ],
  mastering: [
    ['Audio track (L/R & Width)', 'The fader sets input gain (−∞ to +12 dB). The L and R knobs balance each channel (±12 dB). The Width knob is neutral at center: left widens stereo, right narrows smoothly toward mono.'],
    ['Hierarchical effects rack', 'Click a slot or the green + button to add or remove an effect. Top-to-bottom order is hierarchical: drag the ☰ handle to reorder the chain. Each slot has its own green power toggle and Mix knob (%).'],
    ['Master, Peak Hold & A/B', 'The Master L/R meters display a Peak Hold bar alongside BS.1770 readings (Integrated LUFS, Short-term, LRA, Peak). The green toggle at the bottom compares dry and mastered audio instantaneously.'],
    live,
  ],
  multiband: [
    ['Practical mastering tips', 'Start from a preset close to your genre or from Neutral in 3B. Aim for gentle gain reduction (1 to 3 dB per band) to add density without squashing dynamics. Tighten STEREO slightly on lows (−15 to −40%) for a focused foundation, and widen highs gently (+10 to +20%).'],
    ['Preserving dynamics and avoiding clipping', 'Keep ATT between 10 and 30 ms on lows and mids so transients stay punchy. Enable TP 4x with CEILING at −0.3 dBTP (or −1.0 dBTP for streaming) and keep TP GR moderate for clean, open loudness.'],
    live,
  ],
};

const popExtras: Topic[] = [
  ['Starting values', 'Noisy vinyl: Standard with Maximum size 5 to 10 ms. Fine crackle: Sensitive. Large isolated defects: Maximum size 15 to 20 ms with Gentle so as not to touch the music.'],
  ['Preview and confirmation', 'Listen to the selection before confirming. Apply replaces the detected defects in the document; Edit then Undo takes it back. With no selection, the Pop/Click button stays disabled.'],
  ['Common pitfalls', 'Too strong a level may take dry attacks (snare, finger snaps) for clicks: shorten the selection or lower the sensitivity. A very long selection slows the calculation.'],
];

const ripperEn: Topic[] = [
  ['What is Z-Ripper?', 'Rips Audio CDs bit-accurately to WAV (16/24/32-bit), lossless FLAC, MP3 (128 to 320 kbps with ID3v2 tags) or OGG, generates a standard .cue sheet, and fetches album metadata and HD covers.'],
  ['Reading a physical CD', 'Insert an Audio CD into your Windows CD/DVD drive and click Refresh. Direct optical drive access works in the Windows desktop app (.exe) and computes the MusicBrainz DiscID automatically.'],
  ['Automatic tagging', 'Click Auto DiscID (MusicBrainz) to identify the exact CD pressing, or search Apple Music (free, no token needed, with HD covers) or Discogs (optional free personal token).'],
  ['HD Covers & PC import', 'Click HD Covers below the cover art box to browse and apply 1200×1200 covers right inside Z-Ripper with zero trackers, or click Import from PC to pick a local image.'],
  ['.cue sheet & export', 'Choose Separate track files or Single album image + .cue, pick your format and quality at the bottom, then click Rip Audio CD. Enable Open in Audio ToolZ to load the ripped audio straight into the editor.'],
  ['Privacy & Internet', 'Internet access is used solely when you request music tags or album covers (MusicBrainz, Apple Music, or Discogs). No personal data, audio, or telemetry is ever collected or sent to any server.'],
];

const EN_PACK: EffectHelpPack = {
  introLabel,
  introDefault,
  intro,
  richIntro,
  entries,
  extras,
  reverb,
  popClick,
  popExtras,
  ripper: ripperEn,
  zone,
  gestures,
};

export function getEffectHelpEn(title: string): { title: string; topics: Topic[] } {
  return buildEffectHelp(EN_PACK, title);
}
