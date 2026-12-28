import React, { useEffect, useRef } from 'react';
import { getThemePalette } from '../utils/themePalette';
import { tx } from '../i18n/uiStrings';
import { audioEngine } from '../audio/engine';
import { compressorTransferDb, type Dynamics } from '../audio/advancedDsp';
import type { DynamicsWorkletPacket } from '../audio/advancedWorklet';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import { signedDb } from '../utils/presentationFormat';
import { useI18n } from '../i18n';

interface Props {
  params: Dynamics;
  latestPacketRef: React.MutableRefObject<DynamicsWorkletPacket | null>;
  onParamsChange?: (patch: Partial<Dynamics>) => void;
}

type DragTarget = 'threshold' | 'ratio';

const MIN_DB = -60;
const MAX_DB = 0;
const DB_SPAN = MAX_DB - MIN_DB;
const CURVE_SAMPLES = 181; // -60 .. 0 dB par pas de 1/3 dB

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function toDb(peak: number): number {
  return peak > 1e-6 ? 20 * Math.log10(peak) : -120;
}

export function CompressorTransferGraph({ params, latestPacketRef, onParamsChange }: Props) {
  const { lang } = useI18n();
  const en = lang === 'en';
  const enRef = useRef(en);
  enRef.current = en;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const onChangeRef = useRef(onParamsChange);
  onChangeRef.current = onParamsChange;

  const dragRef = useRef<{
    target: DragTarget;
    startX: number;
    startY: number;
    startThreshold: number;
    startRatio: number;
  } | null>(null);

  const hoverRef = useRef<DragTarget | null>(null);
  const maxGrRef = useRef(0);
  const hudRefs = useRef<{
    inVal: HTMLElement | null;
    outVal: HTMLElement | null;
    grVal: HTMLElement | null;
    grMaxVal: HTMLElement | null;
  }>({ inVal: null, outVal: null, grVal: null, grMaxVal: null });

  const getPlotRect = (w: number, h: number) => {
    const padL = 42;
    const padR = 16;
    const padT = 22;
    const padB = 30;
    const sizeW = Math.max(40, w - padL - padR);
    const sizeH = Math.max(40, h - padT - padB);
    return { left: padL, top: padT, width: sizeW, height: sizeH };
  };

  const dbToX = (db: number, g: { left: number; width: number }) =>
    g.left + ((clamp(db, MIN_DB, MAX_DB) - MIN_DB) / DB_SPAN) * g.width;
  const dbToY = (db: number, g: { top: number; height: number }) =>
    g.top + ((MAX_DB - clamp(db, MIN_DB, MAX_DB)) / DB_SPAN) * g.height;

  const getHandles = (p: Dynamics, g: { left: number; top: number; width: number; height: number }) => {
    // Point Threshold exact sur l'abscisse d'entrée effective (T - inputGain)
    const threshInDb = clamp(p.threshold - p.input, MIN_DB, MAX_DB);
    const threshOutDb = compressorTransferDb(threshInDb, p);
    const tx = dbToX(threshInDb, g);
    const ty = dbToY(threshOutDb, g);

    // Point Ratio placé au-dessus du seuil pour piloter la pente directement au glisser vertical
    const ratioInDb = clamp(Math.min(MAX_DB - 2, Math.max(threshInDb + 12, (threshInDb + MAX_DB) * 0.5)), MIN_DB, MAX_DB);
    const ratioOutDb = compressorTransferDb(ratioInDb, p);
    const rx = dbToX(ratioInDb, g);
    const ry = dbToY(ratioOutDb, g);
    return { tx, ty, rx, ry, threshInDb, ratioInDb };
  };

  const pickHandle = (e: React.MouseEvent<HTMLCanvasElement>): DragTarget | null => {
    const node = canvasRef.current;
    if (!node) return null;
    const r = node.getBoundingClientRect();
    const g = getPlotRect(r.width, r.height);
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const { tx, ty, rx, ry } = getHandles(paramsRef.current, g);
    const distT = Math.hypot(x - tx, y - ty);
    const distR = Math.hypot(x - rx, y - ry);
    if (distT <= 13 && distT <= distR) return 'threshold';
    if (distR <= 13) return 'ratio';
    // Clic près de la ligne verticale Threshold
    if (Math.abs(x - tx) <= 7 && y >= g.top && y <= g.top + g.height) return 'threshold';
    return null;
  };

  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: true });
    // Tampons pré-alloués (zéro allocation par image)
    const curveX = new Float32Array(CURVE_SAMPLES);
    const curveY = new Float32Array(CURVE_SAMPLES);
    let wasPlaying = false;
    let smoothInDb = -90;
    let smoothOutDb = -90;
    let smoothGrDb = 0;
    let lastHudAt = 0;

    const draw = (now: number, dtMs: number) => {
      const node = canvasRef.current;
      if (!node) return;
      const r = node.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;

      const dpr = Math.min(budget.dprCap, window.devicePixelRatio || 1);
      const cw = Math.round(r.width * dpr);
      const ch = Math.round(r.height * dpr);
      if (node.width !== cw || node.height !== ch) {
        node.width = cw;
        node.height = ch;
      }
      const ctx = node.getContext('2d');
      if (!ctx) return;

      const p = paramsRef.current;
      const isEn = enRef.current;
      const pal = getThemePalette();
      const isMatrix = pal.id === 'matrix';
      const green = pal.primary;
      const violet = pal.secondary;
      const grColor = pal.tertiary;

      const dtSec = Math.min(0.1, Math.max(0.001, dtMs / 1000));
      const playing = audioEngine.isPlaying;
      if (playing && !wasPlaying) {
        maxGrRef.current = 0;
      }
      wasPlaying = playing;

      const pkt = playing ? latestPacketRef.current : null;
      const targetInDb = pkt && pkt.input > 0 ? toDb(pkt.input) : -90;
      const targetOutDb = pkt && pkt.output > 0 ? toDb(pkt.output) : -90;
      const targetGrDb = pkt ? Math.max(0, pkt.reduction) : 0;

      if (targetGrDb > maxGrRef.current) {
        maxGrRef.current = targetGrDb;
      }

      const atkLerp = Math.min(1, dtSec * 28);
      const relLerp = Math.min(1, dtSec * 10);
      smoothInDb = targetInDb >= smoothInDb
        ? smoothInDb + (targetInDb - smoothInDb) * atkLerp
        : smoothInDb + (targetInDb - smoothInDb) * relLerp;
      smoothOutDb = targetOutDb >= smoothOutDb
        ? smoothOutDb + (targetOutDb - smoothOutDb) * atkLerp
        : smoothOutDb + (targetOutDb - smoothOutDb) * relLerp;
      smoothGrDb = targetGrDb >= smoothGrDb
        ? smoothGrDb + (targetGrDb - smoothGrDb) * atkLerp
        : smoothGrDb + (targetGrDb - smoothGrDb) * relLerp;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = r.width;
      const h = r.height;
      const g = getPlotRect(w, h);

      // 1. Fond studio sombre aligne au theme
      ctx.fillStyle = pal.id === 'default' ? '#080513' : pal.scopeBgDark;
      ctx.fillRect(0, 0, w, h);

      // 2. Grille dB (-60 .. 0 dB, pas de 6 dB, graduations tous les 12 dB)
      ctx.font = '10px "Consolas", monospace';
      ctx.lineWidth = 1;
      for (let dbVal = MIN_DB; dbVal <= MAX_DB; dbVal += 6) {
        const x = Math.round(dbToX(dbVal, g)) + 0.5;
        const y = Math.round(dbToY(dbVal, g)) + 0.5;
        const major = dbVal % 12 === 0;
        ctx.strokeStyle = major ? pal.scopeGridMajor : pal.scopeGridMinor;
        ctx.beginPath();
        ctx.moveTo(x, g.top);
        ctx.lineTo(x, g.top + g.height);
        ctx.moveTo(g.left, y);
        ctx.lineTo(g.left + g.width, y);
        ctx.stroke();

        if (major) {
          ctx.fillStyle = pal.id === 'default' ? 'rgba(220, 210, 255, 0.72)' : pal.scopeAxisText;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${dbVal}`, g.left - 6, y);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(`${dbVal}`, x, g.top + g.height + 5);
        }
      }

      // Étiquettes d'axes
      ctx.fillStyle = pal.id === 'default' ? 'rgba(220, 210, 255, 0.85)' : pal.scopeAxisText;
      ctx.font = '700 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(isEn ? 'INPUT (dBFS)' : 'ENTRÉE (dBFS)', g.left + g.width * 0.5, h - 2);
      ctx.save();
      ctx.translate(10, g.top + g.height * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(isEn ? 'OUTPUT (dBFS)' : 'SORTIE (dBFS)', 0, 0);
      ctx.restore();

      // Zone graphique clippée
      ctx.save();
      ctx.beginPath();
      ctx.rect(g.left, g.top, g.width, g.height);
      ctx.clip();

      // 3. Zone visuelle du Soft Knee [T - K/2, T + K/2]
      const threshInDb = p.threshold - p.input;
      const halfK = Math.max(0, p.knee) * 0.5;
      if (halfK > 0.05) {
        const kx0 = dbToX(threshInDb - halfK, g);
        const kx1 = dbToX(threshInDb + halfK, g);
        ctx.fillStyle = pal.id === 'default' ? 'rgba(179, 77, 255, 0.16)' : `rgba(${pal.secondaryRgb}, 0.14)`;
        ctx.fillRect(kx0, g.top, Math.max(1, kx1 - kx0), g.height);
        ctx.strokeStyle = pal.id === 'default' ? 'rgba(179, 77, 255, 0.42)' : pal.scopeSecondary;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(kx0, g.top);
        ctx.lineTo(kx0, g.top + g.height);
        ctx.moveTo(kx1, g.top);
        ctx.lineTo(kx1, g.top + g.height);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 4. Diagonale de référence 1:1
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(dbToX(MIN_DB, g), dbToY(MIN_DB, g));
      ctx.lineTo(dbToX(MAX_DB, g), dbToY(MAX_DB, g));
      ctx.stroke();
      ctx.setLineDash([]);

      // 5. Ligne verticale Threshold
      const { tx, ty, rx, ry, ratioInDb } = getHandles(p, g);
      ctx.strokeStyle = violet;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(tx, g.top);
      ctx.lineTo(tx, g.top + g.height);
      ctx.stroke();
      ctx.setLineDash([]);

      // 6. Calcul et tracé de la courbe réelle de transfert statique
      for (let i = 0; i < CURVE_SAMPLES; i++) {
        const inDb = MIN_DB + (i / (CURVE_SAMPLES - 1)) * DB_SPAN;
        const outDb = compressorTransferDb(inDb, p);
        curveX[i] = dbToX(inDb, g);
        curveY[i] = dbToY(outDb, g);
      }

      // Remplissage subtil sous la courbe aligne au theme
      const fillGrad = ctx.createLinearGradient(0, g.top, 0, g.top + g.height);
      fillGrad.addColorStop(0, `rgba(${pal.primaryRgb}, 0.24)`);
      fillGrad.addColorStop(0.6, `rgba(${pal.secondaryRgb}, 0.12)`);
      fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = fillGrad;
      ctx.beginPath();
      ctx.moveTo(curveX[0], g.top + g.height);
      for (let i = 0; i < CURVE_SAMPLES; i++) {
        ctx.lineTo(curveX[i], curveY[i]);
      }
      ctx.lineTo(curveX[CURVE_SAMPLES - 1], g.top + g.height);
      ctx.closePath();
      ctx.fill();

      // Halo doux sans shadowBlur coûteux + courbe néon nette
      ctx.lineJoin = p.knee <= 0.05 ? 'miter' : 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${pal.primaryRgb}, 0.28)`;
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      for (let i = 0; i < CURVE_SAMPLES; i++) {
        if (i === 0) ctx.moveTo(curveX[i], curveY[i]);
        else ctx.lineTo(curveX[i], curveY[i]);
      }
      ctx.stroke();

      ctx.strokeStyle = green;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // 7. Point temps réel (véritables Input & Output du Worklet - non forcé sur la courbe statique !)
      if (playing && smoothInDb > MIN_DB - 2) {
        const liveX = dbToX(smoothInDb, g);
        const liveY = dbToY(smoothOutDb, g);
        const refY = dbToY(smoothInDb, g);

        // Segment vertical de réduction de gain réelle (entre diagonale 1:1 et sortie réelle)
        if (smoothGrDb > 0.08) {
          ctx.strokeStyle = grColor;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(liveX, refY);
          ctx.lineTo(liveX, liveY);
          ctx.stroke();
        }

        // Guides fins jusqu'aux axes
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(liveX, g.top + g.height);
        ctx.lineTo(liveX, liveY);
        ctx.moveTo(g.left, liveY);
        ctx.lineTo(liveX, liveY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Bille temps réel
        ctx.fillStyle = pal.id === 'default' ? 'rgba(133, 234, 255, 0.34)' : isMatrix ? 'rgba(0, 255, 65, 0.32)' : `rgba(${pal.primaryRgb}, 0.34)`;
        ctx.beginPath();
        ctx.arc(liveX, liveY, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = grColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(liveX, liveY, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // 8. Poignées interactives Threshold & Ratio
      const activeTarget = dragRef.current?.target ?? hoverRef.current;

      // Poignée Threshold
      ctx.fillStyle = activeTarget === 'threshold' ? green : pal.scopeBgDark;
      ctx.strokeStyle = activeTarget === 'threshold' ? '#ffffff' : violet;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(tx, ty, activeTarget === 'threshold' ? 6.5 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Poignée Ratio sur la pente
      ctx.fillStyle = activeTarget === 'ratio' ? green : pal.scopeBgDark;
      ctx.strokeStyle = activeTarget === 'ratio' ? '#ffffff' : green;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rx, ry, activeTarget === 'ratio' ? 6 : 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Étiquette Ratio près de la pente
      ctx.font = '800 10.5px "Consolas", monospace';
      ctx.fillStyle = green;
      ctx.textAlign = ratioInDb > -14 ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${p.ratio.toFixed(1)}:1`, rx + (ratioInDb > -14 ? -9 : 9), ry - 6);

      ctx.restore();

      // 9. Badge Hard/Soft Knee & Threshold en haut du graphe
      ctx.font = '800 10px "Consolas", monospace';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillStyle = p.knee <= 0.05 ? green : violet;
      ctx.fillText(
        p.knee <= 0.05
          ? 'HARD KNEE (0.0 dB)'
          : `SOFT KNEE (${p.knee.toFixed(1)} dB)`,
        g.left + 4,
        5
      );
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.id === 'default' ? '#e4d8ff' : pal.scopeAxisText;
      ctx.fillText(
        `THR ${signedDb(p.threshold, 1)} dB · RATIO ${p.ratio.toFixed(1)}:1`,
        pal.id === 'default' ? g.left + g.width - 2 : g.left + g.width - 10,
        5
      );

      // 10. Mise à jour des valeurs HUD (~15 Hz, zéro re-render React)
      if (now - lastHudAt > 65) {
        lastHudAt = now;
        const hRefs = hudRefs.current;
        if (hRefs.inVal) {
          hRefs.inVal.textContent = playing && smoothInDb > -72 ? `${signedDb(smoothInDb, 1)} dB` : '−∞ dB';
        }
        if (hRefs.outVal) {
          hRefs.outVal.textContent = playing && smoothOutDb > -72 ? `${signedDb(smoothOutDb, 1)} dB` : '−∞ dB';
        }
        if (hRefs.grVal) {
          hRefs.grVal.textContent = `${signedDb(-smoothGrDb, 1)} dB`;
        }
        if (hRefs.grMaxVal) {
          hRefs.grMaxVal.textContent = `${signedDb(-maxGrRef.current, 1)} dB`;
        }
      }
    };

    const loop = createVisualLoop({
      targetFps: budget.targetFps,
      onDraw: (now, dtMs) => draw(now, dtMs),
    });
    loop.start();
    return () => loop.stop();
  }, [latestPacketRef]);

  return (
    <div className="zonyx-comp-transfer-wrap">
      <div className="zonyx-comp-transfer-hud">
        <span>{tx("IN", "IN", lang)} <b ref={(el) => { hudRefs.current.inVal = el; }}>−∞ dB</b></span>
        <span>{tx("OUT", "OUT", lang)} <b ref={(el) => { hudRefs.current.outVal = el; }}>−∞ dB</b></span>
        <span>GR <b className="is-gr" ref={(el) => { hudRefs.current.grVal = el; }}>0.0 dB</b></span>
        <button
          type="button"
          className="zonyx-comp-grmax-btn"
          title={tx("Cliquer pour réinitialiser la réduction max", "Click to reset Max Gain Reduction", lang)}
          onClick={() => {
            maxGrRef.current = 0;
            if (hudRefs.current.grMaxVal) hudRefs.current.grMaxVal.textContent = '0.0 dB';
          }}
        >
          GR Max <b ref={(el) => { hudRefs.current.grMaxVal = el; }}>0.0 dB</b>
        </button>
      </div>
      <div className="zonyx-comp-transfer-canvas-box">
        <canvas
          ref={canvasRef}
          className="zonyx-comp-transfer-canvas"
          role="img"
          aria-label={
            tx("Courbe de transfert dynamique interactive du compresseur (Entrée dB / Sortie dB)", "Interactive dynamic compressor transfer curve (Input dB vs Output dB)", lang)
          }
          onPointerDown={(e) => {
            if (e.button !== 0 || !onChangeRef.current) return;
            const target = pickHandle(e);
            if (!target) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = {
              target,
              startX: e.clientX,
              startY: e.clientY,
              startThreshold: paramsRef.current.threshold,
              startRatio: paramsRef.current.ratio,
            };
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            const node = canvasRef.current;
            if (!node) return;
            if (!d) {
              const hit = onChangeRef.current ? pickHandle(e) : null;
              hoverRef.current = hit;
              node.style.cursor = hit === 'threshold' ? 'ew-resize' : hit === 'ratio' ? 'ns-resize' : 'default';
              return;
            }
            const r = node.getBoundingClientRect();
            const g = getPlotRect(r.width, r.height);
            const fine = e.shiftKey ? 0.15 : 1;
            if (d.target === 'threshold') {
              const deltaDb = ((e.clientX - d.startX) / g.width) * DB_SPAN * fine;
              const next = clamp(d.startThreshold + deltaDb, -60, 0);
              const rounded = Math.round(next * 10) / 10;
              onChangeRef.current?.({ threshold: rounded });
            } else {
              // Glisser vers le bas augmente le ratio (aplatit la courbe), vers le haut réduit le ratio
              const deltaRatio = ((e.clientY - d.startY) / g.height) * 18 * fine;
              const next = clamp(d.startRatio + deltaRatio, 1, 20);
              const rounded = Math.round(next * 10) / 10;
              onChangeRef.current?.({ ratio: rounded });
            }
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
          onLostPointerCapture={() => {
            dragRef.current = null;
          }}
          onDoubleClick={(e) => {
            if (!onChangeRef.current) return;
            const target = pickHandle(e);
            if (target === 'threshold') onChangeRef.current({ threshold: -6 });
            else if (target === 'ratio') onChangeRef.current({ ratio: 4 });
          }}
        />
      </div>
    </div>
  );
}
