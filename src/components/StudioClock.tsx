import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LANGUAGE_BY_CODE, useI18n, type Lang } from '../i18n';
import { createClockJokeDeck, type ClockJoke } from '../utils/clockJokes.mjs';
import { discoverEasterEgg } from '../utils/easterEggTracker.mjs';
import { getAppPrefs } from '../utils/appPrefs';
import { formatStudioDate } from '../utils/studioDate.mjs';
import './studioClock.css';

interface ClockParts {
  dateText: string;
  hh: string;
  mm: string;
  ss: string;
  tickEven: boolean;
  iso: string;
}

interface BubbleAnchor {
  rightPx: number;
  topPx: number;
  arrowRightPx: number;
}

const BUBBLE_HOLD_MS = 4000;
const BUBBLE_EXIT_MS = 240;
const BOOP_MS = 340;

function readSystemLocale(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return navigator.languages?.[0] || navigator.language || undefined;
}

function readSystemTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

const CLOCK_ARIA: Record<Lang, (hh: string, mm: string, ss: string) => string> = {
  fr: (hh, mm, ss) => `Heure locale ${hh}:${mm}:${ss}`,
  en: (hh, mm, ss) => `Local time ${hh}:${mm}:${ss}`,
  es: (hh, mm, ss) => `Hora local ${hh}:${mm}:${ss}`,
  de: (hh, mm, ss) => `Ortszeit ${hh}:${mm}:${ss}`,
  it: (hh, mm, ss) => `Ora locale ${hh}:${mm}:${ss}`,
  pt: (hh, mm, ss) => `Hora local ${hh}:${mm}:${ss}`,
  nl: (hh, mm, ss) => `Lokale tijd ${hh}:${mm}:${ss}`,
  ja: (hh, mm, ss) => `現在時刻 ${hh}:${mm}:${ss}`,
  zh: (hh, mm, ss) => `本地时间 ${hh}:${mm}:${ss}`,
  ko: (hh, mm, ss) => `현지 시각 ${hh}:${mm}:${ss}`,
};

const CLOCK_JOKE_TEXT: Record<string, Record<Lang, string>> = {
  hurry: {
    fr: 'Qu’est-ce qu’il y a ? Tu es pressé ?',
    en: 'What’s up? In a hurry?',
    es: '¿Qué pasa? ¿Tienes prisa?',
    de: 'Was ist los? Hast du es eilig?',
    it: 'Che c’è? Hai fretta?',
    pt: 'O que se passa? Estás com pressa?',
    nl: 'Wat is er? Heb je haast?',
    ja: 'どうしたの？急いでるの？',
    zh: '怎么了？赶时间吗？',
    ko: '무슨 일이에요? 급해요?',
  },
  date: {
    fr: 'Tu as un rendez-vous ?',
    en: 'Got a hot date or something?',
    es: '¿Tienes una cita o algo?',
    de: 'Hast du etwa ein Date?',
    it: 'Hai un appuntamento importante?',
    pt: 'Tens um encontro marcado?',
    nl: 'Heb je een afspraakje of zo?',
    ja: 'デートの予定でもあるの？',
    zh: '有约会吗？',
    ko: '데이트 약속이라도 있나요?',
  },
  useless: {
    fr: 'Tu sais que ça sert à rien de cliquer sur l’horloge ?',
    en: 'You know clicking the clock does literally nothing, right?',
    es: 'Sabes que hacer clic en el reloj no sirve absolutamente de nada, ¿verdad?',
    de: 'Du weißt schon, dass Klicken auf die Uhr absolut nichts bringt, oder?',
    it: 'Lo sai che cliccare sull’orologio non fa letteralmente nulla, vero?',
    pt: 'Sabes que clicar no relógio não faz rigorosamente nada, certo?',
    nl: 'Je weet toch dat klikken op de klok letterlijk niets doet?',
    ja: '時計をクリックしても本当に何も起きないって知ってるよね？',
    zh: '你知道点时钟其实啥用都没有吧？',
    ko: '시계를 클릭해도 아무 일도 안 일어난다는 거 알죠?',
  },
  'not-a-toy': {
    fr: 'Ceci n’est pas un jouet.',
    en: 'This is not a toy.',
    es: 'Esto no es un juguete.',
    de: 'Das ist kein Spielzeug.',
    it: 'Questo non è un giocattolo.',
    pt: 'Isto não é um brinquedo.',
    nl: 'Dit is geen speelgoed.',
    ja: 'これはおもちゃじゃないよ。',
    zh: '这不是玩具。',
    ko: '이건 장난감이 아니에요.',
  },
  tickles: {
    fr: 'Arrête, tu me chatouilles !',
    en: 'Hey, stop! That tickles!',
    es: '¡Para, me haces cosquillas!',
    de: 'Hey, hör auf! Das kitzelt!',
    it: 'Ehi, smettila! Mi fai il solletico!',
    pt: 'Ei, para! Isso faz cócegas!',
    nl: 'Hé, stop! Dat kietelt!',
    ja: 'やめて、くすぐったいってば！',
    zh: '别闹，好痒啊！',
    ko: '잠깐, 간지러워요!',
  },
  'focus-music': {
    fr: 'Concentre-toi sur la musique.',
    en: 'Focus on the music.',
    es: 'Concéntrate en la música.',
    de: 'Konzentrier dich auf die Musik.',
    it: 'Concentrati sulla musica.',
    pt: 'Concentra-te na música.',
    nl: 'Concentreer je op de muziek.',
    ja: '音楽に集中して。',
    zh: '专心做音乐吧。',
    ko: '음악에 집중하세요.',
  },
  'how-do-you-feel': {
    fr: 'Tu as cliqué… du coup tu te sens comment ?',
    en: 'You clicked it… so how do you feel now?',
    es: 'Hiciste clic… ¿y ahora cómo te sientes?',
    de: 'Du hast geklickt… und wie fühlst du dich jetzt?',
    it: 'Hai cliccato… e adesso come ti senti?',
    pt: 'Clicaste… e agora como te sentes?',
    nl: 'Je hebt geklikt… en hoe voel je je nu?',
    ja: 'クリックしたね…で、今の気分は？',
    zh: '你点完啦……现在感觉如何？',
    ko: '클릭하셨는데… 기분이 어떠세요?',
  },
  'click-on-you': {
    fr: 'Ça te plairait que je te clique dessus ?',
    en: 'How would you like it if I clicked on you?',
    es: '¿Te gustaría que te hiciera clic encima?',
    de: 'Wie würdest du es finden, wenn ich dich anklicke?',
    it: 'Ti piacerebbe se cliccassi su di te?',
    pt: 'Gostavas que eu clicasse em ti?',
    nl: 'Zou jij het leuk vinden als ik op jou klikte?',
    ja: '僕が君をクリックしたらどう思う？',
    zh: '要是我也一直点你，你乐意吗？',
    ko: '제가 당신을 자꾸 클릭하면 좋겠어요?',
  },
  'easter-eggs': {
    fr: 'Tu sais que le logiciel est truffé d’Easter Eggs ?',
    en: 'You know this app is packed with Easter Eggs, right?',
    es: 'Sabes que este programa está lleno de Easter Eggs, ¿verdad?',
    de: 'Du weißt schon, dass diese App voller Easter Eggs steckt, oder?',
    it: 'Lo sai che questo software è pieno di Easter Egg, vero?',
    pt: 'Sabes que este programa está cheio de Easter Eggs, não sabes?',
    nl: 'Je weet toch dat deze app vol zit met Easter Eggs?',
    ja: 'このアプリ、イースターエッグだらけなの知ってる？',
    zh: '你知道这个软件里藏了一堆彩蛋吧？',
    ko: '이 앱에 이스터에그가 가득 숨겨져 있다는 거 아시죠?',
  },
  'time-passes': {
    fr: 'Spoiler : le temps passe même si tu ne cliques pas.',
    en: 'Spoiler: time still passes even if you don’t click.',
    es: 'Spoiler: el tiempo pasa igual aunque no hagas clic.',
    de: 'Spoiler: Die Zeit vergeht auch, wenn du nicht klickst.',
    it: 'Spoiler: il tempo passa anche se non clicchi.',
    pt: 'Spoiler: o tempo passa na mesma mesmo sem clicares.',
    nl: 'Spoiler: de tijd tikt ook gewoon door als je niet klikt.',
    ja: 'ネタバレ：クリックしなくても時間は進むよ。',
    zh: '剧透：就算你不点，时间也在走。',
    ko: '스포일러: 클릭 안 해도 시간은 흘러요.',
  },
  'not-play': {
    fr: 'Hé ! Je ne suis pas un bouton Play.',
    en: 'Hey! I’m not a Play button.',
    es: '¡Eh! No soy un botón de Play.',
    de: 'Hey! Ich bin kein Play-Button.',
    it: 'Ehi! Non sono un pulsante Play.',
    pt: 'Ei! Eu não sou um botão Play.',
    nl: 'Hé! Ik ben geen Play-knop.',
    ja: 'ちょっと！僕は再生ボタンじゃないよ。',
    zh: '喂！我又不是播放按钮。',
    ko: '이봐요! 전 재생 버튼이 아니에요.',
  },
  'master-itself': {
    fr: 'Ton mix ne va pas se masteriser tout seul !',
    en: 'Your mix isn’t going to master itself!',
    es: '¡Tu mezcla no se va a masterizar sola!',
    de: 'Dein Mix mastert sich nicht von selbst!',
    it: 'Il tuo mix non si masterizzerà da solo!',
    pt: 'A tua mistura não se vai masterizar sozinha!',
    nl: 'Je mix gaat zichzelf echt niet masteren!',
    ja: 'ミックスは勝手にマスタリングされないよ！',
    zh: '你的混音可不会自己完成母带！',
    ko: '믹스가 알아서 마스터링되진 않아요!',
  },
  'sneak-bass': {
    fr: 'Encore un clic et j’ajoute +12 dB de basse en traître.',
    en: 'One more click and I’m sneaking +12 dB of bass onto your track.',
    es: 'Un clic más y te meto +12 dB de graves a traición.',
    de: 'Noch ein Klick und ich schmuggle heimlich +12 dB Bass in deinen Track.',
    it: 'Un altro clic e ti infilo di nascosto +12 dB di bassi nella traccia.',
    pt: 'Mais um clique e meto-te +12 dB de graves às escondidas.',
    nl: 'Nog één klik en ik smokkel stiekem +12 dB bas op je track.',
    ja: 'もう一回クリックしたら、こっそり低音を+12 dB足しちゃうぞ。',
    zh: '再点一下我就偷偷给你音轨加 +12 dB 低音。',
    ko: '한 번만 더 클릭하면 트랙에 몰래 저음 +12 dB 올려버릴 거예요.',
  },
  'hold-horses': {
    fr: 'Minute papillon, j’affiche déjà les secondes !',
    en: 'Hold your horses, I’m already showing the seconds!',
    es: '¡Tranquilo, que ya muestro hasta los segundos!',
    de: 'Immer mit der Ruhe, ich zeige doch schon die Sekunden an!',
    it: 'Calma, mostro già anche i secondi!',
    pt: 'Calma aí, já estou a mostrar os segundos!',
    nl: 'Rustig aan, ik laat de seconden al zien!',
    ja: '落ち着いて、もう秒まで表示してるんだから！',
    zh: '别急呀，我都已经显示到秒了！',
    ko: '진정하세요, 이미 초 단위까지 보여주고 있잖아요!',
  },
  'zonyx-watching': {
    fr: 'ZØNYX te regarde cliquer dans le vide…',
    en: 'ZØNYX is watching you click on thin air…',
    es: 'ZØNYX te está viendo hacer clic en la nada…',
    de: 'ZØNYX sieht dir dabei zu, wie du ins Leere klickst…',
    it: 'ZØNYX ti sta guardando cliccare nel vuoto…',
    pt: 'O ZØNYX está a ver-te clicar no vazio…',
    nl: 'ZØNYX kijkt toe hoe je op niets staat te klikken…',
    ja: 'ZØNYXが虚空をクリックする君を見つめている…',
    zh: 'ZØNYX正看着你在那儿对着空气狂点……',
    ko: 'ZØNYX가 허공을 클릭하는 당신을 지켜보고 있어요…',
  },
  'rewind-cut': {
    fr: 'Non, je ne peux pas remonter le temps sur ce mauvais cut.',
    en: 'Nope, I can’t turn back time on that bad cut.',
    es: 'No, no puedo retroceder el tiempo para arreglar ese mal corte.',
    de: 'Nein, ich kann die Zeit für diesen miesen Schnitt nicht zurückdrehen.',
    it: 'No, non posso tornare indietro nel tempo per quel taglio sbagliato.',
    pt: 'Não, não consigo voltar atrás no tempo para corrigir esse corte.',
    nl: 'Nee, ik kan de tijd niet terugdraaien voor die slechte knip.',
    ja: '残念、その失敗カットの時間を巻き戻すことはできないよ。',
    zh: '不行，我可没法把那刀剪坏的时光倒流回去。',
    ko: '아니요, 그 망친 편집으로 시간을 되돌릴 수는 없어요.',
  },
  'atomic-quartz': {
    fr: 'Attention, tu vas dérégler mon quartz atomique.',
    en: 'Careful, you’re going to throw off my atomic quartz.',
    es: 'Cuidado, vas a desajustar mi cuarzo atómico.',
    de: 'Vorsicht, du bringst meinen Atomquarz aus dem Takt.',
    it: 'Attento, mi stari il quarzo atomico.',
    pt: 'Cuidado, vais desafinar o meu quartzo atómico.',
    nl: 'Pas op, je ontregelt mijn atoomkwarts.',
    ja: '気をつけて、僕の原子クォーツが狂っちゃうよ。',
    zh: '小心点，你会把我的原子石英振歪的。',
    ko: '조심해요, 제 원자 쿼츠가 어긋나겠어요.',
  },
  'drop-a-hit': {
    fr: 'C’est l’heure de sortir un tube, pas de m’embêter.',
    en: 'It’s time to drop a hit, not poke the clock.',
    es: 'Es hora de sacar un temazo, no de molestar al reloj.',
    de: 'Zeit, einen Hit rauszuhauen, nicht die Uhr zu ärgern.',
    it: 'È ora di sfornare una hit, non di stuzzicare l’orologio.',
    pt: 'Está na hora de lançar um êxito, não de chatear o relógio.',
    nl: 'Tijd om een hit te maken, niet om de klok te porren.',
    ja: '時計をつつく時間じゃなくて、ヒット曲を作る時間だよ。',
    zh: '现在是出神曲的时候，不是戳时钟的时候。',
    ko: '시계를 찌를 때가 아니라 히트곡을 뽑을 시간이에요.',
  },
  'bpm-or-poking': {
    fr: 'Tu cherches un BPM ou tu m’espionnes ?',
    en: 'Looking for a BPM or just poking me?',
    es: '¿Buscas un BPM o solo me estás pinchando?',
    de: 'Suchst du einen BPM oder piekst du mich nur?',
    it: 'Stai cercando un BPM o mi stai solo stuzzicando?',
    pt: 'Estás à procura de um BPM ou só a picar-me?',
    nl: 'Zoek je een BPM of zit je me gewoon te porren?',
    ja: 'BPMを探してるの？それとも僕をつついてるだけ？',
    zh: '你是在测 BPM，还是单纯在戳我？',
    ko: 'BPM을 찾는 거예요, 그냥 저를 찌르는 거예요?',
  },
  'pizza-timer': {
    fr: 'Promis, je ne sonne pas quand ta pizza est prête.',
    en: 'I promise I won’t beep when your pizza is ready.',
    es: 'Te prometo que no pitaré cuando esté lista tu pizza.',
    de: 'Versprochen, ich piepse nicht, wenn deine Pizza fertig ist.',
    it: 'Prometto che non suonerò quando la tua pizza sarà pronta.',
    pt: 'Prometo que não apito quando a tua pizza estiver pronta.',
    nl: 'Beloofd, ik piep niet wanneer je pizza klaar is.',
    ja: '約束するよ、ピザが焼けても僕は鳴らないからね。',
    zh: '我保证披萨烤好了我也不会响的。',
    ko: '약속할게요, 피자가 다 돼도 알람 안 울릴 거예요.',
  },
  'zero-productivity': {
    fr: 'Clic détecté. Productivité : 0 %.',
    en: 'Click detected. Productivity: 0%.',
    es: 'Clic detectado. Productividad: 0 %.',
    de: 'Klick erkannt. Produktivität: 0 %.',
    it: 'Clic rilevato. Produttività: 0%.',
    pt: 'Clique detetado. Produtividade: 0%.',
    nl: 'Klik gedetecteerd. Productiviteit: 0%.',
    ja: 'クリック検出。生産性：0%。',
    zh: '检测到点击。生产力：0%。',
    ko: '클릭 감지됨. 생산성: 0%.',
  },
  'counting-ms': {
    fr: 'Chut… je compte les millisecondes, tu me fais perdre le fil !',
    en: 'Shh… I’m counting milliseconds, you’re making me lose track!',
    es: 'Chist… estoy contando milisegundos, ¡me haces perder la cuenta!',
    de: 'Pst… ich zähle Millisekunden, du bringst mich raus!',
    it: 'Shh… sto contando i millisecondi, mi fai perdere il conto!',
    pt: 'Psiu… estou a contar milissegundos, fazes-me perder a conta!',
    nl: 'Sst… ik tel milliseconden, je brengt me in de war!',
    ja: 'しーっ…ミリ秒を数えてるんだから、気が散るよ！',
    zh: '嘘……我在数毫秒呢，别打断我！',
    ko: '쉿… 밀리초 세고 있는데 헷갈리게 하지 마요!',
  },
  'scope-hint': {
    fr: 'Tu as essayé de cliquer à gauche et à droite sur l’oscillo ? Je dis ça…',
    en: 'Ever tried clicking left and right on the scope? Just saying…',
    es: '¿Has probado a hacer clic a izquierda y derecha en el osciloscopio? Solo digo…',
    de: 'Schon mal links und rechts auf das Oszilloskop geklickt? Ich sag ja nur…',
    it: 'Hai mai provato a cliccare a sinistra e a destra sull’oscilloscopio? Così, per dire…',
    pt: 'Já experimentaste clicar à esquerda e à direita no osciloscópio? Só a dizer…',
    nl: 'Ooit links en rechts op de oscilloscoop geklikt? Ik zeg maar wat…',
    ja: 'オシロスコープの左右をクリックしてみたことある？ただ言ってみただけだけど…',
    zh: '你试过在示波器左边和右边点来点去吗？我就随便说说……',
    ko: '오실로스코프 왼쪽 오른쪽을 눌러보신 적 있나요? 그냥 해본 말이에요…',
  },
  'work-in-peace': {
    fr: 'Zéro bug ici, juste une horloge qui veut travailler tranquille.',
    en: 'Zero bugs here, just a clock trying to do its job in peace.',
    es: 'Cero fallos aquí, solo un reloj intentando trabajar en paz.',
    de: 'Keine Bugs hier, nur eine Uhr, die in Ruhe arbeiten will.',
    it: 'Zero bug qui, solo un orologio che vuole lavorare in pace.',
    pt: 'Zero bugs por aqui, só um relógio a querer trabalhar em paz.',
    nl: 'Nul bugs hier, gewoon een klok die rustig haar werk wil doen.',
    ja: 'バグなんてないよ、ただ静かに働きたいだけの時計さ。',
    zh: '这里零 Bug，只是一个想安安静静上班的时钟。',
    ko: '버그는 없어요, 그저 평화롭게 일하고 싶은 시계일 뿐이에요.',
  },
  'clock-30-hint': {
    fr: 'Dans les paramètres, tu as bien cliqué sur détecter les cartes son ?',
    en: 'In Settings, did you try clicking Detect sound cards?',
    es: 'En Ajustes, ¿has probado a hacer clic en Detectar tarjetas de sonido?',
    de: 'Hast du in den Einstellungen mal auf Soundkarten erkennen geklickt?',
    it: 'Nelle Impostazioni, hai provato a cliccare su Rileva schede audio?',
    pt: 'Nas Definições, já experimentaste clicar em Detetar placas de som?',
    nl: 'Heb je in Instellingen al eens op Geluidskaarten detecteren geklikt?',
    ja: '設定画面で「サウンドカードを検出」をクリックしてみた？',
    zh: '在设置里，你试过点“检测声卡”吗？',
    ko: '설정에서 사운드 카드 감지를 눌러보셨나요?',
  },
};

function readClockParts(lang: Lang, now = new Date()): ClockParts {
  const dd = String(now.getDate()).padStart(2, '0');
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  const dateText = formatStudioDate(
    now,
    readSystemLocale() ?? LANGUAGE_BY_CODE[lang].locale,
    readSystemTimeZone(),
    lang === 'fr' ? 'fr' : 'en'
  );
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return {
    dateText,
    hh,
    mm,
    ss,
    tickEven: now.getSeconds() % 2 === 0,
    iso: `${yyyy}-${mo}-${dd}T${hh}:${mm}:${ss}`,
  };
}

export const StudioClock: React.FC = () => {
  const { lang } = useI18n();
  const [clock, setClock] = useState<ClockParts>(() => readClockParts(lang));
  const [activeJoke, setActiveJoke] = useState<ClockJoke | null>(null);
  const [bubblePhase, setBubblePhase] = useState<'in' | 'out'>('in');
  const [popKey, setPopKey] = useState(0);
  const [booped, setBooped] = useState(false);
  const [anchor, setAnchor] = useState<BubbleAnchor | null>(null);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const deckRef = useRef<ReturnType<typeof createClockJokeDeck> | null>(null);
  const holdTimerRef = useRef<number>(0);
  const exitTimerRef = useRef<number>(0);
  const boopTimerRef = useRef<number>(0);
  const clickCountRef = useRef<number>(0);

  if (!deckRef.current) {
    deckRef.current = createClockJokeDeck();
  }

  useEffect(() => {
    let timerId = 0;
    const sync = () => {
      const now = new Date();
      setClock(readClockParts(lang, now));
      const delay = Math.max(50, 1000 - now.getMilliseconds() + 15);
      timerId = window.setTimeout(sync, delay);
    };
    sync();
    return () => window.clearTimeout(timerId);
  }, [lang]);

  const clearBubbleTimers = useCallback(() => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = 0;
    }
    if (exitTimerRef.current) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = 0;
    }
  }, []);

  const dismissBubble = useCallback(() => {
    clearBubbleTimers();
    setBubblePhase('out');
    exitTimerRef.current = window.setTimeout(() => {
      setActiveJoke(null);
      exitTimerRef.current = 0;
    }, BUBBLE_EXIT_MS);
  }, [clearBubbleTimers]);

  const measureAnchor = useCallback(() => {
    const el = buttonRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return;
    const rightPx = Math.max(8, Math.round(window.innerWidth - box.right));
    const clockCenterFromRight = window.innerWidth - (box.left + box.width / 2);
    const arrowRightPx = Math.max(18, Math.round(clockCenterFromRight - rightPx - 5));
    setAnchor({
      rightPx,
      topPx: Math.round(box.bottom + 10),
      arrowRightPx,
    });
  }, []);

  useLayoutEffect(() => {
    if (!activeJoke) return;
    measureAnchor();
    window.addEventListener('resize', measureAnchor);
    window.addEventListener('scroll', measureAnchor, true);
    return () => {
      window.removeEventListener('resize', measureAnchor);
      window.removeEventListener('scroll', measureAnchor, true);
    };
  }, [activeJoke, measureAnchor]);

  useEffect(() => {
    if (!activeJoke) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissBubble();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeJoke, dismissBubble]);

  useEffect(() => {
    return () => {
      clearBubbleTimers();
      if (boopTimerRef.current) window.clearTimeout(boopTimerRef.current);
    };
  }, [clearBubbleTimers]);

  const handleClockClick = useCallback(() => {
    if (getAppPrefs().disableEasterEggs) return;
    clickCountRef.current += 1;
    let nextJoke: ClockJoke | null | undefined;
    if (clickCountRef.current === 30) {
      discoverEasterEgg('clock-jokes');
      nextJoke = {
        id: 'clock-30-hint',
        fr: 'Dans les paramètres, tu as bien cliqué sur détecter les cartes son ?',
        en: 'In Settings, did you try clicking Detect sound cards?',
      };
    } else {
      nextJoke = deckRef.current?.next();
    }
    if (!nextJoke) return;

    clearBubbleTimers();
    if (boopTimerRef.current) {
      window.clearTimeout(boopTimerRef.current);
      boopTimerRef.current = 0;
    }

    setBooped(false);
    window.requestAnimationFrame(() => {
      setBooped(true);
      boopTimerRef.current = window.setTimeout(() => {
        setBooped(false);
        boopTimerRef.current = 0;
      }, BOOP_MS);
    });

    measureAnchor();
    setActiveJoke(nextJoke);
    setBubblePhase('in');
    setPopKey((k) => k + 1);

    holdTimerRef.current = window.setTimeout(() => {
      setBubblePhase('out');
      exitTimerRef.current = window.setTimeout(() => {
        setActiveJoke(null);
        exitTimerRef.current = 0;
      }, BUBBLE_EXIT_MS);
    }, BUBBLE_HOLD_MS);
  }, [clearBubbleTimers, measureAnchor]);

  const jokeLine = activeJoke
    ? (CLOCK_JOKE_TEXT[activeJoke.id]?.[lang] ?? activeJoke.en)
    : '';

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={handleClockClick}
        className={`zonyx-studio-clock${booped ? ' is-booped' : ''}`}
        data-zonyx-clock="digital"
        aria-label={CLOCK_ARIA[lang](clock.hh, clock.mm, clock.ss)}
      >
        <time dateTime={clock.iso} className="zonyx-studio-clock-readout font-mono-tabular">
          <span className="zonyx-clock-time-group">
            <span className="zonyx-clock-hm">{clock.hh}</span>
            <span className={`zonyx-clock-sep${clock.tickEven ? ' is-lit' : ''}`} aria-hidden="true">:</span>
            <span className="zonyx-clock-hm">{clock.mm}</span>
            <span className={`zonyx-clock-sep zonyx-clock-sep-sec${clock.tickEven ? ' is-lit' : ''}`} aria-hidden="true">:</span>
            <span className="zonyx-clock-sec">{clock.ss}</span>
          </span>
        </time>
      </button>

      {activeJoke && anchor && typeof document !== 'undefined'
        ? createPortal(
            <div
              key={popKey}
              role="status"
              aria-live="polite"
              data-zonyx-clock-bubble={activeJoke.id}
              onClick={dismissBubble}
              className={`zonyx-clock-bubble is-${bubblePhase}`}
              style={{
                right: `${anchor.rightPx}px`,
                top: `${anchor.topPx}px`,
              }}
            >
              <span
                className="zonyx-clock-bubble-arrow"
                style={{ right: `${anchor.arrowRightPx}px` }}
                aria-hidden="true"
              />
              <span className="zonyx-clock-bubble-text">{jokeLine}</span>
            </div>,
            document.body
          )
        : null}
    </>
  );
};
