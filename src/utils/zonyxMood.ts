import { useSyncExternalStore } from 'react';
import type { Lang } from '../i18n';
import morningStretchImg from '../vault/t3g9p2m5?url';
import morningCoffeeImg from '../vault/w7x1c4r6?url';
import lunchSandwichImg from '../vault/m5q8v3n9?url';
import dinnerPlateImg from '../vault/c2t7h5w4?url';
import lateYawnImg from '../vault/j9f4b1z8?url';
import nightCandleImg from '../vault/n8b5k7f2?url';
import { useVaultUrl } from './vault';
import {
  getMsUntilNextMascotMoodChange,
  resolveMascotMoodId,
  type MascotMoodId,
} from './zonyxSchedule.mjs';

export type { MascotMoodId };

export interface MascotMoodState {
  id: MascotMoodId;
  image: string | null;
  alt: Record<Lang, string>;
  thought: Record<Lang, string>;
}

const MOOD_CATALOG: Record<MascotMoodId, MascotMoodState> = {
  normal: {
    id: 'normal',
    image: null,
    alt: {
      fr: 'ZØNYX vous souhaite la bienvenue',
      en: 'ZØNYX welcomes you to the studio',
      es: 'ZØNYX te da la bienvenida al estudio',
      de: 'ZØNYX begrüßt dich im Studio',
      it: 'ZØNYX ti dà il benvenuto in studio',
      pt: 'ZØNYX dá-te as boas-vindas ao estúdio',
      nl: 'ZØNYX heet je welkom in de studio',
      ja: 'ZØNYX がスタジオへようこそと迎えています',
      zh: 'ZØNYX 欢迎你来到工作室',
      ko: 'ZØNYX가 스튜디오에 오신 것을 환영합니다',
    },
    thought: {
      fr: "Et c'est parti !",
      en: "Yeah let's go !",
      es: '¡Allá vamos!',
      de: 'Und los geht’s!',
      it: 'E si parte!',
      pt: 'Vamos a isso!',
      nl: 'En daar gaan we!',
      ja: 'よし、始めよう！',
      zh: '出发吧！',
      ko: '자, 시작해 볼까요!',
    },
  },
  'midnight-awake': {
    id: 'midnight-awake',
    image: lateYawnImg,
    alt: {
      fr: 'ZØNYX bâille en s’étirant après minuit',
      en: 'ZØNYX yawning and stretching past midnight',
      es: 'ZØNYX bosteza estirándose pasada la medianoche',
      de: 'ZØNYX gähnt und streckt sich nach Mitternacht',
      it: 'ZØNYX sbadiglia stiracchiandosi dopo mezzanotte',
      pt: 'ZØNYX boceja e espreguiça-se depois da meia-noite',
      nl: 'ZØNYX geeuwt en rekt zich uit na middernacht',
      ja: '真夜中を過ぎてあくびしながら伸びをする ZØNYX',
      zh: '午夜过后打着哈欠伸懒腰的 ZØNYX',
      ko: '자정이 지나 하품하며 기지개를 켜는 ZØNYX',
    },
    thought: {
      fr: 'Tu ne dors toujours pas ?',
      en: 'Still not asleep?',
      es: '¿Todavía no duermes?',
      de: 'Schläfst du immer noch nicht?',
      it: 'Non dormi ancora?',
      pt: 'Ainda não estás a dormir?',
      nl: 'Slaap je nog steeds niet?',
      ja: 'まだ寝てないの？',
      zh: '你还没睡呀？',
      ko: '아직도 안 자고 있어?',
    },
  },
  'night-candle': {
    id: 'night-candle',
    image: nightCandleImg,
    alt: {
      fr: 'ZØNYX les yeux mi-clos, bonnet de nuit sur la tête, tenant une bougie allumée',
      en: 'ZØNYX with half-closed sleepy eyes, wearing a nightcap and holding a lit candle',
      es: 'ZØNYX con ojos somnolientos, gorro de dormir y una vela encendida',
      de: 'ZØNYX mit müden Augen, Schlafmütze und einer brennenden Kerze',
      it: 'ZØNYX con occhi assonnati, berretto da notte e una candela accesa',
      pt: 'ZØNYX com olhos sonolentos, barrete de dormir e uma vela acesa',
      nl: 'ZØNYX met slaperige ogen, slaapmuts en een brandende kaars',
      ja: 'ナイトキャップをかぶり、ロウソクを持って眠そうな ZØNYX',
      zh: '戴着睡帽、手持蜡烛、睡眼朦胧的 ZØNYX',
      ko: '나이트캡을 쓰고 촛불을 든 채 졸린 눈을 한 ZØNYX',
    },
    thought: {
      fr: 'C’est trop tard pour moi, je vais me coucher.\nBonne nuit mon pote !',
      en: 'Way too late for me, I’m heading to bed.\nGood night buddy!',
      es: 'Es demasiado tarde para mí, me voy a dormir.\n¡Buenas noches amigo!',
      de: 'Viel zu spät für mich, ich gehe schlafen.\nGute Nacht Kumpel!',
      it: 'È troppo tardi per me, vado a dormire.\nBuonanotte amico!',
      pt: 'É tarde demais para mim, vou dormir.\nBoa noite amigo!',
      nl: 'Veel te laat voor mij, ik ga naar bed.\nWelterusten maat!',
      ja: 'もう遅すぎるから寝るね。\nおやすみ、相棒！',
      zh: '太晚了，我要去睡了。\n晚安，伙计！',
      ko: '너무 늦어서 난 먼저 잘게.\n잘 자, 친구!',
    },
  },
  'morning-stretch': {
    id: 'morning-stretch',
    image: morningStretchImg,
    alt: {
      fr: 'ZØNYX s’étire de bon matin avec son bonnet de nuit',
      en: 'ZØNYX stretching happily in the early morning wearing a nightcap',
      es: 'ZØNYX se estira feliz por la mañana con su gorro de dormir',
      de: 'ZØNYX streckt sich früh am Morgen fröhlich mit Schlafmütze',
      it: 'ZØNYX si stiracchia di buon mattino con il berretto da notte',
      pt: 'ZØNYX espreguiça-se de manhã cedo com o barrete de dormir',
      nl: 'ZØNYX rekt zich vrolijk uit in de vroege ochtend met zijn slaapmuts',
      ja: 'ナイトキャップのまま気持ちよく朝伸びをする ZØNYX',
      zh: '戴着睡帽在清晨开心伸懒腰的 ZØNYX',
      ko: '나이트캡을 쓴 채 이른 아침 상쾌하게 기지개를 켜는 ZØNYX',
    },
    thought: {
      fr: 'Bonjour mon ami, j’ai passé une bonne nuit à recharger mes accus.\nEt toi, tu as bien dormi ?',
      en: 'Good morning my friend, I had a great night recharging my batteries.\nDid you sleep well?',
      es: '¡Buenos días amigo! Pasé una gran noche recargando baterías.\n¿Has dormido bien?',
      de: 'Guten Morgen mein Freund, ich habe meine Akkus gut aufgeladen.\nHast du gut geschlafen?',
      it: 'Buongiorno amico, ho passato un’ottima notte a ricaricare le batterie.\nHai dormito bene?',
      pt: 'Bom dia amigo, passei uma ótima noite a recarregar baterias.\nDormiste bem?',
      nl: 'Goedemorgen vriend, ik heb mijn accu’s vannacht heerlijk opgeladen.\nHeb je goed geslapen?',
      ja: 'おはよう！ぐっすり充電できたよ。\nきみもよく眠れた？',
      zh: '早安朋友，昨晚把电池充得满满的！\n你睡得好吗？',
      ko: '좋은 아침이야! 밤새 배터리를 꽉 충전했어.\n너도 잘 잤니?',
    },
  },
  'morning-coffee': {
    id: 'morning-coffee',
    image: morningCoffeeImg,
    alt: {
      fr: 'ZØNYX savoure sa tasse de café fumant du matin',
      en: 'ZØNYX enjoying a steaming hot morning mug of coffee',
      es: 'ZØNYX disfruta de una taza de café caliente por la mañana',
      de: 'ZØNYX genießt eine dampfende Tasse Morgenkaffee',
      it: 'ZØNYX gusta la sua tazza di caffè fumante del mattino',
      pt: 'ZØNYX saboreia uma chávena de café quente pela manhã',
      nl: 'ZØNYX geniet van een dampende kop ochtendkoffie',
      ja: '湯気の立つ朝のコーヒーを楽しむ ZØNYX',
      zh: '正享用热气腾腾晨间咖啡的 ZØNYX',
      ko: '따뜻한 모닝 커피를 즐기는 ZØNYX',
    },
    thought: {
      fr: 'Un bon café pour démarrer la journée, il n’y a rien de tel !',
      en: 'A good coffee to kick off the day, nothing beats that!',
      es: '¡Un buen café para empezar el día, no hay nada mejor!',
      de: 'Ein guter Kaffee für den Start in den Tag – nichts geht darüber!',
      it: 'Un buon caffè per iniziare la giornata, non c’è niente di meglio!',
      pt: 'Um bom café para começar o dia, não há nada melhor!',
      nl: 'Een goede kop koffie om de dag te beginnen, niets gaat daarboven!',
      ja: '一日の始まりに美味しいコーヒー、最高だね！',
      zh: '用一杯好咖啡开启新的一天，再棒不过了！',
      ko: '하루를 시작하는 맛있는 커피 한 잔, 이보다 좋을 순 없지!',
    },
  },
  'lunch-sandwich': {
    id: 'lunch-sandwich',
    image: lunchSandwichImg,
    alt: {
      fr: 'ZØNYX tient un grand sandwich entre ses mains pour la pause déjeuner',
      en: 'ZØNYX holding a big lunch sandwich in both hands',
      es: 'ZØNYX sostiene un gran sándwich con ambas manos para el almuerzo',
      de: 'ZØNYX hält ein großes Mittagssandwich in beiden Händen',
      it: 'ZØNYX tiene un grande panino tra le mani per la pausa pranzo',
      pt: 'ZØNYX segura uma grande sandes com as duas mãos para o almoço',
      nl: 'ZØNYX houdt een grote lunchboterham vast met beide handen',
      ja: 'ランチに大きなサンドイッチを両手で持つ ZØNYX',
      zh: '午餐时间双手捧着大三明治的 ZØNYX',
      ko: '점심시간에 커다란 샌드위치를 두 손으로 들고 있는 ZØNYX',
    },
    thought: {
      fr: 'C’est l’heure de casser la croûte.\nBon appétit ma miche !',
      en: 'Time to grab a bite.\nEnjoy your meal buddy!',
      es: 'Hora de comer algo.\n¡Buen provecho amigo!',
      de: 'Zeit für eine Stärkung.\nGuten Appetit Kumpel!',
      it: 'È ora di mangiare un boccone.\nBuon appetito amico!',
      pt: 'Hora de comer qualquer coisa.\nBom apetite amigo!',
      nl: 'Tijd voor een hapje.\nEet smakelijk maat!',
      ja: 'お昼ごはんの時間だよ。\nおいしく食べてね！',
      zh: '到吃午饭的时间啦。\n祝你好胃口，伙计！',
      ko: '점심 먹을 시간이야.\n맛있게 먹어, 친구!',
    },
  },
  'dinner-plate': {
    id: 'dinner-plate',
    image: dinnerPlateImg,
    alt: {
      fr: 'ZØNYX tient son couteau et sa fourchette devant son assiette pour le dîner',
      en: 'ZØNYX holding a fork and knife ready for dinner in front of a plate',
      es: 'ZØNYX sostiene cuchillo y tenedor frente a su plato para cenar',
      de: 'ZØNYX hält Messer und Gabel bereit zum Abendessen vor einem Teller',
      it: 'ZØNYX tiene coltello e forchetta davanti al piatto per cena',
      pt: 'ZØNYX segura faca e garfo diante do prato para o jantar',
      nl: 'ZØNYX houdt mes en vork klaar voor het avondeten bij zijn bord',
      ja: 'ディナーのお皿の前でナイフとフォークを持つ ZØNYX',
      zh: '晚餐餐盘前手拿刀叉准备开动的 ZØNYX',
      ko: '저녁 식사 접시 앞에서 포크와 나이프를 들고 있는 ZØNYX',
    },
    thought: {
      fr: 'Je me régale. Et toi ?',
      en: 'This is delicious. How about you?',
      es: 'Qué rico está. ¿Y tú?',
      de: 'Das schmeckt herrlich. Und bei dir?',
      it: 'È delizioso. E tu?',
      pt: 'Está delicioso. E tu?',
      nl: 'Dit smaakt heerlijk. En jij?',
      ja: 'すごくおいしいよ！きみはどう？',
      zh: '真香啊！你呢？',
      ko: '정말 맛있다! 너는 어때?',
    },
  },
  'late-yawn': {
    id: 'late-yawn',
    image: lateYawnImg,
    alt: {
      fr: 'ZØNYX bâille en s’étirant en fin de soirée',
      en: 'ZØNYX yawning and stretching late in the evening',
      es: 'ZØNYX bosteza estirándose a última hora de la noche',
      de: 'ZØNYX gähnt und streckt sich am späten Abend',
      it: 'ZØNYX sbadiglia stiracchiandosi a tarda sera',
      pt: 'ZØNYX boceja e espreguiça-se ao fim da noite',
      nl: 'ZØNYX geeuwt en rekt zich uit laat op de avond',
      ja: '夜遅くにあくびしながら伸びをする ZØNYX',
      zh: '深夜打着哈欠伸懒腰的 ZØNYX',
      ko: '늦은 밤 하품하며 기지개를 켜는 ZØNYX',
    },
    thought: {
      fr: 'Bon, il se fait tard, mais je reste avec toi.',
      en: 'Alright, it’s getting late, but I’m staying with you.',
      es: 'Bueno, se hace tarde, pero me quedo contigo.',
      de: 'Es wird langsam spät, aber ich bleibe bei dir.',
      it: 'Si sta facendo tardi, ma resto con te.',
      pt: 'Está a ficar tarde, mas fico contigo.',
      nl: 'Het wordt al laat, maar ik blijf bij je.',
      ja: 'だいぶ遅くなってきたけど、一緒にいるよ。',
      zh: '虽然很晚了，但我继续陪着你。',
      ko: '많이 늦었지만 난 너랑 함께 있을게.',
    },
  },
};

const listeners = new Set<() => void>();
let currentMoodId: MascotMoodId = resolveMascotMoodId();
let timerId: number | null = null;
let fallbackIntervalId: number | null = null;
let visibilityBound = false;

function refreshMood(): void {
  const next = resolveMascotMoodId();
  if (next !== currentMoodId) {
    currentMoodId = next;
    listeners.forEach((listener) => listener());
  }
  scheduleNextTick();
}

function scheduleNextTick(): void {
  if (typeof window === 'undefined') return;
  if (timerId !== null) {
    window.clearTimeout(timerId);
    timerId = null;
  }
  if (listeners.size === 0) return;
  const delay = Math.min(getMsUntilNextMascotMoodChange(), 15 * 60 * 1000);
  timerId = window.setTimeout(refreshMood, delay);
}

function onVisibilityOrFocus(): void {
  if (typeof document !== 'undefined' && document.hidden) return;
  refreshMood();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== 'undefined') {
    refreshMood();
    fallbackIntervalId = window.setInterval(refreshMood, 30_000);
    if (!visibilityBound) {
      visibilityBound = true;
      document.addEventListener('visibilitychange', onVisibilityOrFocus);
      window.addEventListener('focus', onVisibilityOrFocus);
    }
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (fallbackIntervalId !== null) {
        window.clearInterval(fallbackIntervalId);
        fallbackIntervalId = null;
      }
      if (visibilityBound) {
        visibilityBound = false;
        document.removeEventListener('visibilitychange', onVisibilityOrFocus);
        window.removeEventListener('focus', onVisibilityOrFocus);
      }
    }
  };
}

function getSnapshot(): MascotMoodState {
  return MOOD_CATALOG[currentMoodId];
}

export function useMascotMood(): MascotMoodState {
  const mood = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const decoded = useVaultUrl(mood.image, 'image/webp');
  return mood.image ? { ...mood, image: decoded } : mood;
}
