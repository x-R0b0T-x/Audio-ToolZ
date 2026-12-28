import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/engine';
import { readHeaderTempo } from '../utils/finalUi';
import { useGpuBloom } from '../utils/gpuBloom';
import { useThemedZonyxSrc } from '../utils/themedZonyx';
import zonyxOfficialHeadUrl from '../medias/zonyx-head-official.webp?url';
import zonyxZenHeadUrl from '../medias/zonyx-head-vibe.webp?url';
import zonyxTekMidUrl from '../medias/zonyx-head-tek.webp?url';
import zonyxTorsoCalmUrl from '../medias/zonyx-torso-calm.webp?url';
import zonyxTorsoShouldersUrl from '../medias/zonyx-torso-shoulders.webp?url';
import zonyxUpperArmUrl from '../medias/zonyx-upper-arm.webp?url';
import zonyxArmRaiseUrl from '../medias/zonyx-arm-raise.webp?url';

interface ControlZonyxVibeProps {
  isPlaying: boolean;
  speedRatio?: number;
  detectedBpm?: number;
}

const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

// O(log N) zero-allocation phase mapper locked 1:1 to exact detected kick/beat samples
// Works identically for BOTH Global BPM mode and Adaptive Kick Detection mode (including breakdowns/gaps)!
const computeExactBeatPhase = (
  sample: number,
  targets: number[] | undefined,
  targetBeats: number[] | undefined,
  origin: number,
  periodSamples: number
): number => {
  if (!targets || targets.length < 2) {
    return (sample - origin) / periodSamples;
  }
  const n = targets.length;
  if (sample <= targets[0]) {
    const b0 = targetBeats ? targetBeats[0] : 0;
    return b0 + (sample - targets[0]) / periodSamples;
  }
  if (sample >= targets[n - 1]) {
    const bLast = targetBeats ? targetBeats[n - 1] : n - 1;
    return bLast + (sample - targets[n - 1]) / periodSamples;
  }
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (targets[mid] <= sample) lo = mid;
    else hi = mid;
  }
  const span = Math.max(1, targets[hi] - targets[lo]);
  const bLo = targetBeats ? targetBeats[lo] : lo;
  const bHi = targetBeats ? targetBeats[hi] : hi;
  return bLo + ((sample - targets[lo]) / span) * (bHi - bLo);
};

// Continuous thermal ring gradient:
// 0.00 Green (calme) -> 0.36 Yellow (bonne ambiance) -> 0.68 Orange (ca chauffe) -> 0.94+ Red (ca pete !!)
const heatColorInto = (heat: number, out: [number, number, number]) => {
  const h = clamp01(heat);
  let r0: number, g0: number, b0: number, r1: number, g1: number, b1: number, t: number;
  if (h < 0.36) {
    t = h / 0.36;
    r0 = 77; g0 = 255; b0 = 94;
    r1 = 255; g1 = 230; b1 = 0;
  } else if (h < 0.68) {
    t = (h - 0.36) / 0.32;
    r0 = 255; g0 = 230; b0 = 0;
    r1 = 255; g1 = 122; b1 = 0;
  } else {
    t = clamp01((h - 0.68) / 0.26);
    r0 = 255; g0 = 122; b0 = 0;
    r1 = 255; g1 = 26; b1 = 26;
  }
  out[0] = Math.round(r0 + (r1 - r0) * t);
  out[1] = Math.round(g0 + (g1 - g0) * t);
  out[2] = Math.round(b0 + (b1 - b0) * t);
};

export const ControlZonyxVibe: React.FC<ControlZonyxVibeProps> = ({
  isPlaying,
  speedRatio = 1,
  detectedBpm = 0,
}) => {
  const torsoWrapRef = useRef<HTMLDivElement | null>(null);
  const torsoCalmImgRef = useRef<HTMLImageElement | null>(null);
  const torsoShouldersImgRef = useRef<HTMLImageElement | null>(null);
  const headWrapRef = useRef<HTMLDivElement | null>(null);
  const headOfficialImgRef = useRef<HTMLImageElement | null>(null);
  const headZenImgRef = useRef<HTMLImageElement | null>(null);
  const headFierceImgRef = useRef<HTMLImageElement | null>(null);
  const ringRef = useRef<SVGCircleElement | null>(null);

  // Hierarchical Forward-Kinematics (FK) articulated arm joints:
  // Shoulder -> Upper Arm (biceps) -> Elbow -> Forearm + Fist
  const leftShoulderRef = useRef<HTMLDivElement | null>(null);
  const leftElbowRef = useRef<HTMLDivElement | null>(null);
  const rightShoulderRef = useRef<HTMLDivElement | null>(null);
  const rightElbowRef = useRef<HTMLDivElement | null>(null);

  const { active: gpuActive } = useGpuBloom();
  const speedRef = useRef(speedRatio);
  speedRef.current = speedRatio;
  const bpmPropRef = useRef(detectedBpm);
  bpmPropRef.current = detectedBpm;

  useEffect(() => {
    if (!(detectedBpm > 0) || !gpuActive) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    let last = performance.now();

    // Zero-lag kinematic state
    let curAngle = 0;
    let curPitch = 0;
    let curTx = 0;
    let curTy = 0;
    let curScale = 1;
    let playWeight = 0;
    let fallbackPhase = 0;

    // Audio-reactive musical energy telemetry (0..1)
    let smoothVibe = 0;
    let smoothSub = 0;
    let smoothPunch = 0;
    let smoothMelody = 0;
    let smoothGrit = 0;
    let smoothRms = 0;
    let smoothEnergy = 0;
    let smoothKickPresence = 0;
    let smoothArmLift = 0;
    let curPunch = 0;
    let dropFlash = 0;
    let wasLowKick = true;

    const rgbBuf: [number, number, number] = [77, 255, 94];

    // Occasional euphoric hands-in-the-air moment on big drops
    let cheerCooldown = 6.5 + Math.random() * 6.5;
    let cheerElapsed = -1;
    const CHEER_DURATION = 1.65;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const animDisabled =
        reduced.matches || document.documentElement.getAttribute('data-zonyx-anim') === 'off';
      const playing = isPlaying && audioEngine.isPlaying && !document.hidden && !animDisabled;

      let targetAngle = 0;
      let targetPitch = 0;
      let targetTx = 0;
      let targetTy = 0;
      let targetScale = 1;
      let glowIntensity = 0;
      let targetPunch = 0;
      let cheerEnv = 0;
      let faceMode: 'official' | 'zen' | 'fierce' = 'official';
      let armStyle: 'none' | 'groove' | 'drop' = 'none';
      let grooveWave = 0;

      if (playing) {
        const tempo = readHeaderTempo();
        const baseBpm =
          bpmPropRef.current > 0
            ? bpmPropRef.current
            : tempo && tempo.bpm > 0
            ? tempo.bpm
            : 0;
        let beatPhase: number;
        const effectiveBpm = (baseBpm > 0 ? baseBpm : 118) * speedRef.current;

        if (baseBpm > 0) {
          const rate = tempo?.rate || audioEngine.getContextSampleRate() || 48000;
          const origin = tempo?.origin ?? 0;
          const periodSamples = (rate * 60) / baseBpm;
          beatPhase = computeExactBeatPhase(
            audioEngine.getAudibleSample(),
            tempo?.targets,
            tempo?.targetBeats,
            origin,
            periodSamples
          );
        } else {
          fallbackPhase += dt * (effectiveBpm / 60);
          beatPhase = fallbackPhase;
        }

        // Real-time 4-band audio energy analysis (zero allocations, 60 FPS)
        const meters = audioEngine.readLiveMeters();
        const rms = (meters.leftRms + meters.rightRms) * 0.5;
        const spec = audioEngine.readSpectrumSnapshot();
        const sr = audioEngine.getContextSampleRate() || 48000;
        const binHz = sr / Math.max(2, spec.length * 2);

        const subLo = Math.max(1, Math.floor(35 / binHz));
        const subHi = Math.min(spec.length - 1, Math.max(subLo + 1, Math.round(98 / binHz)));
        const punchLo = Math.min(spec.length - 1, subHi + 1);
        const punchHi = Math.min(spec.length - 1, Math.max(punchLo, Math.round(220 / binHz)));
        const melLo = Math.max(punchHi + 1, Math.floor(350 / binHz));
        const melHi = Math.min(spec.length - 1, Math.ceil(2400 / binHz));
        const gritLo = Math.max(melHi + 1, Math.floor(2400 / binHz));
        const gritHi = Math.min(spec.length - 1, Math.ceil(9000 / binHz));

        let subSum = 0;
        for (let i = subLo; i <= subHi; i++) subSum += spec[i];
        const subNow = subSum / (Math.max(1, subHi - subLo + 1) * 255);

        let punchSum = 0;
        for (let i = punchLo; i <= punchHi; i++) punchSum += spec[i];
        const punchNow = punchSum / (Math.max(1, punchHi - punchLo + 1) * 255);

        let melSum = 0;
        for (let i = melLo; i <= melHi; i++) melSum += spec[i];
        const melNow = melSum / (Math.max(1, melHi - melLo + 1) * 255);

        let gritSum = 0;
        for (let i = gritLo; i <= gritHi; i++) gritSum += spec[i];
        const gritNow = gritSum / (Math.max(1, gritHi - gritLo + 1) * 255);

        smoothSub += (subNow - smoothSub) * (1 - Math.exp(-dt * 9.0));
        smoothPunch += (punchNow - smoothPunch) * (1 - Math.exp(-dt * 8.0));
        smoothMelody += (melNow - smoothMelody) * (1 - Math.exp(-dt * 5.5));
        smoothGrit += (gritNow - smoothGrit) * (1 - Math.exp(-dt * 6.5));
        smoothRms += (rms - smoothRms) * (1 - Math.exp(-dt * 6.5));

        // Real kick presence (separates genuine kicks from ambient intros / vocals / breakdowns)
        const subDominance = smoothSub / (smoothMelody + 0.16);
        const rawKickPresence = clamp01(
          smoothstep(0.46, 0.80, smoothSub) * 0.44 +
          smoothstep(0.15, 0.39, smoothRms) * 0.30 +
          smoothstep(0.76, 1.36, subDominance) * 0.14 +
          smoothstep(0.42, 0.78, smoothPunch) * 0.12
        );
        smoothKickPresence += (rawKickPresence - smoothKickPresence) * (1 - Math.exp(-dt * (rawKickPresence > smoothKickPresence ? 5.8 : 2.8)));

        if (smoothKickPresence < 0.32) {
          wasLowKick = true;
        } else if (wasLowKick && smoothKickPresence > 0.64) {
          wasLowKick = false;
          dropFlash = 1.0;
        }
        dropFlash = Math.max(0, dropFlash - dt * 2.4);

        const rawEnergy = clamp01(
          smoothstep(0.06, 0.48, smoothRms) * 0.45 +
          smoothstep(0.32, 0.84, smoothSub) * 0.35 +
          smoothstep(0.28, 0.76, smoothGrit) * 0.20
        );
        smoothEnergy += (rawEnergy - smoothEnergy) * (1 - Math.exp(-dt * (rawEnergy > smoothEnergy ? 5.2 : 2.4)));

        const bpmScore = clamp01((effectiveBpm - 86) / 116);
        const kickActive = smoothstep(0.24, 0.56, smoothKickPresence);
        const fullDropVibe = clamp01(bpmScore * 0.48 + smoothEnergy * 0.52);
        const calmVibe = clamp01(0.08 + smoothEnergy * 0.18);
        const combinedVibe = calmVibe * (1 - kickActive) + fullDropVibe * kickActive;
        smoothVibe += (combinedVibe - smoothVibe) * (1 - Math.exp(-dt * (combinedVibe > smoothVibe ? 3.2 : 2.0)));

        // Euphoric hands-up rave moment on big drops
        if (cheerElapsed >= 0) {
          cheerElapsed += dt;
          if (cheerElapsed >= CHEER_DURATION || smoothKickPresence < 0.34) {
            cheerElapsed = -1;
            cheerCooldown = 7.5 + Math.random() * 8.5;
          } else {
            const p = cheerElapsed / CHEER_DURATION;
            cheerEnv = smoothstep(0, 0.22, p) * (1 - smoothstep(0.75, 1.0, p));
          }
        } else if (smoothVibe > 0.66 && smoothKickPresence > 0.60) {
          cheerCooldown -= dt * (smoothMelody > 0.62 && smoothRms > 0.28 ? 2.2 : 1.0);
          if (cheerCooldown <= 0) cheerElapsed = 0;
        }

        // Exact 1:1 Tempo/Kick-Locked Kinematics (ZERO phase lag!)
        // Even kick = RIGHT extreme (+1) right on the kick frame!
        // Odd kick  = LEFT extreme (-1) right on the kick frame!
        const beatFloor = Math.floor(beatPhase);
        const u = beatPhase - beatFloor;
        const sideSign = (beatFloor & 1) === 0 ? 1 : -1;
        const uShaped = Math.pow(u, 1.16);
        const sway = sideSign * Math.cos(Math.PI * uShaped);
        // Smooth C-infinity raised-cosine kick bell peaking cleanly at 1.0 right ON every kick (zero jerky cusp!)
        const kickHit = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * u), 2.4);

        // Musical personality:
        // - Calm / melodic / vocal without heavy kick -> Zen closed eyes admiring the music, gentle sway at tempo!
        // - Medium groove / buildup -> Smiling face + rhythmic alternating shoulder/elbow arm groove!
        // - Big drop -> Fired-up fierce face + deep fluid 60 FPS 3D headbanging + BOTH fists pumping UP IN THE AIR!
        // - "ALLEEEEEEEZ !!" -> Big joyful smile + BOTH arms soaring high in the sky!
        const intensity = smoothstep(0.12, 0.72, smoothVibe);
        const dropHard = smoothstep(0.50, 0.70, smoothVibe) * kickActive;
        const isZenMelody = kickActive < 0.35 && (smoothMelody > 0.30 || smoothRms > 0.08);
        if (cheerEnv > 0.2) faceMode = 'official';
        else if (dropHard > 0.45) faceMode = 'fierce';
        else if (isZenMelody) faceMode = 'zen';
        else faceMode = 'official';

        const bangWave = Math.cos(2 * Math.PI * u); // +1 right ON every kick, -1 halfway between kicks (100% C-infinity smooth 60 FPS!)
        grooveWave = sway;
        const angleAmp = 5.5 * (1 - kickActive) + (11.5 + 6.5 * intensity) * kickActive;
        const txAmp = 0.8 * (1 - kickActive) + (1.8 + 1.8 * intensity) * kickActive;
        const tyAmp = 0.8 * (1 - kickActive) + (2.0 + 2.4 * intensity) * kickActive;
        const nodPitch = -kickHit * (1.8 * (1 - kickActive) + (5.5 + 3.5 * intensity) * kickActive);
        const headbangPitch = -bangWave * (9.5 + 4.5 * intensity) * dropHard;

        targetAngle = sway * angleAmp;
        targetTx = sway * txAmp;
        targetTy = kickHit * tyAmp + bangWave * 2.6 * dropHard - cheerEnv * 2.2 + dropFlash * 1.8;
        targetPitch = Math.max(-14, Math.min(12, nodPitch * (1 - dropHard * 0.5) + headbangPitch + cheerEnv * 10 - dropFlash * 4));
        targetScale = 1 + kickHit * (0.015 + 0.04 * intensity) * kickActive + dropFlash * 0.04;

        glowIntensity =
          (0.20 + 0.42 * smoothVibe) +
          (0.38 + 0.42 * smoothVibe) * kickHit * kickActive +
          0.35 * cheerEnv +
          0.45 * dropFlash;

        // Articulated FK arms: groove-swing from elbows on medium beats, BOTH fists slam UP on drops & cheers!
        const wantDropArms = clamp01(Math.max(dropHard, cheerEnv));
        const wantGrooveArms = clamp01(smoothstep(0.32, 0.52, smoothVibe) * kickActive * 0.65);
        const wantArms = Math.max(wantDropArms, wantGrooveArms);
        smoothArmLift += (wantArms - smoothArmLift) * (1 - Math.exp(-dt * (wantArms > smoothArmLift ? 6.0 : 4.0)));
        if (smoothArmLift > 0.15) {
          armStyle = wantDropArms > 0.35 ? 'drop' : 'groove';
          targetPunch = clamp01(kickHit * 0.95 + dropFlash * 0.55);
        }
      } else {
        const relax = 1 - Math.exp(-dt * 6.5);
        smoothVibe *= 1 - relax;
        smoothSub *= 1 - relax;
        smoothPunch *= 1 - relax;
        smoothMelody *= 1 - relax;
        smoothGrit *= 1 - relax;
        smoothRms *= 1 - relax;
        smoothEnergy *= 1 - relax;
        smoothKickPresence *= 1 - relax;
        smoothArmLift *= 1 - relax;
        dropFlash *= 1 - relax;
        cheerElapsed = -1;
      }

      if (playing) {
        playWeight += (1 - playWeight) * (1 - Math.exp(-dt * 18));
        curAngle = targetAngle * playWeight;
        curPitch = targetPitch * playWeight;
        curTx = targetTx * playWeight;
        curTy = targetTy * playWeight;
        curScale = 1 + (targetScale - 1) * playWeight;
      } else {
        const relaxSmooth = 1 - Math.exp(-dt * 10);
        playWeight *= 1 - relaxSmooth;
        curAngle *= 1 - relaxSmooth;
        curPitch *= 1 - relaxSmooth;
        curTx *= 1 - relaxSmooth;
        curTy *= 1 - relaxSmooth;
        curScale += (1 - curScale) * relaxSmooth;
      }

      curPunch += (targetPunch - curPunch) * (1 - Math.exp(-dt * 36));

      // Subtle torso bounce strictly inside the circular porthole
      const torsoTy = curTy * 0.35 - curPunch * 1.1;
      const torsoTx = curTx * 0.25;
      const torsoRot = curAngle * 0.18;
      if (torsoWrapRef.current) {
        torsoWrapRef.current.style.transform =
          `translate3d(${torsoTx.toFixed(2)}px, ${torsoTy.toFixed(2)}px, 0) rotate(${torsoRot.toFixed(2)}deg)`;
      }

      // Authentic 3D head mounted on mechanical neck (natural telephoto perspective: zero face stretching!)
      if (headWrapRef.current) {
        headWrapRef.current.style.transform =
          `perspective(520px) translate3d(${curTx.toFixed(2)}px, ${curTy.toFixed(2)}px, 0) ` +
          `rotateX(${curPitch.toFixed(2)}deg) rotateZ(${curAngle.toFixed(2)}deg) scale(${curScale.toFixed(3)})`;
      }
      if (headOfficialImgRef.current && headZenImgRef.current && headFierceImgRef.current) {
        headOfficialImgRef.current.style.opacity = faceMode === 'official' ? '1' : '0';
        headZenImgRef.current.style.opacity = faceMode === 'zen' ? '1' : '0';
        headFierceImgRef.current.style.opacity = faceMode === 'fierce' ? '1' : '0';
      }

      // Thermal ring color
      if (ringRef.current) {
        const ringHeat = clamp01(smoothVibe * 0.96 + dropFlash * 0.28 + cheerEnv * 0.14);
        heatColorInto(ringHeat, rgbBuf);
        const rgbStr = `${rgbBuf[0]}, ${rgbBuf[1]}, ${rgbBuf[2]}`;
        ringRef.current.setAttribute('stroke', `rgb(${rgbStr})`);
        ringRef.current.style.filter =
          glowIntensity > 0.05
            ? `drop-shadow(0 0 ${(2.5 + glowIntensity * 8.0).toFixed(1)}px rgba(${rgbStr}, ${(0.36 + Math.min(0.64, glowIntensity * 0.56)).toFixed(2)}))`
            : `drop-shadow(0 0 2px rgba(${rgbStr}, 0.25))`;
      }

      // Hierarchical Forward Kinematics (FK) articulated arms:
      // Solid opaque binary switch (ZERO semi-transparent ghosting!)
      const armsRaised = smoothArmLift > 0.15;
      if (torsoCalmImgRef.current && torsoShouldersImgRef.current) {
        torsoCalmImgRef.current.style.opacity = armsRaised ? '0' : '1';
        torsoShouldersImgRef.current.style.opacity = armsRaised ? '1' : '0';
      }

      if (leftShoulderRef.current && rightShoulderRef.current && leftElbowRef.current && rightElbowRef.current) {
        if (armsRaised) {
          const lift = smoothstep(0.15, 0.65, smoothArmLift);
          let leftShoulderDeg: number;
          let rightShoulderDeg: number;
          let leftElbowDeg: number;
          let rightElbowDeg: number;

          if (armStyle === 'groove') {
            // Rhythmic alternating shoulder & elbow groove swing synced to every kick!
            const alt = grooveWave * 16;
            leftShoulderDeg = -56 - lift * 22 - alt;
            rightShoulderDeg = -56 - lift * 22 + alt;
            leftElbowDeg = -84 + lift * 14 + alt * 1.1;
            rightElbowDeg = -84 + lift * 14 - alt * 1.1;
          } else {
            // Full drop / "ALLEEEEEEEZ !!": BOTH fists slam UP IN THE AIR on every kick!
            const sDeg = -64 - lift * 44 - curPunch * 26 - cheerEnv * 14;
            const eDeg = -80 + lift * 24 + curPunch * 36 + cheerEnv * 14;
            leftShoulderDeg = sDeg;
            rightShoulderDeg = sDeg;
            leftElbowDeg = eDeg;
            rightElbowDeg = eDeg;
          }

          leftShoulderRef.current.style.opacity = '1';
          leftShoulderRef.current.style.transform =
            `translate3d(${torsoTx.toFixed(2)}px, ${torsoTy.toFixed(2)}px, 0) scaleX(-1) rotate(${leftShoulderDeg.toFixed(1)}deg)`;
          leftElbowRef.current.style.transform = `rotate(${leftElbowDeg.toFixed(1)}deg)`;

          rightShoulderRef.current.style.opacity = '1';
          rightShoulderRef.current.style.transform =
            `translate3d(${torsoTx.toFixed(2)}px, ${torsoTy.toFixed(2)}px, 0) rotate(${rightShoulderDeg.toFixed(1)}deg)`;
          rightElbowRef.current.style.transform = `rotate(${rightElbowDeg.toFixed(1)}deg)`;
        } else {
          leftShoulderRef.current.style.opacity = '0';
          rightShoulderRef.current.style.opacity = '0';
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, detectedBpm, gpuActive]);

  const zHeadOfficial = useThemedZonyxSrc('zonyx-head-official', zonyxOfficialHeadUrl);
  const zHeadZen = useThemedZonyxSrc('zonyx-head-vibe', zonyxZenHeadUrl);
  const zHeadTek = useThemedZonyxSrc('zonyx-head-tek', zonyxTekMidUrl);
  const zTorsoCalm = useThemedZonyxSrc('zonyx-torso-calm', zonyxTorsoCalmUrl);
  const zTorsoShoulders = useThemedZonyxSrc('zonyx-torso-shoulders', zonyxTorsoShouldersUrl);
  const zUpperArm = useThemedZonyxSrc('zonyx-upper-arm', zonyxUpperArmUrl);
  const zArmRaise = useThemedZonyxSrc('zonyx-arm-raise', zonyxArmRaiseUrl);

  if (!(detectedBpm > 0) || !gpuActive) return null;
  return (
    <div
      className="zonyx-control-vibe relative w-full h-[80px] mt-1 flex items-center justify-center select-none pointer-events-none overflow-visible"
      style={{ zIndex: 15 }}
      aria-hidden="true"
    >
      <div className="relative w-[74px] h-[74px] flex items-center justify-center overflow-visible">
        {/* Strict circular wall-porthole clip: torso & lower body NEVER protrude outside the circle */}
        <div
          className="absolute inset-[4px] rounded-full overflow-hidden flex items-end justify-center bg-[#080a14]"
          style={{ zIndex: 10 }}
        >
          <div
            ref={torsoWrapRef}
            className="relative w-[48px] mb-[-2px]"
            style={{ transformOrigin: '50% 90%', willChange: 'transform' }}
          >
            <img
              ref={torsoCalmImgRef}
              src={zTorsoCalm}
              alt=""
              draggable={false}
              className="w-full h-auto block object-contain"
            />
            <img
              ref={torsoShouldersImgRef}
              src={zTorsoShoulders}
              alt=""
              draggable={false}
              className="absolute inset-0 w-full h-full object-contain"
              style={{ opacity: 0 }}
            />
          </div>
        </div>

        {/* Thermal circular porthole frame positioned cleanly OVER the clipped torso edges */}
        <svg
          className="absolute inset-0 w-full h-full overflow-visible"
          style={{ zIndex: 12 }}
          viewBox="0 0 64 64"
          fill="none"
        >
          <circle
            ref={ringRef}
            cx="32"
            cy="32"
            r="29.5"
            stroke="#4dff5e"
            strokeWidth="2.0"
          />
        </svg>

        {/* Left Articulated FK Arm: Shoulder Socket -> Authentic 3D Upper Arm -> Elbow Joint -> Forearm + Fist */}
        <div
          ref={leftShoulderRef}
          className="absolute left-[19px] top-[46px] w-[11px] h-[16px] pointer-events-none"
          style={{ opacity: 0, zIndex: 14, transformOrigin: '50% 14%', willChange: 'transform' }}
        >
          <img
            src={zUpperArm}
            alt=""
            draggable={false}
            className="w-full h-full object-contain block"
          />
          <div
            ref={leftElbowRef}
            className="absolute left-[50%] top-[82%] w-[24px] h-[24px] -ml-[7px] -mt-[21px]"
            style={{ transformOrigin: '29% 88%', willChange: 'transform' }}
          >
            <img
              src={zArmRaise}
              alt=""
              draggable={false}
              className="w-full h-full object-contain block"
            />
          </div>
        </div>

        {/* Right Articulated FK Arm: Shoulder Socket -> Authentic 3D Upper Arm -> Elbow Joint -> Forearm + Fist */}
        <div
          ref={rightShoulderRef}
          className="absolute right-[19px] top-[46px] w-[11px] h-[16px] pointer-events-none"
          style={{ opacity: 0, zIndex: 14, transformOrigin: '50% 14%', willChange: 'transform' }}
        >
          <img
            src={zUpperArm}
            alt=""
            draggable={false}
            className="w-full h-full object-contain block"
          />
          <div
            ref={rightElbowRef}
            className="absolute left-[50%] top-[82%] w-[24px] h-[24px] -ml-[7px] -mt-[21px]"
            style={{ transformOrigin: '29% 88%', willChange: 'transform' }}
          >
            <img
              src={zArmRaise}
              alt=""
              draggable={false}
              className="w-full h-full object-contain block"
            />
          </div>
        </div>

        {/* Authentic Official 3D ZØNYX Head proportionally mounted on his mechanical neck */}
        <div
          ref={headWrapRef}
          className="relative w-[36px] h-[36px] -mt-[22px]"
          style={{ zIndex: 16, transformOrigin: '50% 88%', willChange: 'transform' }}
        >
          <img
            ref={headOfficialImgRef}
            src={zHeadOfficial}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-contain block"
          />
          <img
            ref={headZenImgRef}
            src={zHeadZen}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-contain block"
            style={{ opacity: 0 }}
          />
          <img
            ref={headFierceImgRef}
            src={zHeadTek}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full object-contain block"
            style={{ opacity: 0 }}
          />
        </div>
      </div>
    </div>
  );
};
