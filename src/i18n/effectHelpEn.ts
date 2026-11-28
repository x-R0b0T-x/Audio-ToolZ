type Topic = [string, string];

export const helpUi = {
  fr: { trigger: 'Mes conseils pour cet effet', offer: 'Besoin d’aide ?', close: 'Fermer l’aide', prof: 'Je vous accompagne dans les réglages', region: 'Mes explications sur cet effet', fallback: 'Effet' },
  en: { trigger: 'My tips for this effect', offer: 'Need help?', close: 'Close help', prof: 'I’m here to help you with the settings', region: 'My explanations for this effect', fallback: 'Effect' },
};

const normalize = (v: string) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const kindOf = (n: string) =>
  /clic|click/.test(n) ? 'popclick'
  : n.includes('reverb') ? 'reverb'
  : n.includes('chorus') ? 'chorus'
  : n.includes('flanger') ? 'flanger'
  : n.includes('delay') ? 'delay'
  : /egaliseur|equali[sz]er/.test(n) ? 'eq'
  : /limit|compress/.test(n) ? 'dynamics'
  : /fondu|fade/.test(n) ? 'fade'
  : /pitch|vitesse|hauteur|speed/.test(n) ? 'pitch'
  : /bruit|denoiser|noise/.test(n) ? 'noise'
  : '';

const introLabel = 'What is this effect for?';
const intro: Record<string, string> = {
  reverb: 'Add a sense of space with early reflections and a tail. Set the Direct / Reflections / Reverb mix in preview.',
  delay: 'Add rhythmic echoes and choose their placement. Detect the BPM before enabling musical repeats.',
  eq: 'Balance the sound with seven bands to boost or attenuate the useful areas.',
  dynamics: 'Control dynamics and peaks. Choose LIMIT for the ceiling or COMP for adjustable compression.',
  fade: 'Soften the start or end of the area with a fade.',
  pitch: 'Change the speed or pitch of the passage, then check the result before confirming.',
  noise: 'Attenuate constant noise from a captured profile and listen for possible artifacts.',
  chorus: 'Thicken a sound with slightly offset copies whose delay varies. Ideal on a voice, a guitar or a pad.',
  flanger: 'Sweep a very short delay to create a moving comb effect. Set the feedback to emphasize resonances.',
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
  ['BPM detection', 'Analyze the track to get a tempo usable by the delay’s musical times. This analysis does not change your audio.'],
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

const entries: Record<string, Topic[]> = { delay, eq, dynamics, fade, pitch, noise, chorus, flanger };

const zone: Topic = ['Processed area', 'With a non-empty selection, you process that area. With no selection, these effects target the entire document. Check the area before clicking Apply.'];
const gestures: Topic = ['Adjustment gestures', 'Double-click a knob, fader, point or selector: back to its original value. Shift while dragging, with the wheel or with the arrow keys: fine adjustment, about ten times more precise. Mouse wheel on most knobs and faders: step-by-step adjustment. Ctrl while dragging an equalizer point or a Z-Limit/Comp line: snapping. Alt while dragging an equalizer point: axis lock.'];
const catalog: Topic = ['All effects', 'Z-Chorus: thickens the sound with slightly offset, modulated copies. Z-Delay: tempo-synced echoes. Z-Denoiser: attenuates constant noise from a captured profile. Z-Equalizer: seven bands of frequency correction. Z-Flanger: swept comb effect, with feedback and a Through-zero mode. Z-Fades: fade in or fade out. Z-Limit/Comp: limiter and compressor. Z-Pitcher: independent speed and pitch. Z-Reverb: space and reverberation. All open from the Effects menu, sorted alphabetically.'];

export function getEffectHelpEn(title: string): { title: string; topics: Topic[] } {
  const kind = kindOf(normalize(title));
  const copy = (list: Topic[]): Topic[] => list.map(([a, b]) => [a, b]);
  if (kind === 'popclick') return { title, topics: copy([...popClick, gestures, catalog]) };
  if (kind === 'reverb') return { title, topics: copy([[introLabel, intro.reverb], ...reverb, zone, gestures, catalog]) };
  return { title, topics: copy([[introLabel, intro[kind] ?? introDefault], ...(entries[kind] ?? []), zone, gestures, catalog]) };
}
