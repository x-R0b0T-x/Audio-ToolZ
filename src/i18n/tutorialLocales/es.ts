import type { TutorialText } from '../tutorial';

export const tutorialEs: TutorialText = {
  ui: {
    close: 'Cerrar la guía de bienvenida',
    skip: 'No volver a mostrar al iniciar',
    prev: 'Anterior',
    next: 'Siguiente',
    done: 'Finalizar',
    stepOf: (n, total) => `Paso ${n} de ${total}`,
  },
  steps: [
    {
      alt: 'ZØNYX, el robot mascota, te saluda',
      title: 'Bienvenido a Audio ToolZ',
      intro: [
        '¡Hola! Soy **ZØNYX**, tu asistente de estudio.',
        '¡Enhorabuena por tu elección! Entras en el universo de **Audio ToolZ**, un editor de audio **open source** diseñado para combinar velocidad, precisión y placer creativo.',
        '**¿Pero qué lo hace tan diferente?**',
        'Ligero, portátil y funcionando **100 % en local**, **Audio ToolZ** arranca al instante y te permite trabajar sobre una **copia no destructiva** de tus archivos de audio.',
        'Su verdadera baza es su **detección automática de BPM**, extraordinariamente rápida y precisa. Una función que marca la diferencia para **sincronizar tus bucles**, localizar los tiempos y **recortar tus samples** con una precisión milimétrica, acelerando enormemente tu flujo de trabajo.',
        '¡Y eso no es todo!',
        'Todos los **efectos integrados** responden **al instante durante la escucha** y te ofrecen un control preciso sobre el procesamiento de tu sonido.',
        'Esculpir el espectro sonoro, dominar la dinámica, limpiar una grabación o preparar una **exportación con calidad de estudio**: todo ocurre directamente en **Audio ToolZ**, sin instalaciones complejas ni pasos innecesarios.',
        '**Con Audio ToolZ vas directo a lo esencial: sonido, precisión y creatividad.**',
      ],
      outro: '¿Listo? ¡Sígueme!',
    },
    {
      alt: 'ZØNYX examina tu configuración con su lupa',
      title: 'Tu configuración',
      intro: [],
    },
    {
      alt: 'ZØNYX presenta una tarjeta gráfica para los efectos Bloom',
      title: 'Aceleración GPU y efectos Bloom',
      intro: [
        '¡Buenas noticias! El análisis confirma que tu PC cuenta con una **tarjeta gráfica compatible con aceleración GPU**.',
        'Al activar los **efectos Bloom**, tu tarjeta gráfica se encarga de los halos de neón profundos, los destellos luminosos y las animaciones de la interfaz. El **procesamiento de audio sigue siendo 100 % fluido y prioritario**: sin ralentizaciones ni chasquidos mientras trabajas.',
        '**Mantienes el control en todo momento**: actívalo aquí ahora mismo o cámbialo más tarde con un clic mediante la insignia **GPU** en la esquina superior derecha.',
      ],
      outro: '¡Elige la comodidad visual que prefieras!',
    },
    {
      alt: 'ZØNYX ajusta los potenciómetros',
      title: 'Un taller completo, diseñado para la precisión',
      intro: [
        'Aquí mandas tú sin ninguna presión: **cada ajuste se escucha en directo** durante la reproducción, incluso antes de aplicarlo a tu pista. ¡Tómate tu tiempo para experimentar libremente!',
      ],
      sections: [
        {
          heading: 'Precisión y bucles',
          items: [
            ['Edición sobre la forma de onda:', 'selección, cortar / copiar / pegar, recortar, silenciar, pegado mezclado (crossfade) y deshacer / rehacer.'],
            ['Zoom profundo:', 'sumérgete en la forma de onda para clavar cada corte con precisión y vuelve a la vista completa con un clic.'],
            ['Bucles y samples:', 'reproduce un pasaje en bucle, inviértelo, recorta y prepara tus muestras.'],
          ],
        },
        {
          heading: 'Ritmo',
          items: [['Detección de BPM:', 'marcadores de bombos (kicks), rejilla de tempo y ajuste magnético de selecciones para cortar justo a tiempo.']],
        },
        {
          heading: 'Efectos de audio (orden alfabético)',
          items: [
            ['Pop/Clic:', 'repara automáticamente clics, crujidos y ruidos impulsivos en una selección sin alterar el resto de la señal.'],
            ['Z-Chorus:', 'engrosa y ensancha tu sonido con una modulación multivoz suave, ideal para enriquecer voces, guitarras o sintetizadores.'],
            ['Z-Delay:', 'añade ecos sincronizados al tempo en modo Mono, Estéreo o Ping-pong, con control de repeticiones (feedback) y panorámica.'],
            ['Z-Denoiser:', 'reduce eficazmente el ruido de fondo (siseo, zumbido, ambiente) mediante análisis espectral a partir de un perfil de ruido capturado.'],
            ['Z-Equalizer:', 'equilibra y esculpe el espectro en 7 bandas (frecuencia, ganancia, ancho Q y pendientes de filtro), con analizador de entrada y curva de respuesta.'],
            ['Z-Fades:', 'suaviza entradas y salidas (Fade In / Fade Out) con curva lineal, exponencial o en S ajustable a medida.'],
            ['Z-Flanger:', 'genera un barrido armónico fluido y envolvente para dar relieve y movimiento a tus transiciones.'],
            ['Z-Limit/Comp:', 'controla y compacta la dinámica en modo COMP o LIMIT, con envolvente, techo (ceiling) y reducción de ganancia visibles en directo.'],
            ['Z-Pitcher:', 'modifica de forma independiente la velocidad de reproducción o el tono (pitch), ideal para transponer o ajustar un sample con escucha en vivo.'],
            ['Z-Reverb:', 'aporta profundidad y espacio acústico dosificando por separado señal directa, primeras reflexiones y cola de reverberación.'],
            ['Z-Stereo:', 'esculpe la amplitud estéreo en 4 bandas independientes con Stereoize compatible con mono, vectorscopio polar y medidor de correlación en tiempo real.'],
          ],
        },
        {
          heading: 'Análisis visual',
          items: [['Osciloscopio, espectro, espectrograma, vectorscopio, vúmetro y forma de onda en color:', 'supervisa tus niveles, frecuencias e imagen estéreo en tiempo real para ver exactamente lo que escuchas.']],
        },
      ],
      outro: 'Experimenta con libertad: ¡nada es definitivo hasta que lo confirmas!',
    },
    {
      alt: 'ZØNYX sostiene un ratón y te muestra cómo crear tus bucles',
      title: 'Crea tus bucles con el ratón',
      intro: [
        'Para recortar un pasaje o preparar un bucle al instante, **todo se hace directamente con el ratón** sobre la forma de onda: ¡sin menús complicados!',
      ],
      sections: [
        {
          heading: 'Los 3 gestos esenciales',
          items: [
            ['Botón izquierdo mantenido:', 'crea el inicio de tu bucle y desplaza la barra vertical de inicio sobre la forma de onda.'],
            ['Botón derecho mantenido:', 'crea el final de tu bucle y desplaza la barra vertical de fin con el botón derecho.'],
            ['Rueda del ratón:', 'acerca y aleja al instante la forma de onda para alinear tus cortes con precisión milimétrica.'],
          ],
        },
      ],
      closing: [
        'Combina estos gestos con la **detección de BPM (Ctrl+B)** y el ajuste magnético a los kicks para obtener bucles perfectamente clavados al ritmo.',
      ],
      outro: '¡Clic izquierdo, clic derecho, rueda y tu bucle está listo!',
    },
    {
      alt: 'ZØNYX te guía por los efectos',
      title: 'Estoy aquí para guiarte',
      intro: [
        '¿Eres nuevo en un efecto o te intriga algún parámetro técnico? **No te preocupes: permanezco a tu lado en cada ventana del programa.**',
        'No hace falta memorizarlo todo el primer día: trabajes donde trabajes, cuentas con una guía clara y tranquilizadora para avanzar con total confianza.',
      ],
      sections: [
        {
          heading: 'Tu guía integrada, justo cuando la necesitas',
          items: [
            ['Botón «?» en cada efecto:', 'haz clic en la esquina superior derecha de cualquier ventana de efecto y te explicaré el papel de cada ajuste paso a paso.'],
            ['Indicaciones claras en pantalla:', 'pasa el cursor sobre un control para ver su función exacta; los deslizadores y botones se iluminan suavemente para confirmar tu acción.'],
            ['Cero jerga intimidante:', 'avanza a tu ritmo, compara de oído y mantén siempre el control total.'],
          ],
        },
      ],
      outro: 'Nunca estás solo: ¡siempre estoy a un clic de distancia!',
    },
    {
      alt: 'ZØNYX se rasca la cabeza con gesto confuso',
      title: '¡Que no cunda el pánico!',
      intro: [
        '**Audio ToolZ está diseñado para que no puedas romper nada.** Cada herramienta se ha creado para dejarte probar sin riesgos: no necesitas ser experto para avanzar con tranquilidad.',
        'Prueba, compara y vuelve a empezar: **puedes equivocarte sin perder jamás tu trabajo.**',
      ],
      sections: [
        {
          heading: 'Tus protecciones en cada paso',
          items: [
            ['Tu archivo original nunca se toca:', 'trabajas siempre sobre una copia en memoria. El archivo guardado en tu disco no se sobrescribe durante la edición.'],
            ['Todo se deshace y se rehace (Ctrl + Z / Ctrl + Y):', '¿una prueba no te convence? Vuelve atrás con un gesto y rehácelo si cambias de opinión.'],
            ['Nada se aplica sin tu consentimiento:', 'cada efecto se escucha primero en directo. Tu sonido solo cambia de forma permanente cuando lo confirmas.'],
            ['Aviso antes de salir:', 'si tu trabajo aún no se ha exportado, te avisaré antes de cerrar para evitar cualquier sorpresa desagradable.'],
          ],
        },
      ],
      closing: [
        'Así que respira, experimenta y deja fluir tu creatividad: **en cada paso mantienes el control.**',
      ],
      outro: 'Crea con total tranquilidad: ¡Audio ToolZ protege tu trabajo!',
    },
    {
      alt: 'ZØNYX levanta los pulgares muy contento',
      title: 'Guarda con la calidad que elijas',
      intro: [
        '¿Tu sonido suena exactamente como lo imaginabas? **¡Genial!** Solo queda guardarlo: **tú eliges el formato y la calidad**, y yo me encargo del resto.',
        'Al abrir archivos, **Audio ToolZ no te pone barreras**: lee prácticamente todos los formatos de audio habituales e incluso la pista de audio de varios vídeos.',
      ],
      sections: [
        {
          heading: 'Al abrir: 15 extensiones compatibles',
          items: [
            ['WAV:', '.wav'],
            ['MP3:', '.mp3'],
            ['FLAC:', '.flac'],
            ['Ogg (Vorbis, Opus):', '.ogg, .oga, .opus'],
            ['AAC y MPEG-4:', '.aac, .m4a, .mp4'],
            ['AIFF:', '.aif, .aiff'],
            ['CAF (Apple):', '.caf'],
            ['Matroska y WebM:', '.mka, .mkv, .webm (también se abre la pista de audio de un vídeo)'],
            ['Decodificador de respaldo integrado:', 'si el decodificador habitual falla, entra en acción un segundo decodificador. En casos poco frecuentes, es posible que el códec exacto de un archivo no se reconozca.'],
          ],
        },
        {
          heading: 'Al exportar: tú decides',
          items: [
            ['WAV:', 'PCM de 16 bits, PCM de 24 bits o coma flotante de 32 bits, para una fidelidad pura de estudio.'],
            ['MP3:', '128, 192, 256 o 320 kbps, para compartir fácilmente en cualquier parte.'],
            ['FLAC:', 'compresión sin pérdida (niveles 0, 2 o 5), para archivar sin ninguna degradación.'],
            ['OGG Vorbis:', 'calidad ajustable del 1 al 10, para encontrar el equilibrio ideal entre tamaño y fidelidad.'],
          ],
        },
        {
          heading: 'Para llegar aún más lejos',
          items: [
            ['Procesamiento por lotes:', 'aplica de una sola vez los mismos ajustes a toda una serie de archivos.'],
            ['Mezclas y archivos .cue:', 'ensambla tus pistas, importa o exporta un .cue, detecta silencios (Auto-Cue) y divide automáticamente en WAV.'],
            ['Grabación:', 'captura audio directamente desde tu micrófono o interfaz de sonido.'],
          ],
        },
      ],
      outro: '¡Tu mezcla queda limpia, fiel y lista para compartir!',
    },
    {
      alt: 'ZØNYX te señala sonriendo',
      title: '¡Tu turno!',
      intro: [
        'Ya estás listo para crear, recortar, limpiar y realzar tus sonidos con **Audio ToolZ**.',
        '**Mantén la tranquilidad**: tu archivo original está siempre protegido, cada efecto se escucha en directo y sigo disponible en cualquier momento detrás del botón **«?»**.',
      ],
      sections: [
        {
          heading: 'Tus 3 primeros reflejos',
          items: [
            ['Abrir o crear (Ctrl+O / Ctrl+N):', 'importa un archivo de audio o inicia un documento en blanco en un segundo.'],
            ['Recortar, hacer bucles, procesar:', 'detecta el BPM (Ctrl+B) para alinear tus cortes al ritmo y abre un efecto en el menú Efectos.'],
            ['Volver a verme en cualquier momento:', 'Herramientas → Ajustes → «Mostrar el tutorial».'],
          ],
        },
      ],
      linksHeading: 'Únete a la aventura de Audio ToolZ',
      linksText: '¿Quieres charlar con la comunidad, seguir las novedades o apoyar un software libre e independiente? Encuéntrame en Telegram, deja una estrella en GitHub o apoya el proyecto en PayPal.',
      outro: '¡Excelente sesión y hasta muy pronto en tu estudio! ZØNYX',
    },
  ],
};
