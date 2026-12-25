import type { TutorialText } from '../tutorial';

export const tutorialNl: TutorialText = {
  ui: {
    close: 'Welkomstgids sluiten',
    skip: 'Niet meer tonen bij opstarten',
    prev: 'Vorige',
    next: 'Volgende',
    done: 'Voltooien',
    stepOf: (n, total) => `Stap ${n} van ${total}`,
  },
  steps: [
    {
      alt: 'ZØNYX, de mascotterobot, begroet je',
      title: 'Welkom bij Audio ToolZ',
      intro: [
        'Hallo, ik ben **ZØNYX**, jouw studio-assistent!',
        'Gefeliciteerd met je keuze! Je stapt de wereld binnen van **Audio ToolZ**, een **open-source** audio-editor die snelheid, precisie en creatief plezier combineert.',
        '**Maar wat maakt het zo anders?**',
        'Licht, draagbaar en **100% lokaal** draaiend: **Audio ToolZ** start razendsnel op en laat je werken op een **niet-destructieve kopie** van je audiobestanden.',
        'De echte troef is de **automatische BPM-detectie**, opvallend snel en nauwkeurig. Dat maakt het verschil bij het **synchroniseren van loops**, het herkennen van de tel en het **knippen van samples** met uiterste precisie, terwijl je workflow flink versnelt.',
        'En dat is nog niet alles!',
        'Alle **ingebouwde effecten** reageren **direct tijdens het luisteren** en geven je nauwkeurige controle over de bewerking van je geluid.',
        'Het frequentiespectrum vormgeven, de dynamiek beheersen, een opname opschonen of een **export in studiokwaliteit** voorbereiden: alles gebeurt rechtstreeks in **Audio ToolZ**, zonder ingewikkelde installatie of overbodige stappen.',
        '**Met Audio ToolZ ga je recht op de kern af: geluid, precisie en creativiteit.**',
      ],
      outro: 'Klaar? Volg mij!',
    },
    {
      alt: 'ZØNYX bekijkt je configuratie met zijn vergrootglas',
      title: 'Jouw configuratie',
      intro: [],
    },
    {
      alt: 'ZØNYX toont een grafische kaart voor Bloom-effecten',
      title: 'GPU-versnelling en Bloom-effecten',
      intro: [
        'Goed nieuws: de analyse bevestigt dat je pc beschikt over een **grafische kaart die compatibel is met GPU-versnelling**!',
        'Door de **Bloom-effecten** in te schakelen, verzorgt je grafische kaart de diepe neongloed, lichtreflecties en animaties van de interface. De **audioverwerking blijft 100% vloeiend en krijgt voorrang**: geen haperingen of tikken tijdens je werk.',
        '**Je houdt altijd zelf de regie**: schakel het hier direct in, of zet het later met één klik om via de **GPU**-badge rechtsboven in het venster.',
      ],
      outro: 'Kies het visuele comfort dat het best bij je past!',
    },
    {
      alt: 'ZØNYX draait aan knoppen',
      title: 'Een complete werkplaats, gebouwd voor precisie',
      intro: [
        'Hier heb je zonder enige druk de controle: **elke instelling hoor je live** tijdens het afspelen, nog voordat deze op je track wordt toegepast. Neem rustig de tijd om op het gehoor te experimenteren!',
      ],
      sections: [
        {
          heading: 'Precisie en loops',
          items: [
            ['Golfvormbewerking:', 'selecteren, knippen / kopiëren / plakken, bijsnijden, stilte, gemixt plakken (crossfade) en ongedaan maken / opnieuw.'],
            ['Extreem diep zoomen:', 'duik diep in de golfvorm om elke knip exact te plaatsen en keer met één klik terug naar het volledige overzicht.'],
            ['Loops en samples:', 'speel een passage in een lus af, keer deze om, knip bij en bereid je samples voor.'],
          ],
        },
        {
          heading: 'Ritme',
          items: [['BPM-detectie:', 'kick-markeringen, temporaster en magnetisch uitlijnen van selecties om precies op de tel te knippen.']],
        },
        {
          heading: 'Audio-effecten (alfabetisch)',
          items: [
            ['Pop/Klik:', 'herstelt automatisch klikken, gekraak en impulsgeluiden in een selectie zonder de rest van het signaal aan te tasten.'],
            ['Z-Chorus:', 'maakt je geluid voller en breder met een zachte meerstemmige modulatie, ideaal voor zang, gitaren of synths.'],
            ['Z-Delay:', 'voegt tempogesynchroniseerde echo’s toe in Mono-, Stereo- of Ping-pong-modus, met instellingen voor herhalingen en panning.'],
            ['Z-Denoiser:', 'vermindert achtergrondruis (gesis, brom, kamergeluid) effectief via spectrale analyse op basis van een vastgelegd ruisprofiel.'],
            ['Z-Equalizer:', 'balanceert en vormt het spectrum over 7 banden (frequentie, gain, Q-breedte en filterhellingen), met ingangs-analyzer en responscurve.'],
            ['Z-Fades:', 'maakt in- en uitfaden (Fade In / Fade Out) vloeiend met een op maat instelbare lineaire, exponentiële of S-curve.'],
            ['Z-Flanger:', 'creëert een vloeiende, wervelende harmonische kamfilter-modulatie om overgangen diepte en beweging te geven.'],
            ['Z-Limit/Comp:', 'beheerst en verdicht de dynamiek in COMP- of LIMIT-modus, met live weergave van envelope, ceiling en gain reduction.'],
            ['Z-Pitcher:', 'past afspeelsnelheid en toonhoogte (pitch) onafhankelijk van elkaar aan, ideaal om een sample live te transponeren of af te stemmen.'],
            ['Z-Reverb:', 'voegt diepte en akoestische ruimte toe met aparte dosering voor direct signaal, vroege reflecties en galmstaart.'],
            ['Z-Stereo:', 'vormt de stereobreedte over 4 onafhankelijke banden met monocompatibele Stereoize, polaire vectorscoop en realtime correlatiemeter.'],
          ],
        },
        {
          heading: 'Visuele analyse',
          items: [['Oscilloscoop, spectrum, spectrogram, vectorscoop, VU-meter en gekleurde golfvorm:', 'bewaak je niveaus, frequenties en stereobeeld in realtime zodat je precies ziet wat je hoort.']],
        },
      ],
      outro: 'Test gerust alles uit: niets is definitief zolang je niet bevestigt!',
    },
    {
      alt: 'ZØNYX houdt een muis vast en laat zien hoe je loops maakt',
      title: 'Maak je loops met de muis',
      intro: [
        'Om een passage te knippen of direct een loop klaar te zetten, **gebeurt alles rechtstreeks met de muis** op de golfvorm: geen ingewikkelde menu’s nodig!',
      ],
      sections: [
        {
          heading: 'De 3 belangrijkste muisgebaren',
          items: [
            ['Linkermuisknop ingedrukt houden:', 'zet het begin van je loop en verplaatst de verticale startbalk over de golfvorm.'],
            ['Rechtermuisknop ingedrukt houden:', 'zet het einde van je loop en verplaatst de verticale eindbalk met de rechterknop.'],
            ['Muiswiel:', 'zoomt direct in en uit op de golfvorm om je knippen tot op de milliseconde nauwkeurig uit te lijnen.'],
          ],
        },
      ],
      closing: [
        'Combineer deze gebaren met **BPM-detectie (Ctrl+B)** en uitlijnen op de kicks voor loops die snaarstrak op het ritme aansluiten!',
      ],
      outro: 'Linksklik, rechtsklik, muiswiel – en je loop staat klaar!',
    },
    {
      alt: 'ZØNYX begeleidt je door de effecten',
      title: 'Ik ben er om je te begeleiden',
      intro: [
        'Nieuw bij een effect of benieuwd naar een technische term? **Geen zorgen: ik blijf in elk venster van het programma aan je zijde.**',
        'Je hoeft op dag één niets uit je hoofd te leren: overal waar je werkt krijg je heldere en geruststellende begeleiding om vol vertrouwen vooruit te gaan.',
      ],
      sections: [
        {
          heading: 'Jouw ingebouwde gids, op het juiste moment',
          items: [
            ['Knop “?” in elk effect:', 'klik rechtsboven in een effectvenster en ik leg je stap voor stap eenvoudig uit wat elke regelaar doet.'],
            ['Duidelijke aanwijzingen op het scherm:', 'zweef met de muis over een bedieningselement om de precieze functie te zien; schuifregelaars en knoppen lichten zacht op ter bevestiging.'],
            ['Geen afschrikkend jargon:', 'werk op je eigen tempo, vergelijk op gehoor en houd altijd zelf de volledige controle.'],
          ],
        },
      ],
      outro: 'Je staat er nooit alleen voor: ik ben altijd één klik verwijderd!',
    },
    {
      alt: 'ZØNYX krabt verward achter zijn oor',
      title: 'Geen paniek!',
      intro: [
        '**Audio ToolZ is zo ontworpen dat je niets stuk kunt maken.** Elk hulpmiddel is gemaakt om je zonder risico te laten proberen: je hoeft geen expert te zijn om ontspannen te werken.',
        'Probeer, vergelijk, begin opnieuw: **je mag fouten maken zonder ooit je werk te verliezen.**',
      ],
      sections: [
        {
          heading: 'Jouw vangnet, bij elke stap',
          items: [
            ['Je originele bestand blijft onaangeroerd:', 'je werkt op een kopie in het geheugen. Het bestand op je schijf wordt tijdens het bewerken nooit overschreven.'],
            ['Alles ongedaan maken en opnieuw uitvoeren (Ctrl + Z / Ctrl + Y):', 'bevalt een poging niet? Ga in één beweging terug, en herstel het net zo makkelijk als je van gedachten verandert.'],
            ['Niets wordt zonder jouw akkoord toegepast:', 'elk effect beluister je eerst live. Je audio verandert pas definitief wanneer je bevestigt.'],
            ['Waarschuwing voor het afsluiten:', 'is je werk nog niet geëxporteerd, dan waarschuw ik je voordat je sluit om onaangename verrassingen te voorkomen.'],
          ],
        },
      ],
      closing: [
        'Dus haal adem, experimenteer en laat je creativiteit spreken: **bij elke stap houd jij de controle.**',
      ],
      outro: 'Creëer met een gerust hart: Audio ToolZ waakt over je werk!',
    },
    {
      alt: 'ZØNYX steekt blij zijn duimen op',
      title: 'Sla op in de kwaliteit van jouw keuze',
      intro: [
        'Klinkt je audio precies zoals je het voor ogen had? **Geweldig!** Nu alleen nog opslaan: **jij kiest het formaat en de kwaliteit**, en ik regel de rest.',
        'Bij het openen legt **Audio ToolZ je niets in de weg**: het leest vrijwel alle gangbare audioformaten, en zelfs het audiospoor van verschillende video’s.',
      ],
      sections: [
        {
          heading: 'Bij het openen: 15 ondersteunde extensies',
          items: [
            ['WAV:', '.wav'],
            ['MP3:', '.mp3'],
            ['FLAC:', '.flac'],
            ['Ogg (Vorbis, Opus):', '.ogg, .oga, .opus'],
            ['AAC en MPEG-4:', '.aac, .m4a, .mp4'],
            ['AIFF:', '.aif, .aiff'],
            ['CAF (Apple):', '.caf'],
            ['Matroska en WebM:', '.mka, .mkv, .webm (ook het audiospoor van een video opent direct)'],
            ['Ingebouwde nooddecoder:', 'als de standaarddecoder faalt, neemt een tweede het over. In zeldzame gevallen kan de exacte codec van een bestand toch niet worden herkend.'],
          ],
        },
        {
          heading: 'Bij het exporteren: jij kiest',
          items: [
            ['WAV:', '16-bits PCM, 24-bits PCM of 32-bits floating point voor zuivere studiokwaliteit.'],
            ['MP3:', '128, 192, 256 of 320 kbps om overal eenvoudig te delen.'],
            ['FLAC:', 'verliesvrije compressie (niveaus 0, 2 of 5) om zonder enig kwaliteitsverlies te archiveren.'],
            ['OGG Vorbis:', 'instelbare kwaliteit van 1 tot 10 voor de juiste balans tussen bestandsgrootte en geluidskwaliteit.'],
          ],
        },
        {
          heading: 'Om nog verder te gaan',
          items: [
            ['Batchverwerking:', 'pas in één keer dezelfde instellingen toe op een hele reeks bestanden.'],
            ['Mixes en .cue-bestanden:', 'voeg tracks samen, importeer of exporteer een .cue, detecteer stiltes (Auto-Cue) en splits automatisch naar WAV.'],
            ['Opname:', 'neem rechtstreeks op vanaf je microfoon of geluidskaart.'],
          ],
        },
      ],
      outro: 'Je eindresultaat blijft schoon, natuurgetrouw en klaar om te delen!',
    },
    {
      alt: 'ZØNYX wijst glimlachend naar jou',
      title: 'Nu is het aan jou!',
      intro: [
        'Je bent nu helemaal klaar om met **Audio ToolZ** je geluiden te creëren, knippen, opschonen en perfectioneren.',
        '**Werk met een gerust hart**: je originele bestand blijft altijd beschermd, elk effect luister je live vooraf en ik sta op elk moment voor je klaar achter de knop **“?”**.',
      ],
      sections: [
        {
          heading: 'Je 3 eerste stappen',
          items: [
            ['Openen of nieuw maken (Ctrl+O / Ctrl+N):', 'importeer een audiobestand of open in één seconde een leeg document.'],
            ['Knippen, loopen, bewerken:', 'detecteer de BPM (Ctrl+B) om je knippen op de tel uit te lijnen en open daarna een effect via het menu Effecten.'],
            ['Altijd weer terugkomen bij mij:', 'Hulpmiddelen → Instellingen → “Tutorial tonen”.'],
          ],
        },
      ],
      linksHeading: 'Doe mee met het Audio ToolZ-avontuur',
      linksText: 'Zin om met de community uit te wisselen, het laatste nieuws te volgen of vrije, onafhankelijke software te steunen? Vind mij op Telegram, geef een ster op GitHub of steun het project via PayPal.',
      outro: 'Veel plezier met je sessie, en tot heel snel in je studio! ZØNYX',
    },
  ],
};
