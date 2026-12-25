import type { TutorialText } from '../tutorial';

export const tutorialPt: TutorialText = {
  ui: {
    close: 'Fechar o guia de boas-vindas',
    skip: 'Não voltar a mostrar ao iniciar',
    prev: 'Anterior',
    next: 'Seguinte',
    done: 'Concluir',
    stepOf: (n, total) => `Passo ${n} de ${total}`,
  },
  steps: [
    {
      alt: 'ZØNYX, o robô mascote, cumprimenta-o',
      title: 'Bem-vindo ao Audio ToolZ',
      intro: [
        'Olá, eu sou o **ZØNYX**, o seu assistente de estúdio!',
        'Parabéns pela escolha! Está a entrar no universo do **Audio ToolZ**, um editor de áudio **open source** concebido para unir velocidade, precisão e prazer criativo.',
        '**Mas o que o torna tão diferente?**',
        'Leve, portátil e a funcionar **100% localmente**, o **Audio ToolZ** arranca num instante e permite-lhe trabalhar numa **cópia não destrutiva** dos seus ficheiros de áudio.',
        'O seu verdadeiro trunfo é a **deteção automática de BPM**, particularmente rápida e precisa. Uma funcionalidade que faz toda a diferença para **sincronizar os seus loops**, identificar os tempos e **recortar os seus samples** com precisão notável, acelerando drasticamente o seu fluxo de trabalho.',
        'E não é tudo!',
        'Todos os **efeitos integrados** respondem **instantaneamente durante a audição** e oferecem-lhe um controlo preciso sobre o processamento do seu som.',
        'Esculpir o espectro sonoro, dominar a dinâmica, limpar uma gravação ou preparar uma **exportação com qualidade de estúdio**: tudo acontece diretamente no **Audio ToolZ**, sem instalações complexas nem passos supérfluos.',
        '**Com o Audio ToolZ vai direto ao essencial: som, precisão e criatividade.**',
      ],
      outro: 'Pronto? Siga-me!',
    },
    {
      alt: 'ZØNYX examina a sua configuração com a lupa',
      title: 'A sua configuração',
      intro: [],
    },
    {
      alt: 'ZØNYX apresenta uma placa gráfica para os efeitos Bloom',
      title: 'Aceleração GPU e efeitos Bloom',
      intro: [
        'Boas notícias: a análise confirma que o seu PC dispõe de uma **placa gráfica compatível com aceleração GPU**!',
        'Ao ativar os **efeitos Bloom**, a sua placa gráfica assume os halos néon profundos, os brilhos luminosos e as animações da interface. O **processamento de áudio mantém-se 100% fluido e prioritário**: sem lentidão nem estalidos durante o trabalho.',
        '**Mantém o controlo em qualquer momento**: ative já aqui ou alterne com um clique mais tarde através do emblema **GPU** no canto superior direito da janela.',
      ],
      outro: 'Escolha o conforto visual de que mais gosta!',
    },
    {
      alt: 'ZØNYX ajusta os botões',
      title: 'Uma oficina completa, pensada para a precisão',
      intro: [
        'Aqui está no comando sem qualquer pressão: **cada ajuste ouve-se em tempo real** durante a reprodução, antes mesmo de ser aplicado à sua faixa. Experimente à vontade de ouvido!',
      ],
      sections: [
        {
          heading: 'Precisão e loops',
          items: [
            ['Edição na forma de onda:', 'seleção, cortar / copiar / colar, recortar, silêncio, colar misturado (crossfade) e desfazer / refazer.'],
            ['Zoom profundo:', 'mergulhe na forma de onda para alinhar cada corte com precisão e volte à vista completa com um clique.'],
            ['Loops e samples:', 'reproduza um trecho em loop, inverta-o, recorte e prepare as suas amostras.'],
          ],
        },
        {
          heading: 'Ritmo',
          items: [['Deteção de BPM:', 'marcadores de kicks, grelha de tempo e encaixe magnético das seleções para cortar exatamente no tempo.']],
        },
        {
          heading: 'Efeitos de áudio (por ordem alfabética)',
          items: [
            ['Pop/Clic:', 'repara automaticamente cliques, estalidos e ruídos impulsivos numa seleção sem alterar o resto do sinal.'],
            ['Z-Chorus:', 'engrossa e alarga o seu som com uma modulação multivoz suave, ideal para enriquecer vozes, guitarras ou sintetizadores.'],
            ['Z-Delay:', 'adiciona ecos sincronizados ao tempo em modo Mono, Estéreo ou Ping-pong, com controlos de repetições e panorâmica.'],
            ['Z-Denoiser:', 'reduz eficazmente o ruído de fundo (chiado, zumbido, ambiente) por análise espectral a partir de um perfil de ruído capturado.'],
            ['Z-Equalizer:', 'equilibra e esculpe o espectro em 7 bandas (frequência, ganho, largura Q e declives de filtro), com analisador de entrada e curva de resposta.'],
            ['Z-Fades:', 'suaviza entradas e saídas (Fade In / Fade Out) com curva linear, exponencial ou em S ajustável à medida.'],
            ['Z-Flanger:', 'gera um varrimento harmónico fluido e envolvente para dar relevo e movimento às suas transições.'],
            ['Z-Limit/Comp:', 'domina e densifica a dinâmica em modo COMP ou LIMIT, com envolvente, teto (ceiling) e redução de ganho visíveis em direto.'],
            ['Z-Pitcher:', 'modifica de forma independente a velocidade de reprodução ou a altura (pitch), ideal para transpor ou ajustar um sample em audição direta.'],
            ['Z-Reverb:', 'dá profundidade e espaço acústico doseando separadamente sinal direto, primeiras reflexões e cauda de reverberação.'],
            ['Z-Stereo:', 'esculpe a largura estéreo em 4 bandas independentes com Stereoize compatível com mono, vetorscópio polar e medidor de correlação em tempo real.'],
          ],
        },
        {
          heading: 'Análise visual',
          items: [['Osciloscópio, espectro, espectrograma, vetorscópio, VU-meter e forma de onda colorida:', 'monitorize níveis, frequências e imagem estéreo em tempo real para ver exatamente o que ouve.']],
        },
      ],
      outro: 'Experimente livremente: nada é definitivo até confirmar!',
    },
    {
      alt: 'ZØNYX segura um rato e mostra-lhe como criar os seus loops',
      title: 'Crie os seus loops com o rato',
      intro: [
        'Para recortar uma passagem ou preparar um loop num instante, **tudo se faz diretamente com o rato** sobre a forma de onda: sem menus complicados!',
      ],
      sections: [
        {
          heading: 'Os 3 gestos essenciais',
          items: [
            ['Botão esquerdo pressionado:', 'cria o início do seu loop e move a barra vertical inicial sobre a forma de onda.'],
            ['Botão direito pressionado:', 'cria o fim do seu loop e move a barra vertical final com o botão direito.'],
            ['Roda do rato:', 'aproxima e afasta instantaneamente a forma de onda para alinhar os seus cortes com precisão.'],
          ],
        },
      ],
      closing: [
        'Combine estes gestos com a **deteção de BPM (Ctrl+B)** e o encaixe nos kicks para obter loops perfeitamente sincronizados com o ritmo!',
      ],
      outro: 'Clique esquerdo, clique direito, roda do rato e o seu loop está pronto!',
    },
    {
      alt: 'ZØNYX orienta-o nos efeitos',
      title: 'Estou aqui para o guiar',
      intro: [
        'A começar num efeito ou curioso sobre um termo técnico? **Não se preocupe: fico ao seu lado em cada janela do programa.**',
        'Não precisa de memorizar tudo no primeiro dia: onde quer que trabalhe, conta com um acompanhamento claro e tranquilizador para avançar com confiança.',
      ],
      sections: [
        {
          heading: 'O seu guia integrado, no momento certo',
          items: [
            ['Botão «?» em cada efeito:', 'clique no canto superior direito de qualquer janela de efeito e eu explico-lhe de forma simples o papel de cada ajuste, passo a passo.'],
            ['Referências claras no ecrã:', 'passe o cursor sobre um controlo para ver a sua utilidade exata; cursores e botões iluminam-se suavemente para confirmar a sua ação.'],
            ['Zero jargão intimidante:', 'progrida ao seu ritmo, compare de ouvido e mantenha sempre o controlo total.'],
          ],
        },
      ],
      outro: 'Nunca está sozinho: estou sempre à distância de um clique!',
    },
    {
      alt: 'ZØNYX coça a cabeça, com ar confuso',
      title: 'Sem pânico!',
      intro: [
        '**O Audio ToolZ foi pensado para que não consiga estragar nada.** Cada ferramenta foi concebida para o deixar experimentar sem riscos: não precisa de ser especialista para avançar com tranquilidade.',
        'Teste, compare, recomece: **pode enganar-se sem nunca perder o seu trabalho.**',
      ],
      sections: [
        {
          heading: 'As suas proteções, em cada etapa',
          items: [
            ['O seu ficheiro original nunca é tocado:', 'trabalha numa cópia mantida em memória. O ficheiro guardado no disco nunca é substituído durante a edição.'],
            ['Tudo se desfaz e refaz (Ctrl + Z / Ctrl + Y):', 'uma tentativa não agradou? Volte atrás num gesto e refaça se mudar de ideias.'],
            ['Nada é aplicado sem o seu acordo:', 'cada efeito ouve-se primeiro em direto. O seu som só muda definitivamente quando confirmar.'],
            ['Um aviso antes de sair:', 'se o seu trabalho ainda não foi exportado, aviso-o antes de fechar para evitar qualquer surpresa desagradável.'],
          ],
        },
      ],
      closing: [
        'Por isso, respire, experimente e dê asas à criatividade: **em cada etapa, mantém o controlo.**',
      ],
      outro: 'Crie de espírito tranquilo: o Audio ToolZ protege o seu trabalho!',
    },
    {
      alt: 'ZØNYX faz sinal de positivo, muito contente',
      title: 'Guarde na qualidade que escolher',
      intro: [
        'O seu som está exatamente como imaginava? **Parabéns!** Só falta guardá-lo: **escolhe o formato e a qualidade**, e eu trato do resto.',
        'Ao abrir ficheiros, **o Audio ToolZ não lhe coloca barreiras**: lê praticamente todos os formatos de áudio comuns e até a faixa de áudio de vários vídeos.',
      ],
      sections: [
        {
          heading: 'Ao abrir: 15 extensões suportadas',
          items: [
            ['WAV:', '.wav'],
            ['MP3:', '.mp3'],
            ['FLAC:', '.flac'],
            ['Ogg (Vorbis, Opus):', '.ogg, .oga, .opus'],
            ['AAC e MPEG-4:', '.aac, .m4a, .mp4'],
            ['AIFF:', '.aif, .aiff'],
            ['CAF (Apple):', '.caf'],
            ['Matroska e WebM:', '.mka, .mkv, .webm (a faixa de áudio de um vídeo também abre)'],
            ['Descodificador de recurso integrado:', 'se o descodificador habitual falhar, um segundo assume o controlo. Em casos raros, o codec exato de um ficheiro pode ainda assim não ser reconhecido.'],
          ],
        },
        {
          heading: 'Ao exportar: mantém a escolha',
          items: [
            ['WAV:', 'PCM 16 bits, PCM 24 bits ou vírgula flutuante 32 bits, para uma fidelidade pura de estúdio.'],
            ['MP3:', '128, 192, 256 ou 320 kbps, para partilhar facilmente em todo o lado.'],
            ['FLAC:', 'compressão sem perdas (níveis 0, 2 ou 5), para arquivar sem qualquer degradação.'],
            ['OGG Vorbis:', 'qualidade ajustável de 1 a 10, para equilibrar peso e fidelidade.'],
          ],
        },
        {
          heading: 'Para ir ainda mais longe',
          items: [
            ['Processamento em lote:', 'aplique de uma só vez as mesmas definições a toda uma série de ficheiros.'],
            ['Mixes e ficheiros .cue:', 'junte as suas faixas, importe ou exporte um .cue, detete silêncios (Auto-Cue) e divida automaticamente em WAV.'],
            ['Gravação:', 'capture diretamente a partir do seu microfone ou interface de áudio.'],
          ],
        },
      ],
      outro: 'O seu resultado fica limpo, fiel e pronto a partilhar!',
    },
    {
      alt: 'ZØNYX aponta para si a sorrir',
      title: 'Agora é consigo!',
      intro: [
        'Está agora pronto para criar, recortar, limpar e elevar os seus sons com o **Audio ToolZ**.',
        '**Mantenha a tranquilidade**: o seu ficheiro original está sempre protegido, cada efeito ouve-se em direto e continuo disponível a qualquer momento por trás do botão **«?»**.',
      ],
      sections: [
        {
          heading: 'Os seus 3 primeiros reflexos',
          items: [
            ['Abrir ou criar (Ctrl+O / Ctrl+N):', 'importe um ficheiro de áudio ou inicie um documento em branco num segundo.'],
            ['Recortar, fazer loops, processar:', 'detete o BPM (Ctrl+B) para alinhar os cortes ao tempo e abra um efeito no menu Efeitos.'],
            ['Voltar a ver-me a qualquer momento:', 'Ferramentas → Definições → «Mostrar tutorial».'],
          ],
        },
      ],
      linksHeading: 'Junte-se à aventura Audio ToolZ',
      linksText: 'Quer trocar ideias com a comunidade, acompanhar as novidades ou apoiar um software livre e independente? Encontre-me no Telegram, deixe uma estrela no GitHub ou apoie o projeto no PayPal.',
      outro: 'Excelente sessão e até breve no seu estúdio! ZØNYX',
    },
  ],
};
