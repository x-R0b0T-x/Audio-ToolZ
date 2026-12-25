import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { audioEngine } from '../audio/engine';
import { useI18n, type Lang } from '../i18n';
import walk1Raw from '../vault/h4v6z9d1?url';
import walk2Raw from '../vault/f1m8q3x7?url';
import wallBodyRaw from '../vault/z6r2w9c4?url';
import wallFootRaw from '../vault/k3y7n1t8?url';
import { resolveVaultUrl, useVaultUrl } from '../utils/vault';
import {
  IDLE_MONOLOGUE,
  IDLE_TRIGGER_MS,
  SPEECH_BUBBLE_DELAY_MS,
  SPEECH_BUBBLE_GAP_MS,
  SPEECH_BUBBLE_LOOP_GAP_MS,
  SPEECH_BUBBLE_SHOW_MS,
  WALK_ENTER_MS,
  WALK_LEAVE_MS,
  WALK_STEP_ENTER_MS,
  WALK_STEP_LEAVE_MS,
  WALL_ANKLE_PIVOT,
  type IdleMonologueLine,
} from '../utils/sonicChoreography.mjs';
import { discoverEasterEgg } from '../utils/easterEggTracker.mjs';
import './idleMascotSonic.css';

type SonicPhase = 'hidden' | 'entering' | 'waiting' | 'leaving';

const IDLE_ALT: Record<Lang, string> = {
  fr: 'ZØNYX appuyé contre le bord gauche de l’écran qui tape du pied avec impatience',
  en: 'ZØNYX leaning against the left edge of the screen tapping his foot impatiently',
  es: 'ZØNYX apoyado contra el borde izquierdo de la pantalla dando golpecitos con el pie impaciente',
  de: 'ZØNYX lehnt am linken Bildschirmrand und tippt ungeduldig mit dem Fuß',
  it: 'ZØNYX appoggiato al bordo sinistro dello schermo che batte il piede con impazienza',
  pt: 'ZØNYX encostado à borda esquerda do ecrã a bater o pé com impaciência',
  nl: 'ZØNYX leunt tegen de linkerrand van het scherm en tikt ongeduldig met zijn voet',
  ja: '画面の左端にもたれかかり、苛立ちながら足をトントン鳴らすZØNYX',
  zh: 'ZØNYX靠在屏幕左边缘，不耐烦地敲着脚',
  ko: '화면 왼쪽 가장자리에 기대어 조바심을 내며 발을 톡톡 구르는 ZØNYX',
};

const IDLE_LINE_TEXT: Record<string, Record<Lang, string>> = {
  'anyone-there': {
    fr: 'Il y a quelqu’un ?',
    en: 'Anyone there?',
    es: '¿Hay alguien ahí?',
    de: 'Ist da noch jemand?',
    it: 'C’è nessuno?',
    pt: 'Está aí alguém?',
    nl: 'Is daar iemand?',
    ja: '誰かいるー？',
    zh: '有人在吗？',
    ko: '거기 누구 있어요?',
  },
  'back-to-music': {
    fr: 'Oh oh, on se remet à la musique !',
    en: 'Hey hey, back to the music!',
    es: '¡Eh, eh, volvamos a la música!',
    de: 'Hey hey, zurück zur Musik!',
    it: 'Ehi ehi, torniamo alla musica!',
    pt: 'Ei, ei, vamos voltar à música!',
    nl: 'Hé hé, terug naar de muziek!',
    ja: 'おーい、音楽に戻ろうよ！',
    zh: '嘿嘿，快回来继续做音乐！',
    ko: '이봐요, 다시 음악 작업해야죠!',
  },
  'no-inspiration': {
    fr: 'Tu es en panne d’inspiration, mon pote ?',
    en: 'Out of inspiration, buddy?',
    es: '¿Sin inspiración, colega?',
    de: 'Keine Inspiration mehr, Kumpel?',
    it: 'A corto di ispirazione, amico?',
    pt: 'Sem inspiração, amigo?',
    nl: 'Even geen inspiratie, maat?',
    ja: 'インスピレーション切れかな、相棒？',
    zh: '没灵感了吗，伙计？',
    ko: '영감이 바닥났나요, 친구?',
  },
  'how-many-eggs': {
    fr: 'Au fait, tu as trouvé combien d’Easter Eggs ?',
    en: 'By the way, how many Easter Eggs have you found so far?',
    es: 'Por cierto, ¿cuántos Easter Eggs has encontrado ya?',
    de: 'Übrigens, wie viele Easter Eggs hast du schon gefunden?',
    it: 'A proposito, quanti Easter Egg hai trovato finora?',
    pt: 'Já agora, quantos Easter Eggs encontraste até agora?',
    nl: 'Trouwens, hoeveel Easter Eggs heb je al gevonden?',
    ja: 'そういえば、イースターエッグはいくつ見つけた？',
    zh: '话说，你到现在找到几个彩蛋了？',
    ko: '그나저나 이스터에그는 몇 개나 찾았어요?',
  },
  'share-food': {
    fr: 'Si t’es en train de manger devant ton écran, fais croquer !',
    en: 'If you’re eating in front of your screen, share a bite!',
    es: 'Si estás comiendo delante de la pantalla, ¡invita un poco!',
    de: 'Wenn du gerade vor dem Bildschirm isst, gib mal was ab!',
    it: 'Se stai mangiando davanti allo schermo, condividi un boccone!',
    pt: 'Se estás a comer em frente ao ecrã, partilha um bocadinho!',
    nl: 'Als je achter je scherm zit te eten, deel dan even mee!',
    ja: '画面の前で何か食べてるなら、ひと口ちょうだい！',
    zh: '要是你在屏幕前吃东西，分我一口呗！',
    ko: '화면 앞에서 뭐 먹고 있다면 한 입만 나눠줘요!',
  },
  'pizza-door': {
    fr: 'C’est quoi ton excuse ?\nUne pizza a toqué à la porte ?',
    en: 'What’s your excuse?\nDid a pizza knock on the door?',
    es: '¿Cuál es tu excusa?\n¿Ha llamado una pizza a la puerta?',
    de: 'Was ist deine Ausrede?\nHat eine Pizza an der Tür geklopft?',
    it: 'Qual è la tua scusa?\nHa bussato una pizza alla porta?',
    pt: 'Qual é a tua desculpa?\nUma pizza bateu à porta?',
    nl: 'Wat is je excuus?\nKlopte er een pizza aan de deur?',
    ja: '言い訳は何かな？\nピザがドアをノックしたとか？',
    zh: '你有什么借口？\n披萨来敲门了吗？',
    ko: '변명이 뭐예요?\n피자가 문이라도 두드렸나요?',
  },
  'walk-dog': {
    fr: 'Encore un qui est parti promener son chien sans prévenir.',
    en: 'Another one who went to walk the dog without saying a word.',
    es: 'Otro que se fue a pasear al perro sin avisar.',
    de: 'Schon wieder jemand, der wortlos mit dem Hund Gassi gegangen ist.',
    it: 'Un altro che è andato a portare fuori il cane senza avvisare.',
    pt: 'Mais um que foi passear o cão sem avisar.',
    nl: 'Weer iemand die zonder iets te zeggen de hond uitlaat.',
    ja: 'また黙って犬の散歩に出かけた人がいるよ。',
    zh: '又一个一声不吭遛狗去了的。',
    ko: '또 말도 없이 강아지 산책 나간 분이네.',
  },
  'poop-break': {
    fr: 'T’es parti faire caca ?',
    en: 'Did you go take a poop?',
    es: '¿Te fuiste al baño?',
    de: 'Bist du etwa auf dem Klo?',
    it: 'Sei andato in bagno?',
    pt: 'Foste à casa de banho?',
    nl: 'Ben je even naar de wc?',
    ja: 'もしかしてトイレ休憩？',
    zh: '你去蹲坑了吗？',
    ko: '혹시 화장실 가셨나요?',
  },
  bored: {
    fr: 'Je m’ennuie…',
    en: 'I’m bored…',
    es: 'Me aburro…',
    de: 'Mir ist langweilig…',
    it: 'Mi annoio…',
    pt: 'Estou aborrecido…',
    nl: 'Ik verveel me…',
    ja: '退屈だなぁ…',
    zh: '好无聊啊……',
    ko: '심심해 죽겠네…',
  },
  'blinking-clock': {
    fr: 'Ça ne t’ennuie pas, toi, cette horloge en haut qui clignote ?',
    en: 'Doesn’t that blinking clock up there bother you?',
    es: '¿A ti no te molesta ese reloj de ahí arriba parpadeando?',
    de: 'Stört dich diese blinkende Uhr da oben gar nicht?',
    it: 'Non ti dà fastidio quell’orologio lassù che lampeggia?',
    pt: 'Não te incomoda aquele relógio ali em cima a piscar?',
    nl: 'Stoort die knipperende klok daarboven je niet?',
    ja: '上でチカチカしてるあの時計、気にならないの？',
    zh: '上面那个一闪一闪的时钟，你不觉得烦吗？',
    ko: '저 위에서 깜빡이는 시계, 신경 안 쓰여요?',
  },
  'night-news': {
    fr: 'Tu as vu les infos ?\nCe soir, il va faire nuit !',
    en: 'Did you see the news?\nTonight, it’s going to get dark!',
    es: '¿Viste las noticias?\n¡Esta noche va a oscurecer!',
    de: 'Hast du die Nachrichten gesehen?\nHeute Abend wird es dunkel!',
    it: 'Hai visto il telegiornale?\nStasera farà buio!',
    pt: 'Viste as notícias?\nHoje à noite vai escurecer!',
    nl: 'Heb je het nieuws gezien?\nVanavond wordt het donker!',
    ja: 'ニュース見た？\n今夜は暗くなるらしいよ！',
    zh: '看新闻了吗？\n今晚天要黑了！',
    ko: '뉴스 봤어요?\n오늘 밤에는 어두워진대요!',
  },
  'admiring-me': {
    fr: 'Si ça se trouve,\ntu es en train de m’admirer…',
    en: 'Wait a second…\nAre you just sitting there admiring me?',
    es: 'Un momento…\n¿Estás ahí sentado admirándome?',
    de: 'Moment mal…\nSitzt du etwa nur da und bewunderst mich?',
    it: 'Aspetta un attimo…\nStai lì fermo ad ammirarmi?',
    pt: 'Espera lá…\nEstás aí parado a admirar-me?',
    nl: 'Wacht eens even…\nZit je me gewoon te bewonderen?',
    ja: 'ちょっと待って…\nまさか僕に見とれてるの？',
    zh: '等一下……\n你该不会正坐那儿欣赏我吧？',
    ko: '잠깐만요…\n설마 그냥 저를 감상하고 있는 거예요?',
  },
  handsome: {
    fr: 'Je sais que je suis beau gosse.',
    en: 'I know I’m ridiculously good-looking.',
    es: 'Sé que soy absurdamente guapo.',
    de: 'Ich weiß ja, dass ich unverschämt gut aussehe.',
    it: 'Lo so che sono irresistibilmente bello.',
    pt: 'Eu sei que sou absurdamente giraço.',
    nl: 'Ik weet dat ik belachelijk knap ben.',
    ja: '僕ってめちゃくちゃイケメンだもんね、知ってる。',
    zh: '我知道我帅得离谱。',
    ko: '제가 말도 안 되게 잘생긴 건 저도 알아요.',
  },
  'electricity-bill': {
    fr: 'Moi je pense à ta facture d’électricité, mon ami.',
    en: 'I’m just thinking about your electricity bill, my friend.',
    es: 'Solo pienso en tu factura de la luz, amigo.',
    de: 'Ich denke nur an deine Stromrechnung, mein Freund.',
    it: 'Penso solo alla tua bolletta della luce, amico mio.',
    pt: 'Estou só a pensar na tua conta da eletricidade, meu amigo.',
    nl: 'Ik denk gewoon aan je elektriciteitsrekening, mijn vriend.',
    ja: '電気代が心配になっちゃうよ、友よ。',
    zh: '我只是替你的电费账单担心啊，朋友。',
    ko: '친구야, 난 네 전기요금이 걱정돼서 그래.',
  },
  'like-making-me-wait': {
    fr: 'Ça te plaît de me faire attendre, hein ?',
    en: 'You enjoy keeping me waiting, huh?',
    es: 'Te encanta hacerme esperar, ¿eh?',
    de: 'Es macht dir wohl Spaß, mich warten zu lassen, oder?',
    it: 'Ti piace farmi aspettare, eh?',
    pt: 'Gostas de me fazer esperar, hein?',
    nl: 'Je vindt het leuk om me te laten wachten, hè?',
    ja: '僕を待たせるのが好きなんでしょ？',
    zh: '你就喜欢让我干等，是吧？',
    ko: '저를 기다리게 하는 걸 즐기시나 보네요?',
  },
  'roam-windows': {
    fr: 'Je vais sortir de la fenêtre et me balader dans ton Windows.',
    en: 'I’m about to climb out of this window and roam around your Windows.',
    es: 'Estoy a punto de salir de esta ventana y pasearme por tu Windows.',
    de: 'Ich klettere gleich aus diesem Fenster und spaziere durch dein Windows.',
    it: 'Sto per uscire da questa finestra e fare un giro nel tuo Windows.',
    pt: 'Estou quase a sair desta janela e passear pelo teu Windows.',
    nl: 'Ik klim zo uit dit venster en ga rondwandelen in jouw Windows.',
    ja: 'もうこのウィンドウから抜け出して、君のWindowsを散歩しちゃうからね。',
    zh: '我这就爬出这个窗口，去你的 Windows 里溜达一圈。',
    ko: '이 창 밖으로 기어 나와서 당신 Windows 구경 좀 하러 갈 거예요.',
  },
  'tired-of-waiting': {
    fr: 'Bon allez, j’en ai marre d’attendre.',
    en: 'Alright, I’m officially tired of waiting.',
    es: 'Bueno, ya me cansé oficialmente de esperar.',
    de: 'Okay, ich habe offiziell genug vom Warten.',
    it: 'Basta, sono ufficialmente stufo di aspettare.',
    pt: 'Pronto, fartei-me oficialmente de esperar.',
    nl: 'Oké, ik ben officieel klaar met wachten.',
    ja: 'よし、もう待つのはうんざりだ。',
    zh: '行了，我正式等烦了。',
    ko: '좋아요, 이제 기다리는 것도 공식적으로 지쳤어요.',
  },
  'go-to-bed': {
    fr: 'S’il n’y a personne, moi je vais me coucher.',
    en: 'If nobody’s here, I’m going to bed.',
    es: 'Si no hay nadie, me voy a dormir.',
    de: 'Wenn niemand da ist, gehe ich schlafen.',
    it: 'Se non c’è nessuno, me ne vado a dormire.',
    pt: 'Se não está ninguém, vou dormir.',
    nl: 'Als er niemand is, ga ik naar bed.',
    ja: '誰もいないなら、僕はもう寝るからね。',
    zh: '要是没人的话，我就去睡觉了。',
    ko: '아무도 없으면 저는 자러 갈게요.',
  },
  'dev-secret': {
    fr: 'J’ai un secret :\nmon développeur est un fétichiste des pieds,\nmais tu ne le dis à personne !',
    en: 'Got a secret:\nmy developer has a foot fetish,\njust don’t tell anyone!',
    es: 'Te cuento un secreto:\nmi desarrollador tiene fetiche por los pies,\n¡pero no se lo digas a nadie!',
    de: 'Ich verrate dir ein Geheimnis:\nMein Entwickler hat einen Fußfetisch,\naber sag es niemandem weiter!',
    it: 'Ti svelo un segreto:\nil mio sviluppatore ha un feticcio per i piedi,\nma non dirlo a nessuno!',
    pt: 'Tenho um segredo:\no meu programador tem fetiche por pés,\nmas não contes a ninguém!',
    nl: 'Ik heb een geheimpje:\nmijn ontwikkelaar heeft een voetfetisj,\nmaar zeg het tegen niemand!',
    ja: '秘密を教えてあげる：\n僕の開発者は足フェチなんだ、\nでも誰にも言っちゃダメだよ！',
    zh: '告诉你个秘密：\n我的开发者是个足控，\n可千万别告诉别人！',
    ko: '비밀 하나 알려줄게요:\n제 개발자는 발 페티시가 있어요,\n아무한테도 말하지 마세요!',
  },
};

const ALL_SPRITES = [walk1Raw, walk2Raw, wallBodyRaw, wallFootRaw];

function isBusyForIdle(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.hidden) return true;
  if (document.documentElement.getAttribute('data-has-audio') === 'true') return true;
  if (audioEngine.isPlaying || audioEngine.isRecording) return true;
  if (document.querySelector('.zonyx-tuto-backdrop, .zonyx-angry-overlay')) {
    return true;
  }
  return false;
}

export const IdleMascotSonic: React.FC = () => {
  const { lang } = useI18n();
  const walk1Img = useVaultUrl(walk1Raw, 'image/webp') ?? '';
  const walk2Img = useVaultUrl(walk2Raw, 'image/webp') ?? '';
  const wallBodyImg = useVaultUrl(wallBodyRaw, 'image/webp') ?? '';
  const wallFootImg = useVaultUrl(wallFootRaw, 'image/webp') ?? '';
  const [phase, setPhase] = useState<SonicPhase>('hidden');
  const [walkStep, setWalkStep] = useState<0 | 1>(0);
  const [showBubble, setShowBubble] = useState(false);
  const [activeLine, setActiveLine] = useState<IdleMonologueLine>(IDLE_MONOLOGUE[0]);

  const phaseRef = useRef<SonicPhase>('hidden');
  phaseRef.current = phase;

  const idleTimerRef = useRef<number | null>(null);
  const phaseTimerRef = useRef<number | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  // Preload all 4 decoded sprites upfront for zero-flicker transitions
  useEffect(() => {
    ALL_SPRITES.forEach((raw) => {
      void resolveVaultUrl(raw, 'image/webp').then((src) => {
        const img = new Image();
        img.src = src;
      }).catch(() => {});
    });
  }, []);

  // Global 30s inactivity watcher + immediate turnaround on mouse/key activity
  useEffect(() => {
    const clearIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    const scheduleIdle = () => {
      clearIdleTimer();
      idleTimerRef.current = window.setTimeout(() => {
        if (isBusyForIdle()) {
          scheduleIdle();
          return;
        }
        if (phaseRef.current === 'hidden') {
          setPhase('entering');
        }
      }, IDLE_TRIGGER_MS);
    };

    const triggerActivity = () => {
      const current = phaseRef.current;
      if (current === 'entering' || current === 'waiting') {
        setShowBubble(false);
        setPhase('leaving');
      }
      scheduleIdle();
    };

    const onPointerMove = (event: PointerEvent) => {
      const prev = lastPointerRef.current;
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      if (!prev) return;
      if (Math.hypot(event.clientX - prev.x, event.clientY - prev.y) >= 4) {
        triggerActivity();
      }
    };

    const onImmediateActivity = () => triggerActivity();

    const dismissIfBusy = () => {
      if (isBusyForIdle()) {
        if (phaseRef.current === 'entering' || phaseRef.current === 'waiting') {
          setShowBubble(false);
          setPhase('leaving');
        }
        scheduleIdle();
      }
    };

    const playbackWatch = window.setInterval(dismissIfBusy, 1000);
    const audioAttrObserver = new MutationObserver(dismissIfBusy);
    audioAttrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-has-audio'],
    });

    scheduleIdle();
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onImmediateActivity, true);
    window.addEventListener('keydown', onImmediateActivity, true);
    window.addEventListener('wheel', onImmediateActivity, { passive: true });
    window.addEventListener('touchstart', onImmediateActivity, { passive: true });
    document.addEventListener('visibilitychange', onImmediateActivity);

    return () => {
      clearIdleTimer();
      window.clearInterval(playbackWatch);
      audioAttrObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onImmediateActivity, true);
      window.removeEventListener('keydown', onImmediateActivity, true);
      window.removeEventListener('wheel', onImmediateActivity);
      window.removeEventListener('touchstart', onImmediateActivity);
      document.removeEventListener('visibilitychange', onImmediateActivity);
    };
  }, []);

  // Phase animation driver (walk in -> static wall lean + 60fps foot tap + bubble -> walk out)
  useEffect(() => {
    if (phaseTimerRef.current !== null) {
      window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = null;
    }
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current);
      bubbleTimerRef.current = null;
    }

    if (phase === 'hidden') {
      setShowBubble(false);
      setActiveLine(IDLE_MONOLOGUE[0]);
      return;
    }

    if (phase === 'entering') {
      setShowBubble(false);
      setActiveLine(IDLE_MONOLOGUE[0]);
      setWalkStep(0);
      const stepInterval = window.setInterval(() => {
        setWalkStep((prev) => (prev === 0 ? 1 : 0));
      }, WALK_STEP_ENTER_MS);

      phaseTimerRef.current = window.setTimeout(() => {
        window.clearInterval(stepInterval);
        setPhase('waiting');
      }, WALK_ENTER_MS);

      return () => {
        window.clearInterval(stepInterval);
        if (phaseTimerRef.current !== null) {
          window.clearTimeout(phaseTimerRef.current);
          phaseTimerRef.current = null;
        }
      };
    }

    if (phase === 'waiting') {
      let cancelled = false;
      discoverEasterEgg('idle-sonic');

      const showLineAt = (idx: number) => {
        if (cancelled) return;
        const line = IDLE_MONOLOGUE[idx] ?? IDLE_MONOLOGUE[0];
        setActiveLine(line);
        setShowBubble(true);

        bubbleTimerRef.current = window.setTimeout(() => {
          if (cancelled) return;
          setShowBubble(false);
          const isLast = idx >= IDLE_MONOLOGUE.length - 1;
          const nextIdx = isLast ? 0 : idx + 1;
          const pauseMs = isLast ? SPEECH_BUBBLE_LOOP_GAP_MS : SPEECH_BUBBLE_GAP_MS;

          bubbleTimerRef.current = window.setTimeout(() => {
            showLineAt(nextIdx);
          }, pauseMs);
        }, SPEECH_BUBBLE_SHOW_MS);
      };

      bubbleTimerRef.current = window.setTimeout(() => {
        showLineAt(0);
      }, SPEECH_BUBBLE_DELAY_MS);

      return () => {
        cancelled = true;
        if (bubbleTimerRef.current !== null) {
          window.clearTimeout(bubbleTimerRef.current);
          bubbleTimerRef.current = null;
        }
      };
    }

    if (phase === 'leaving') {
      setShowBubble(false);
      setWalkStep(0);
      const stepInterval = window.setInterval(() => {
        setWalkStep((prev) => (prev === 0 ? 1 : 0));
      }, WALK_STEP_LEAVE_MS);

      phaseTimerRef.current = window.setTimeout(() => {
        window.clearInterval(stepInterval);
        setPhase('hidden');
      }, WALK_LEAVE_MS);

      return () => {
        window.clearInterval(stepInterval);
        if (phaseTimerRef.current !== null) {
          window.clearTimeout(phaseTimerRef.current);
          phaseTimerRef.current = null;
        }
      };
    }
  }, [phase]);

  if (phase === 'hidden' || typeof document === 'undefined') return null;

  const lineText = IDLE_LINE_TEXT[activeLine.id]?.[lang] ?? activeLine.en;
  const altText = IDLE_ALT[lang];
  const isWalking = phase === 'entering' || phase === 'leaving';

  return createPortal(
    <div
      className={`zonyx-sonic-stage is-${phase}${isWalking && walkStep === 1 ? ' is-step-lift' : ''}`}
      aria-hidden={!showBubble}
    >
      {phase === 'waiting' && (
        <div
          role="status"
          aria-live="polite"
          data-zonyx-idle-line={activeLine.id}
          aria-label={`${altText} : ${lineText}`}
          className={`zonyx-sonic-bubble${showBubble ? ' is-visible' : ''}`}
        >
          <span>{lineText}</span>
        </div>
      )}

      <span className={`zonyx-sonic-shadow${phase === 'waiting' ? ' is-wall' : ''}`} />

      {isWalking ? (
        <img
          src={walkStep === 0 ? walk1Img : walk2Img}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          className="zonyx-sonic-sprite"
        />
      ) : (
        <div className="zonyx-sonic-wall-rig">
          <img
            src={wallBodyImg}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="zonyx-sonic-wall-body"
          />
          <img
            src={wallFootImg}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="zonyx-sonic-wall-foot"
            style={{
              transformOrigin: `${WALL_ANKLE_PIVOT.xPct}% ${WALL_ANKLE_PIVOT.yPct}%`,
            }}
          />
        </div>
      )}
    </div>,
    document.body
  );
};
