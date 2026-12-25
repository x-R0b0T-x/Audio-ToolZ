import type { TutorialText } from '../tutorial';

export const tutorialDe: TutorialText = {
  ui: {
    close: 'Willkommens-Leitfaden schließen',
    skip: 'Beim Start nicht mehr anzeigen',
    prev: 'Zurück',
    next: 'Weiter',
    done: 'Fertig',
    stepOf: (n, total) => `Schritt ${n} von ${total}`,
  },
  steps: [
    {
      alt: 'ZØNYX, der Maskottchen-Roboter, begrüßt dich',
      title: 'Willkommen bei Audio ToolZ',
      intro: [
        'Hallo, ich bin **ZØNYX**, dein Studio-Assistent!',
        'Glückwunsch zu deiner Wahl! Du betrittst die Welt von **Audio ToolZ**, einem **Open-Source**-Audioeditor, der Geschwindigkeit, Präzision und kreative Freude vereint.',
        '**Doch was macht ihn so besonders?**',
        'Leicht, portabel und **zu 100 % lokal** laufend: **Audio ToolZ** startet augenblicklich und lässt dich an einer **nicht-destruktiven Kopie** deiner Audiodateien arbeiten.',
        'Seine größte Stärke ist die **automatische BPM-Erkennung**, die außergewöhnlich schnell und präzise arbeitet. Das macht den entscheidenden Unterschied beim **Synchronisieren von Loops**, beim Erkennen von Beats und beim **Schneiden von Samples** mit höchster Genauigkeit – und beschleunigt deinen Workflow enorm.',
        'Und das ist noch längst nicht alles!',
        'Alle **integrierten Effekte** reagieren **sofort beim Vorhören** und geben dir volle Kontrolle über deine Klangbearbeitung.',
        'Das Frequenzspektrum formen, die Dynamik zähmen, Aufnahmen säubern oder einen **Export in Studioqualität** vorbereiten: Alles geschieht direkt in **Audio ToolZ**, ganz ohne komplexe Einrichtung oder unnötige Umwege.',
        '**Mit Audio ToolZ kommst du direkt aufs Wesentliche: Klang, Präzision und Kreativität.**',
      ],
      outro: 'Bereit? Folge mir!',
    },
    {
      alt: 'ZØNYX untersucht deine Konfiguration mit seiner Lupe',
      title: 'Deine Konfiguration',
      intro: [],
    },
    {
      alt: 'ZØNYX zeigt eine Grafikkarte für Bloom-Effekte',
      title: 'GPU-Beschleunigung und Bloom-Effekte',
      intro: [
        'Gute Nachricht: Die Analyse bestätigt, dass dein PC über eine **Grafikkarte mit GPU-Beschleunigung** verfügt!',
        'Wenn du die **Bloom-Effekte** aktivierst, übernimmt deine Grafikkarte die intensiven Neon-Leuchteffekte, Lichtreflexe und Animationen der Oberfläche. Die **Audioverarbeitung bleibt zu 100 % flüssig und priorisiert** – kein Ruckeln, kein Knacken während der Arbeit.',
        '**Du behältst jederzeit die Kontrolle**: Aktiviere es direkt hier oder schalte es später mit einem Klick über das **GPU**-Badge oben rechts im Fenster um.',
      ],
      outro: 'Wähle den visuellen Komfort, der dir am besten gefällt!',
    },
    {
      alt: 'ZØNYX dreht an Reglern',
      title: 'Ein komplettes Studio, gebaut für Präzision',
      intro: [
        'Hier hast du ganz ohne Druck das Kommando: **Jede Einstellung lässt sich live vorhören** – schon während der Wiedergabe, noch bevor etwas auf deine Spur angewendet wird. Probiere alles ganz entspannt nach Gehör aus!',
      ],
      sections: [
        {
          heading: 'Präzision und Loops',
          items: [
            ['Wellenform-Bearbeitung:', 'Auswahl, Ausschneiden / Kopieren / Einfügen, Zuschneiden, Stille, Misch-Einfügen (Crossfade) sowie Rückgängig / Wiederherstellen.'],
            ['Extremer Zoom:', 'tauche tief in die Wellenform ein, um jeden Schnitt exakt zu setzen, und kehre per Klick zur Gesamtansicht zurück.'],
            ['Loops und Samples:', 'spiele eine Passage in Dauerschleife oder rückwärts ab, schneide zu und bereite deine Samples vor.'],
          ],
        },
        {
          heading: 'Rhythmus',
          items: [['BPM-Erkennung:', 'Kick-Marker, Temporaster und magnetisches Einrasten der Auswahl für taktgenaue Schnitte.']],
        },
        {
          heading: 'Audioeffekte (alphabetisch)',
          items: [
            ['Pop/Klick:', 'repariert automatisch Klicks, Knackser und Impulsstörungen in einer Auswahl, ohne das übrige Signal zu beeinträchtigen.'],
            ['Z-Chorus:', 'verdichtet und verbreitert deinen Sound mit sanfter Mehrstimmen-Modulation – ideal für Vocals, Gitarren oder Synthesizer.'],
            ['Z-Delay:', 'fügt temposynchrone Echos im Mono-, Stereo- oder Ping-Pong-Modus hinzu, inklusive Feedback- und Panorama-Steuerung.'],
            ['Z-Denoiser:', 'reduziert Hintergrundgeräusche (Rauschen, Brummen, Raumklang) effektiv per Spektralanalyse anhand eines erfassten Rauschprofils.'],
            ['Z-Equalizer:', 'balanciert und formt das Spektrum über 7 Bänder (Frequenz, Gain, Q-Faktor und Filterflanken) mit Eingangs-Analyzer und Frequenzkurve.'],
            ['Z-Fades:', 'glättet Ein- und Ausblendungen (Fade In / Fade Out) mit frei anpassbarer linearer, exponentieller oder S-Kurve.'],
            ['Z-Flanger:', 'erzeugt eine schwebende, klangfarbige Kammfilter-Modulation für mehr Bewegung und Tiefe in Übergängen.'],
            ['Z-Limit/Comp:', 'kontrolliert und verdichtet die Dynamik im COMP- oder LIMIT-Modus mit Live-Anzeige für Hüllkurve, Ceiling und Gain Reduction.'],
            ['Z-Pitcher:', 'ändert Wiedergabegeschwindigkeit und Tonhöhe (Pitch) unabhängig voneinander – ideal zum Transponieren oder Anpassen von Samples im Live-Vorhören.'],
            ['Z-Reverb:', 'verleiht Tiefe und akustischen Raum durch getrennte Dosierung von Direktsignal, Erstreflexionen und Hallfahne.'],
            ['Z-Stereo:', 'formt die Stereobreite über 4 unabhängige Bänder mit monokompatiblem Stereoize, polarem Vektorskop und Echtzeit-Korrelationsgradmesser.'],
          ],
        },
        {
          heading: 'Visuelle Analyse',
          items: [['Oszilloskop, Spektrum, Spektrogramm, Vektorskop, VU-Meter und farbige Wellenform:', 'überwache Pegel, Frequenzen und Stereobild in Echtzeit, damit du genau siehst, was du hörst.']],
        },
      ],
      outro: 'Teste nach Herzenslust: Nichts ist endgültig, bevor du bestätigst!',
    },
    {
      alt: 'ZØNYX hält eine Maus und zeigt dir, wie du Loops erstellst',
      title: 'Loops direkt mit der Maus erstellen',
      intro: [
        'Um eine Passage auszuschneiden oder im Nu einen Loop vorzubereiten, **geschieht alles direkt mit der Maus** auf der Wellenform – ganz ohne verschachtelte Menüs!',
      ],
      sections: [
        {
          heading: 'Die 3 wichtigsten Mausgesten',
          items: [
            ['Linke Maustaste gedrückt halten:', 'setzt den Startpunkt deines Loops und verschiebt die vertikale Startlinie auf der Wellenform.'],
            ['Rechte Maustaste gedrückt halten:', 'setzt das Ende deines Loops und verschiebt die vertikale Endlinie mit der rechten Taste.'],
            ['Mausrad:', 'zoomt verzögerungsfrei in die Wellenform hinein und heraus, um jeden Schnitt punktgenau zu platzieren.'],
          ],
        },
      ],
      closing: [
        'Kombiniere diese Gesten mit der **BPM-Erkennung (Ctrl+B)** und dem Einrasten an den Kicks für Loops, die perfekt auf dem Beat sitzen!',
      ],
      outro: 'Linksklick, Rechtsklick, Mausrad – und dein Loop ist fertig!',
    },
    {
      alt: 'ZØNYX begleitet dich durch die Effekte',
      title: 'Ich bin da, um dich zu begleiten',
      intro: [
        'Neu bei einem Effekt oder neugierig auf einen Fachbegriff? **Keine Sorge: Ich bleibe in jedem Fenster der Software an deiner Seite.**',
        'Du musst nicht alles am ersten Tag auswendig wissen: Überall dort, wo du arbeitest, bekommst du klare, verständliche Hilfestellung für sicheres Vorankommen.',
      ],
      sections: [
        {
          heading: 'Dein integrierter Leitfaden, genau im richtigen Moment',
          items: [
            ['„?“-Button in jedem Effekt:', 'klicke oben rechts in einem Effektfenster und ich erkläre dir einfach und Schritt für Schritt die Aufgabe jedes Reglers.'],
            ['Klare Hinweise auf dem Bildschirm:', 'fahre über ein Bedienelement, um seine genaue Funktion zu sehen; Regler und Tasten leuchten sanft auf, um deine Aktion zu bestätigen.'],
            ['Kein einschüchternder Fachjargon:', 'lerne in deinem Tempo, vergleiche nach Gehör und behalte stets die volle Kontrolle.'],
          ],
        },
      ],
      outro: 'Du bist nie allein: Ich bin immer nur einen Klick entfernt!',
    },
    {
      alt: 'ZØNYX kratzt sich ratlos am Kopf',
      title: 'Keine Panik!',
      intro: [
        '**Audio ToolZ ist so gebaut, dass du nichts kaputtmachen kannst.** Jedes Werkzeug ist darauf ausgelegt, risikofrei auszuprobieren – du musst kein Profi sein, um entspannt zu arbeiten.',
        'Ausprobieren, vergleichen, neu ansetzen: **Du darfst Fehler machen, ohne jemals deine Arbeit zu verlieren.**',
      ],
      sections: [
        {
          heading: 'Deine Sicherheitsnetze in jedem Schritt',
          items: [
            ['Deine Originaldatei bleibt unberührt:', 'du arbeitest auf einer Kopie im Arbeitsspeicher. Die Datei auf deiner Festplatte wird beim Bearbeiten niemals überschrieben.'],
            ['Alles rückgängig machen und wiederherstellen (Ctrl + Z / Ctrl + Y):', 'ein Versuch gefällt dir nicht? Geh mit einem Handgriff zurück – und stell ihn genauso leicht wieder her, falls du es dir anders überlegst.'],
            ['Nichts wird ohne dein Okay angewendet:', 'jeder Effekt wird zuerst live vorgehört. Dein Audio ändert sich erst dauerhaft, wenn du bestätigst.'],
            ['Warnung vor dem Schließen:', 'wenn deine Arbeit noch nicht exportiert wurde, warne ich dich vor dem Beenden, damit es keine bösen Überraschungen gibt.'],
          ],
        },
      ],
      closing: [
        'Also: durchatmen, experimentieren und deiner Kreativität freien Lauf lassen – **in jedem Schritt behältst du die Kontrolle.**',
      ],
      outro: 'Arbeite ganz entspannt: Audio ToolZ passt auf deine Arbeit auf!',
    },
    {
      alt: 'ZØNYX zeigt begeistert beide Daumen hoch',
      title: 'Speichere in deiner Wunschqualität',
      intro: [
        'Dein Sound klingt genau so, wie du es dir vorgestellt hast? **Klasse!** Jetzt fehlt nur noch das Speichern: **Du wählst Format und Qualität**, und ich kümmere mich um den Rest.',
        'Beim Öffnen setzt dir **Audio ToolZ keine Grenzen**: Es liest nahezu alle gängigen Audioformate – und sogar die Tonspur vieler Videos.',
      ],
      sections: [
        {
          heading: 'Beim Öffnen: 15 unterstützte Dateierweiterungen',
          items: [
            ['WAV:', '.wav'],
            ['MP3:', '.mp3'],
            ['FLAC:', '.flac'],
            ['Ogg (Vorbis, Opus):', '.ogg, .oga, .opus'],
            ['AAC und MPEG-4:', '.aac, .m4a, .mp4'],
            ['AIFF:', '.aif, .aiff'],
            ['CAF (Apple):', '.caf'],
            ['Matroska und WebM:', '.mka, .mkv, .webm (auch die Audiospur von Videos lässt sich öffnen)'],
            ['Integrierter Fallback-Decoder:', 'schlägt der Standard-Decoder fehl, springt ein zweiter ein. In seltenen Fällen kann der exakte Codec einer Datei dennoch nicht erkannt werden.'],
          ],
        },
        {
          heading: 'Beim Exportieren: Du hast die Wahl',
          items: [
            ['WAV:', '16-Bit-PCM, 24-Bit-PCM oder 32-Bit-Float für reine Studioqualität.'],
            ['MP3:', '128, 192, 256 oder 320 kbit/s zum einfachen Teilen überall.'],
            ['FLAC:', 'verlustfreie Kompression (Stufen 0, 2 oder 5) zum Archivieren ohne Qualitätsverlust.'],
            ['OGG Vorbis:', 'einstellbare Qualität von 1 bis 10 für die optimale Balance aus Dateigröße und Klangtreue.'],
          ],
        },
        {
          heading: 'Noch mehr Möglichkeiten',
          items: [
            ['Stapelverarbeitung:', 'wende dieselben Einstellungen in einem Durchgang auf eine ganze Reihe von Dateien an.'],
            ['Mixe und .cue-Dateien:', 'füge Tracks zusammen, importiere oder exportiere eine .cue-Datei, erkenne Stille (Auto-Cue) und teile automatisch in WAV-Dateien auf.'],
            ['Aufnahme:', 'nimm direkt über dein Mikrofon oder dein Audiointerface auf.'],
          ],
        },
      ],
      outro: 'Dein Ergebnis bleibt sauber, originalgetreu und bereit zum Teilen!',
    },
    {
      alt: 'ZØNYX zeigt lächelnd auf dich',
      title: 'Jetzt bist du dran!',
      intro: [
        'Du bist nun bereit, deine Sounds mit **Audio ToolZ** zu gestalten, zu schneiden, zu säubern und zu veredeln.',
        '**Bleib ganz entspannt**: Deine Originaldatei ist jederzeit geschützt, jeder Effekt lässt sich live vorhören, und hinter dem **„?“**-Button bin ich immer für dich da.',
      ],
      sections: [
        {
          heading: 'Deine ersten 3 Handgriffe',
          items: [
            ['Öffnen oder neu erstellen (Ctrl+O / Ctrl+N):', 'lade eine Audiodatei oder starte in einer Sekunde ein leeres Dokument.'],
            ['Schneiden, loopen, bearbeiten:', 'erkenne die BPM (Ctrl+B) für taktgenaue Schnitte und öffne dann einen Effekt im Menü Effekte.'],
            ['Jederzeit wieder vorbeischauen:', 'Werkzeuge → Einstellungen → „Tutorial anzeigen“.'],
          ],
        },
      ],
      linksHeading: 'Werde Teil der Audio ToolZ-Community',
      linksText: 'Lust auf Austausch mit der Community, Neuigkeiten oder Unterstützung für freie, unabhängige Software? Triff mich auf Telegram, gib einen Stern auf GitHub oder unterstütze das Projekt über PayPal.',
      outro: 'Viel Spaß bei deiner Session – bis ganz bald im Studio! ZØNYX',
    },
  ],
};
