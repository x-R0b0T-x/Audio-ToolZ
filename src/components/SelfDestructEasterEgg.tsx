import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { audioEngine } from '../audio/engine';
import { useI18n, type Lang } from '../i18n';
import { EASTER_EGG_CATALOG } from '../utils/easterEggTracker.mjs';
import { useVaultUrl } from '../utils/vault';
import laughRawUrl from '../vault/k6v2m9p4?url';
import './selfDestructEasterEgg.css';

function triggerMotherboardBeep(freq = 1000, durationMs = 260): void {
  const bridge = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }
  ).__TAURI_INTERNALS__;
  if (bridge) {
    void bridge.invoke('system_beep', { freq, durationMs }).catch(() => {});
    return;
  }
  // Browser dev fallback: authentic dry square-wave POST BIOS beep
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.14, ctx.currentTime + 0.006);
    gain.gain.setValueAtTime(0.14, ctx.currentTime + durationMs / 1000 - 0.012);
    gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, durationMs + 150);
  } catch {
    // Ignore audio context restriction
  }
}

const TOTAL_EGGS = EASTER_EGG_CATALOG.length;

interface SelfDestructEasterEggProps {
  open: boolean;
  onComplete: () => void;
}

type Stage = 'bsod' | 'nosignal' | 'reboot' | 'jk';

const COPY: Record<
  Lang,
  {
    bsodTitle: string;
    bsodBody: string;
    bsodComplete: string;
    bsodStop: string;
    bsodModule: string;
    noSignal: string;
    rebootHeader: string;
    rebootTitle: string;
    rebootLogs: string[];
    jk: string;
    jkSub: string;
    jkBtn: string;
    restoredTitle: string;
  }
> = {
  fr: {
    bsodTitle: 'Votre ordinateur a rencontré un problème et doit redémarrer.',
    bsodBody:
      'Nous collectons simplement des informations relatives aux erreurs, puis nous allons redémarrer l’ordinateur.',
    bsodComplete: 'effectué',
    bsodStop: 'Code d’arrêt : AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'Éléments ayant échoué : zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · AUCUN SIGNAL',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'REDÉMARRAGE EN COURS...',
    rebootLogs: [
      '[ OK ] Initialisation du redémarrage système d’urgence...',
      '[ OK ] Vérification de la mémoire RAM et des canaux DMA audio...',
      '[ OK ] Contrôle d’intégrité du disque et des pistes ouvertes...',
      '[ OK ] Rechargement des noyaux DSP temps réel Audio ToolZ...',
      '[WAIT] Restauration du noyau neural ZØNYX...',
    ],
    jk: '> JE T’AI BIEN EU !',
    jkSub: 'Respire ! Ton ordinateur et tes fichiers audio sont intacts.',
    jkBtn: 'Bien joué',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  en: {
    bsodTitle: 'Your PC ran into a problem and needs to restart.',
    bsodBody:
      "We're just collecting some error info, and then we'll restart for you.",
    bsodComplete: 'complete',
    bsodStop: 'Stop code: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'What failed: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · NO SIGNAL',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'REBOOTING SYSTEM...',
    rebootLogs: [
      '[ OK ] Initiating emergency system reboot...',
      '[ OK ] Checking RAM sectors & audio DMA channels...',
      '[ OK ] Verifying disk integrity & open audio workspace...',
      '[ OK ] Reloading Audio ToolZ real-time DSP kernels...',
      '[WAIT] Restoring ZØNYX neural core...',
    ],
    jk: '> GOTCHA! JUST KIDDING!',
    jkSub: 'Breathe! Your PC and audio files are completely safe.',
    jkBtn: 'Well played',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  es: {
    bsodTitle: 'Se produjo un problema en su PC y necesita reiniciarse.',
    bsodBody:
      'Solo estamos recopilando información sobre el error y, a continuación, se reiniciará.',
    bsodComplete: 'completado',
    bsodStop: 'Código de detención: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'Elemento que produjo el error: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · SIN SEÑAL',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'REINICIANDO EL SISTEMA...',
    rebootLogs: [
      '[ OK ] Iniciando el reinicio de emergencia del sistema...',
      '[ OK ] Comprobando sectores de RAM y canales DMA de audio...',
      '[ OK ] Verificando integridad del disco y pistas abiertas...',
      '[ OK ] Recargando núcleos DSP en tiempo real de Audio ToolZ...',
      '[WAIT] Restaurando núcleo neuronal de ZØNYX...',
    ],
    jk: '> ¡TE LA CREÍSTE!',
    jkSub: '¡Respira! Tu ordenador y tus archivos de audio están intactos.',
    jkBtn: 'Bien jugado',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  de: {
    bsodTitle: 'Auf dem PC ist ein Problem aufgetreten. Er muss neu gestartet werden.',
    bsodBody:
      'Es werden einige Fehlerinformationen gesammelt, und dann wird ein Neustart ausgeführt.',
    bsodComplete: 'abgeschlossen',
    bsodStop: 'Stillstandcode: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'Fehlerursache: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · KEIN SIGNAL',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'SYSTEM WIRD NEU GESTARTET...',
    rebootLogs: [
      '[ OK ] Notfall-Systemneustart wird eingeleitet...',
      '[ OK ] RAM-Sektoren und Audio-DMA-Kanäle werden geprüft...',
      '[ OK ] Festplattenintegrität und offene Audiospuren werden geprüft...',
      '[ OK ] Audio ToolZ Echtzeit-DSP-Kerne werden neu geladen...',
      '[WAIT] ZØNYX-Neuralkern wird wiederhergestellt...',
    ],
    jk: '> REINGEFALLEN! NUR EIN SCHERZ!',
    jkSub: 'Durchatmen! Dein PC und deine Audiodateien sind völlig unversehrt.',
    jkBtn: 'Gut gespielt',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  it: {
    bsodTitle: 'Il PC ha riscontrato un problema e deve essere riavviato.',
    bsodBody:
      'Raccolta di informazioni sull’errore in corso. Al termine il computer verrà riavviato.',
    bsodComplete: 'completato',
    bsodStop: 'Codice di interruzione: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'Elemento che ha causato il problema: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · NESSUN SEGNALE',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'RIAVVIO DEL SISTEMA IN CORSO...',
    rebootLogs: [
      '[ OK ] Avvio del riavvio di emergenza del sistema...',
      '[ OK ] Controllo settori RAM e canali DMA audio...',
      '[ OK ] Verifica integrità del disco e tracce aperte...',
      '[ OK ] Ricaricamento kernel DSP in tempo reale Audio ToolZ...',
      '[WAIT] Ripristino del nucleo neurale ZØNYX...',
    ],
    jk: '> CI SEI CASCATO!',
    jkSub: 'Respira! Il tuo PC e i tuoi file audio sono completamente al sicuro.',
    jkBtn: 'Ben giocato',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  pt: {
    bsodTitle: 'Ocorreu um problema no seu PC e ele precisa de ser reiniciado.',
    bsodBody:
      'Estamos apenas a recolher algumas informações de erro e depois iremos reiniciar por si.',
    bsodComplete: 'concluído',
    bsodStop: 'Código de paragem: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'O que falhou: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · SEM SINAL',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'A REINICIAR O SISTEMA...',
    rebootLogs: [
      '[ OK ] A iniciar reinício de emergência do sistema...',
      '[ OK ] A verificar setores de RAM e canais DMA de áudio...',
      '[ OK ] A verificar integridade do disco e faixas abertas...',
      '[ OK ] A recarregar núcleos DSP em tempo real do Audio ToolZ...',
      '[WAIT] A restaurar o núcleo neural ZØNYX...',
    ],
    jk: '> APANHEI-TE! ERA BRINCADEIRA!',
    jkSub: 'Respira! O teu PC e os teus ficheiros de áudio estão intactos.',
    jkBtn: 'Bem jogado',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  nl: {
    bsodTitle: 'Er is een probleem met uw pc opgetreden en deze moet opnieuw worden opgestart.',
    bsodBody:
      'Er worden foutgegevens verzameld. Hierna wordt de pc opnieuw opgestart.',
    bsodComplete: 'voltooid',
    bsodStop: 'Stopcode: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'Mislukt onderdeel: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · GEEN SIGNAAL',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'SYSTEEM WORDT OPNIEUW OPGESTART...',
    rebootLogs: [
      '[ OK ] Noodherstart van het systeem wordt gestart...',
      '[ OK ] RAM-sectoren en audio-DMA-kanalen worden gecontroleerd...',
      '[ OK ] Schijfintegriteit en geopende audiotracks worden gecontroleerd...',
      '[ OK ] Audio ToolZ realtime DSP-kernels worden opnieuw geladen...',
      '[WAIT] ZØNYX neurale kern wordt hersteld...',
    ],
    jk: '> HEBBES! GEINTJE!',
    jkSub: 'Haal adem! Je pc en audiobestanden zijn helemaal veilig.',
    jkBtn: 'Goed gespeeld',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  ja: {
    bsodTitle: 'デバイスに問題が発生したため、再起動する必要があります。',
    bsodBody:
      'エラー情報を収集しています。完了すると自動的に再起動します。',
    bsodComplete: '完了',
    bsodStop: '停止コード: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: '失敗した内容: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · 信号なし',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'システムを再起動しています...',
    rebootLogs: [
      '[ OK ] 緊急システム再起動を開始しています...',
      '[ OK ] RAMセクターとオーディオDMAチャンネルを確認中...',
      '[ OK ] ディスク整合性と開いているトラックを検証中...',
      '[ OK ] Audio ToolZ リアルタイムDSPカーネルを再読み込み中...',
      '[WAIT] ZØNYX ニューラルコアを復元中...',
    ],
    jk: '> 引っかかったな！冗談だよ！',
    jkSub: '深呼吸して！PCもオーディオファイルも全部無事だよ。',
    jkBtn: 'やられた！',
    restoredTitle: `イースターエッグ ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  zh: {
    bsodTitle: '你的设备遇到问题，需要重启。',
    bsodBody:
      '我们只收集某些错误信息，然后为你重新启动。',
    bsodComplete: '已完成',
    bsodStop: '终止代码：AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: '失败的操作：zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · 无信号',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: '正在重启系统...',
    rebootLogs: [
      '[ OK ] 正在启动紧急系统重启...',
      '[ OK ] 正在检查内存扇区与音频 DMA 通道...',
      '[ OK ] 正在校验磁盘完整性与已打开音轨...',
      '[ OK ] 正在重新加载 Audio ToolZ 实时 DSP 内核...',
      '[WAIT] 正在恢复 ZØNYX 神经核心...',
    ],
    jk: '> 骗到你啦！开个玩笑！',
    jkSub: '深呼吸！你的电脑和音频文件都完好无损。',
    jkBtn: '干得漂亮',
    restoredTitle: `彩蛋 ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  ko: {
    bsodTitle: 'PC에 문제가 발생하여 다시 시작해야 합니다.',
    bsodBody:
      '일부 오류 정보를 수집하고 있습니다. 그런 다음 자동으로 다시 시작됩니다.',
    bsodComplete: '완료',
    bsodStop: '중지 코드: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: '실패한 내용: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · 신호 없음',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: '시스템을 다시 시작하는 중...',
    rebootLogs: [
      '[ OK ] 긴급 시스템 재부팅을 시작하는 중...',
      '[ OK ] RAM 섹터 및 오디오 DMA 채널 검사 중...',
      '[ OK ] 디스크 무결성 및 열려 있는 오디오 트랙 확인 중...',
      '[ OK ] Audio ToolZ 실시간 DSP 커널 다시 불러오는 중...',
      '[WAIT] ZØNYX 뉴럴 코어 복원 중...',
    ],
    jk: '> 속았지! 농담이야!',
    jkSub: '안심하세요! PC와 오디오 파일은 모두 안전합니다.',
    jkBtn: '잘 당했다',
    restoredTitle: `이스터에그 ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
};

// Nonlinear realistic BSOD dump curve (stalls momentarily like Windows)
function computeBsodPercent(t01: number): number {
  const c = Math.max(0, Math.min(1, t01));
  if (c < 0.25) return Math.round((c / 0.25) * 23);
  if (c < 0.48) return 23 + Math.round(((c - 0.25) / 0.23) * 4);
  if (c < 0.78) return 27 + Math.round(((c - 0.48) / 0.3) * 58);
  return Math.min(100, 85 + Math.round(((c - 0.78) / 0.22) * 15));
}

// Slow, readable 9.5-second REBOOT progress curve with authentic pauses
function computeRebootPercent(t01: number): number {
  const c = Math.max(0, Math.min(1, t01));
  if (c < 0.22) return Math.round((c / 0.22) * 24);
  if (c < 0.36) return 24 + Math.round(((c - 0.22) / 0.14) * 7);
  if (c < 0.62) return 31 + Math.round(((c - 0.36) / 0.26) * 34);
  if (c < 0.8) return 65 + Math.round(((c - 0.62) / 0.18) * 17);
  if (c < 0.92) return 82 + Math.round(((c - 0.8) / 0.12) * 12);
  return Math.min(100, 94 + Math.round(((c - 0.92) / 0.08) * 6));
}

const BSOD_END_MS = 4500;
const NOSIGNAL_END_MS = 5800;
const REBOOT_END_MS = 15300;

export const SelfDestructEasterEgg: React.FC<SelfDestructEasterEggProps> = ({
  open,
  onComplete,
}) => {
  const { lang } = useI18n();
  const laughUrl = useVaultUrl(laughRawUrl, 'image/webp');
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [stage, setStage] = useState<Stage>('bsod');
  const [bsodPct, setBsodPct] = useState(0);
  const [rebootPct, setRebootPct] = useState(0);
  const [rebootLogCount, setRebootLogCount] = useState(1);

  useEffect(() => {
    if (!open) return;

    // Immediately halt any playing/looping music & sync App transport state
    audioEngine.stop(true);
    window.dispatchEvent(new Event('zonyx:force-stop-playback'));
    // Trigger authentic motherboard / POST BIOS beep right as the BSOD hits
    triggerMotherboardBeep(1000, 260);

    setStage('bsod');
    setBsodPct(0);
    setRebootPct(0);
    setRebootLogCount(1);

    const root = document.getElementById('root');
    const prevInert = root?.inert ?? false;
    if (root) root.inert = true;

    const startedAt = performance.now();
    let finished = false;
    let rafId = 0;

    const finish = () => {
      if (finished) return;
      finished = true;
      onCompleteRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    let currentStage: Stage = 'bsod';
    let lastBsodPct = -1;
    let lastRebootPct = -1;
    let lastLogCount = 1;

    const render = (now: number) => {
      const elapsed = now - startedAt;

      // Stage transitions (no glitch/pixel fall, no synthesized audio):
      // 0 .. 4500 ms       : Windows BSOD crash screen (FR/EN)
      // 4500 .. 5800 ms    : Black screen "NO SIGNAL"
      // 5800 .. 15300 ms   : Slow 9.5s emergency REBOOT terminal so user can read every line
      // >= 15300 ms        : Green punchline ("Je t'ai bien eu !") waiting for "Bien joué" click
      let nextStage: Stage = 'bsod';
      if (elapsed >= REBOOT_END_MS) nextStage = 'jk';
      else if (elapsed >= NOSIGNAL_END_MS) nextStage = 'reboot';
      else if (elapsed >= BSOD_END_MS) nextStage = 'nosignal';

      if (nextStage !== currentStage) {
        currentStage = nextStage;
        setStage(nextStage);
      }

      if (nextStage === 'bsod') {
        const pct = computeBsodPercent(elapsed / (BSOD_END_MS - 150));
        if (pct !== lastBsodPct) {
          lastBsodPct = pct;
          setBsodPct(pct);
        }
      } else if (nextStage === 'reboot') {
        const t = (elapsed - NOSIGNAL_END_MS) / (REBOOT_END_MS - NOSIGNAL_END_MS - 150);
        const pct = computeRebootPercent(t);
        if (pct !== lastRebootPct) {
          lastRebootPct = pct;
          setRebootPct(pct);
        }
        const logs = Math.min(5, Math.max(1, 1 + Math.floor(t * 5.05)));
        if (logs !== lastLogCount) {
          lastLogCount = logs;
          setRebootLogCount(logs);
        }
      } else if (nextStage === 'jk') {
        if (lastRebootPct !== 100) {
          lastRebootPct = 100;
          setRebootPct(100);
        }
        if (lastLogCount !== 5) {
          lastLogCount = 5;
          setRebootLogCount(5);
        }
        return; // Wait for user to click "Bien joué" / "Well played"
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);
      if (root) root.inert = prevInert;
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const text = COPY[lang];
  const barBlocks = 24;
  const filledBlocks = Math.round((rebootPct / 100) * barBlocks);
  const asciiBar =
    '#'.repeat(filledBlocks) + '-'.repeat(Math.max(0, barBlocks - filledBlocks));

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={text.restoredTitle}
      className={`zonyx-self-destruct-layer${stage === 'jk' ? ' is-jk' : ''}`}
    >
      {stage === 'bsod' && (
        <div className="zonyx-bsod-screen">
          <div className="zonyx-bsod-inner">
            <div className="zonyx-bsod-sad">:(</div>
            <p className="zonyx-bsod-title">{text.bsodTitle}</p>
            <p className="zonyx-bsod-body">{text.bsodBody}</p>
            <p className="zonyx-bsod-pct">
              {bsodPct} % {text.bsodComplete}
            </p>
            <div className="zonyx-bsod-meta">
              <div className="zonyx-bsod-qr" aria-hidden="true" />
              <div className="zonyx-bsod-codes">
                <span>{text.bsodStop}</span>
                <span>{text.bsodModule}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {stage === 'nosignal' && (
        <div className="zonyx-nosignal-screen">
          <div className="zonyx-nosignal-osd">{text.noSignal}</div>
        </div>
      )}

      {(stage === 'reboot' || stage === 'jk') && (
        <div className="zonyx-reboot-screen">
          <div className="zonyx-reboot-terminal">
            <div className="zonyx-reboot-header">{text.rebootHeader}</div>
            <div className="zonyx-reboot-title">
              <span>{text.rebootTitle}</span>
              <span className="zonyx-self-destruct-cursor" aria-hidden="true">
                █
              </span>
            </div>

            <div className="zonyx-reboot-bar-wrap" aria-label={`REBOOT ${rebootPct}%`}>
              <div className="zonyx-reboot-bar-track">
                <div
                  className="zonyx-reboot-bar-fill"
                  style={{ width: `${rebootPct}%` }}
                />
              </div>
              <div className="zonyx-reboot-bar-readout">
                <span>REBOOT [{asciiBar}]</span>
                <span>{String(rebootPct).padStart(3, ' ')}%</span>
              </div>
            </div>

            <div className="zonyx-reboot-logs">
              {text.rebootLogs.slice(0, rebootLogCount).map((line) => (
                <div key={line} className="zonyx-reboot-log-line">
                  {line}
                </div>
              ))}
            </div>
          </div>

          {stage === 'jk' && (
            <div className="zonyx-self-destruct-jk">
              {laughUrl && (
                <img
                  src={laughUrl}
                  alt="ZØNYX"
                  className="zonyx-self-destruct-jk-art"
                  draggable={false}
                />
              )}
              <div className="zonyx-self-destruct-jk-main">
                <span>{text.jk}</span>
                <span className="zonyx-self-destruct-cursor" aria-hidden="true">
                  _
                </span>
              </div>
              <div className="zonyx-self-destruct-jk-sub">{text.jkSub}</div>
              <button
                type="button"
                className="zonyx-self-destruct-jk-btn"
                onClick={() => onCompleteRef.current()}
              >
                {text.jkBtn}
              </button>
            </div>
          )}
        </div>
      )}
    </div>,
    document.body
  );
};
