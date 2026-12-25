import type { TutorialText } from '../tutorial';

export const tutorialIt: TutorialText = {
  ui: {
    close: 'Chiudi la guida di benvenuto',
    skip: 'Non mostrare più all’avvio',
    prev: 'Indietro',
    next: 'Avanti',
    done: 'Fine',
    stepOf: (n, total) => `Passaggio ${n} di ${total}`,
  },
  steps: [
    {
      alt: 'ZØNYX, il robot mascotte, ti saluta',
      title: 'Benvenuto in Audio ToolZ',
      intro: [
        'Ciao, io sono **ZØNYX**, il tuo assistente da studio!',
        'Complimenti per la scelta! Stai entrando nell’universo di **Audio ToolZ**, un editor audio **open source** progettato per unire velocità, precisione e piacere creativo.',
        '**Ma cosa lo rende così diverso?**',
        'Leggero, portatile e funzionante **al 100% in locale**, **Audio ToolZ** si avvia all’istante e ti permette di lavorare su una **copia non distruttiva** dei tuoi file audio.',
        'Il suo vero punto di forza è il **rilevamento automatico dei BPM**, straordinariamente rapido e preciso. Una funzione che fa tutta la differenza per **sincronizzare i loop**, individuare i battiti e **ritagliare i sample** con precisione chirurgica, velocizzando enormemente il tuo flusso di lavoro.',
        'E non è tutto!',
        'Tutti gli **effetti integrati** rispondono **istantaneamente in ascolto** e ti offrono un controllo preciso sul trattamento del tuo suono.',
        'Scolpire lo spettro sonoro, domare la dinamica, ripulire una registrazione o preparare un’**esportazione in qualità da studio**: tutto avviene direttamente in **Audio ToolZ**, senza installazioni complesse né passaggi superflui.',
        '**Con Audio ToolZ vai dritto all’essenziale: suono, precisione e creatività.**',
      ],
      outro: 'Pronto? Seguimi!',
    },
    {
      alt: 'ZØNYX esamina la tua configurazione con la lente d’ingrandimento',
      title: 'La tua configurazione',
      intro: [],
    },
    {
      alt: 'ZØNYX presenta una scheda grafica per gli effetti Bloom',
      title: 'Accelerazione GPU ed effetti Bloom',
      intro: [
        'Buone notizie: l’analisi conferma che il tuo PC dispone di una **scheda grafica compatibile con l’accelerazione GPU**!',
        'Attivando gli **effetti Bloom**, la scheda grafica gestisce gli aloni neon profondi, i riflessi luminosi e le animazioni dell’interfaccia. L’**elaborazione audio resta fluida e prioritaria al 100%**: nessun rallentamento né scricchiolio mentre lavori.',
        '**Mantieni il controllo in ogni momento**: attivalo subito qui, oppure disattivalo con un clic più avanti dal badge **GPU** in alto a destra nella finestra.',
      ],
      outro: 'Scegli il comfort visivo che preferisci!',
    },
    {
      alt: 'ZØNYX regola le manopole',
      title: 'Un laboratorio completo, pensato per la precisione',
      intro: [
        'Qui hai il controllo senza alcuna pressione: **ogni regolazione si ascolta dal vivo** durante la riproduzione, prima ancora di applicarla alla traccia. Prenditi il tempo di sperimentare liberamente!',
      ],
      sections: [
        {
          heading: 'Precisione e loop',
          items: [
            ['Editing su forma d’onda:', 'selezione, taglia / copia / incolla, ritaglio, silenzio, incolla con mix (crossfade) e annulla / ripeti.'],
            ['Zoom profondo:', 'immergiti nella forma d’onda per posizionare ogni taglio con precisione, poi torna alla vista completa con un clic.'],
            ['Loop e sample:', 'metti in loop un passaggio, riproducilo al contrario, taglia e prepara i tuoi campioni.'],
          ],
        },
        {
          heading: 'Ritmo',
          items: [['Rilevamento BPM:', 'marcatori dei kick, griglia di tempo e aggancio magnetico delle selezioni per tagliare esattamente sul battito.']],
        },
        {
          heading: 'Effetti audio (in ordine alfabetico)',
          items: [
            ['Pop/Clic:', 'ripara automaticamente clic, crepitii e rumori impulsivi in una selezione senza alterare il resto del segnale.'],
            ['Z-Chorus:', 'ispessisce e amplia il suono con una modulazione multivoce morbida, ideale per arricchire voci, chitarre o synth.'],
            ['Z-Delay:', 'aggiunge echi sincronizzati al tempo in modalità Mono, Stereo o Ping-pong, con controlli di ripetizioni e panoramica.'],
            ['Z-Denoiser:', 'riduce efficacemente il rumore di fondo (fruscio, ronzio, ambiente) tramite analisi spettrale basata su un profilo di rumore acquisito.'],
            ['Z-Equalizer:', 'bilancia e scolpisce lo spettro su 7 bande (frequenza, guadagno, fattore Q e pendenze del filtro), con analizzatore d’ingresso e curva di risposta.'],
            ['Z-Fades:', 'ammorbidisce entrate e uscite (Fade In / Fade Out) con curva lineare, esponenziale o a S regolabile su misura.'],
            ['Z-Flanger:', 'genera una modulazione armonica fluida e avvolgente per dare rilievo e movimento alle tue transizioni.'],
            ['Z-Limit/Comp:', 'controlla e compatta la dinamica in modalità COMP o LIMIT, con inviluppo, tetto (ceiling) e riduzione di guadagno visibili dal vivo.'],
            ['Z-Pitcher:', 'modifica in modo indipendente velocità di riproduzione o intonazione (pitch), ideale per trasporre o adattare un sample in ascolto diretto.'],
            ['Z-Reverb:', 'dona profondità e spazio acustico dosando separatamente segnale diretto, prime riflessioni e coda di riverbero.'],
            ['Z-Stereo:', 'scolpisce l’ampiezza stereo su 4 bande indipendenti con Stereoize compatibile mono, vettorscopio polare e misuratore di correlazione in tempo reale.'],
          ],
        },
        {
          heading: 'Analisi visiva',
          items: [['Oscilloscopio, spettro, spettrogramma, vettorscopio, VU-meter e forma d’onda a colori:', 'monitora livelli, frequenze e immagine stereo in tempo reale per vedere esattamente ciò che ascolti.']],
        },
      ],
      outro: 'Sperimenta liberamente: nulla è definitivo finché non confermi!',
    },
    {
      alt: 'ZØNYX tiene un mouse e ti mostra come creare i loop',
      title: 'Crea i tuoi loop con il mouse',
      intro: [
        'Per ritagliare un passaggio o preparare un loop in un attimo, **tutto si fa direttamente con il mouse** sulla forma d’onda: nessun menu complicato!',
      ],
      sections: [
        {
          heading: 'I 3 gesti da conoscere',
          items: [
            ['Tasto sinistro tenuto premuto:', 'crea l’inizio del loop e sposta la barra verticale di partenza sulla forma d’onda.'],
            ['Tasto destro tenuto premuto:', 'crea la fine del loop e sposta la barra verticale finale con il tasto destro.'],
            ['Rotellina del mouse:', 'ingrandisce e riduce istantaneamente la forma d’onda per allineare ogni taglio con precisione.'],
          ],
        },
      ],
      closing: [
        'Combina questi gesti con il **rilevamento BPM (Ctrl+B)** e l’aggancio sui kick per ottenere loop perfettamente a tempo!',
      ],
      outro: 'Clic sinistro, clic destro, rotellina e il tuo loop è pronto!',
    },
    {
      alt: 'ZØNYX ti guida tra gli effetti',
      title: 'Sono qui per guidarti',
      intro: [
        'Sei alle prime armi con un effetto o un termine tecnico ti incuriosisce? **Nessun problema: resto al tuo fianco in ogni finestra del programma.**',
        'Non serve memorizzare tutto il primo giorno: ovunque tu stia lavorando, hai un supporto chiaro e rassicurante per procedere con sicurezza.',
      ],
      sections: [
        {
          heading: 'La tua guida integrata, al momento giusto',
          items: [
            ['Pulsante «?» in ogni effetto:', 'clicca in alto a destra nella finestra di un effetto e ti spiegherò semplicemente il ruolo di ogni controllo, passo dopo passo.'],
            ['Riferimenti chiari sullo schermo:', 'passa il cursore su un comando per vederne la funzione precisa; slider e pulsanti si illuminano dolcemente per confermare la tua azione.'],
            ['Zero gergo intimidatorio:', 'procedi al tuo ritmo, confronta a orecchio e mantieni sempre il pieno controllo.'],
          ],
        },
      ],
      outro: 'Non sei mai solo: sono sempre a portata di clic!',
    },
    {
      alt: 'ZØNYX si gratta la testa con aria confusa',
      title: 'Niente panico!',
      intro: [
        '**Audio ToolZ è pensato perché tu non possa rompere nulla.** Ogni strumento è progettato per lasciarti provare senza rischi: non serve essere esperti per lavorare serenamente.',
        'Prova, confronta, ricomincia: **puoi sbagliare senza mai perdere il tuo lavoro.**',
      ],
      sections: [
        {
          heading: 'Le tue protezioni, a ogni passo',
          items: [
            ['Il tuo file originale non viene mai toccato:', 'lavori sempre su una copia in memoria. Il file salvato sul disco non viene mai sovrascritto durante l’editing.'],
            ['Tutto si annulla e si ripristina (Ctrl + Z / Ctrl + Y):', 'una prova non ti convince? Torna indietro in un attimo e ripristinala se cambi idea.'],
            ['Nulla viene applicato senza il tuo consenso:', 'ogni effetto si ascolta prima dal vivo. Il suono cambia in modo definitivo solo quando confermi.'],
            ['Avviso prima di uscire:', 'se il tuo lavoro non è ancora stato esportato, ti avviso prima della chiusura per evitare brutte sorprese.'],
          ],
        },
      ],
      closing: [
        'Quindi respira, sperimenta e lascia spazio alla creatività: **a ogni passo mantieni il controllo.**',
      ],
      outro: 'Crea in tutta tranquillità: Audio ToolZ veglia sul tuo lavoro!',
    },
    {
      alt: 'ZØNYX alza i pollici molto soddisfatto',
      title: 'Salva nella qualità che preferisci',
      intro: [
        'Il tuo audio suona esattamente come lo immaginavi? **Ottimo!** Non resta che salvarlo: **scegli tu formato e qualità**, e al resto penso io.',
        'In apertura, **Audio ToolZ non ti mette barriere**: legge praticamente tutti i formati audio più diffusi e persino la traccia audio di diversi video.',
      ],
      sections: [
        {
          heading: 'In apertura: 15 estensioni supportate',
          items: [
            ['WAV:', '.wav'],
            ['MP3:', '.mp3'],
            ['FLAC:', '.flac'],
            ['Ogg (Vorbis, Opus):', '.ogg, .oga, .opus'],
            ['AAC e MPEG-4:', '.aac, .m4a, .mp4'],
            ['AIFF:', '.aif, .aiff'],
            ['CAF (Apple):', '.caf'],
            ['Matroska e WebM:', '.mka, .mkv, .webm (si apre anche la traccia audio di un video)'],
            ['Decoder di emergenza integrato:', 'se il decoder predefinito fallisce, ne subentra un secondo. In rari casi il codec esatto di un file potrebbe comunque non essere riconosciuto.'],
          ],
        },
        {
          heading: 'In esportazione: scegli tu',
          items: [
            ['WAV:', 'PCM 16 bit, PCM 24 bit o virgola mobile 32 bit, per una purezza da studio.'],
            ['MP3:', '128, 192, 256 o 320 kbps, per condividere facilmente ovunque.'],
            ['FLAC:', 'compressione lossless (livelli 0, 2 o 5), per archiviare senza alcuna perdita.'],
            ['OGG Vorbis:', 'qualità regolabile da 1 a 10, per trovare il giusto equilibrio tra peso e fedeltà.'],
          ],
        },
        {
          heading: 'Per andare ancora oltre',
          items: [
            ['Elaborazione in batch:', 'applica in un solo passaggio le stesse impostazioni a un’intera serie di file.'],
            ['Mix e file .cue:', 'unisci le tracce, importa o esporta un .cue, rileva i silenzi (Auto-Cue) e dividi automaticamente in WAV.'],
            ['Registrazione:', 'cattura l’audio direttamente dal microfono o dalla scheda audio.'],
          ],
        },
      ],
      outro: 'Il tuo risultato resta pulito, fedele e pronto per essere condiviso!',
    },
    {
      alt: 'ZØNYX ti indica sorridendo',
      title: 'Tocca a te!',
      intro: [
        'Ora sei pronto a creare, tagliare, ripulire e valorizzare i tuoi suoni con **Audio ToolZ**.',
        '**Lavora con serenità**: il tuo file originale è sempre protetto, ogni effetto si ascolta dal vivo e resto disponibile in qualsiasi momento dietro il pulsante **«?»**.',
      ],
      sections: [
        {
          heading: 'I tuoi primi 3 passi',
          items: [
            ['Apri o crea (Ctrl+O / Ctrl+N):', 'importa un file audio o avvia un documento vuoto in un secondo.'],
            ['Taglia, metti in loop, elabora:', 'rileva i BPM (Ctrl+B) per allineare i tagli al battito, poi apri un effetto dal menu Effetti.'],
            ['Torna a trovarmi in qualsiasi momento:', 'Strumenti → Impostazioni → «Mostra il tutorial».'],
          ],
        },
      ],
      linksHeading: 'Unisciti all’avventura Audio ToolZ',
      linksText: 'Vuoi confrontarti con la community, seguire le novità o sostenere un software libero e indipendente? Trovami su Telegram, lascia una stella su GitHub o sostieni il progetto su PayPal.',
      outro: 'Buona sessione e a prestissimo nel tuo studio! ZØNYX',
    },
  ],
};
