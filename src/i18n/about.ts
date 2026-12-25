import type { Lang } from './index';
import { RELEASE_ADDITIONS, RELEASE_FIXES } from '../releaseNotes';

export interface AboutUiText {
  close: string;
  telegram: string;
  github: string;
  donate: string;
  linkError: string;
  since: string;
  additions: string;
  fixes: string;
  resizeAria: string;
  resizeTitle: string;
}

export const aboutText: Record<Lang, AboutUiText> = {
  fr: {
    close: 'Fermer',
    telegram: 'Rejoindre la communauté Telegram',
    github: 'Visiter le dépôt GitHub',
    donate: 'Faire un don',
    linkError: 'Impossible d’ouvrir le lien dans le navigateur.',
    since: 'Nouveautés de la version 2.0',
    additions: 'Nouveautés et améliorations',
    fixes: 'Corrections et confort',
    resizeAria: 'Redimensionner la fenêtre À propos',
    resizeTitle: 'Glisser pour redimensionner',
  },
  en: {
    close: 'Close',
    telegram: 'Join the Telegram community',
    github: 'Visit the GitHub repository',
    donate: 'Make a donation',
    linkError: 'Unable to open the link in the browser.',
    since: 'What’s new in version 2.0',
    additions: 'New features and improvements',
    fixes: 'Fixes and comfort',
    resizeAria: 'Resize the About window',
    resizeTitle: 'Drag to resize',
  },
  es: {
    close: 'Cerrar',
    telegram: 'Unirse a la comunidad de Telegram',
    github: 'Visitar el repositorio de GitHub',
    donate: 'Hacer una donación',
    linkError: 'No se pudo abrir el enlace en el navegador.',
    since: 'Novedades de la versión 2.0',
    additions: 'Novedades y mejoras',
    fixes: 'Correcciones y comodidad',
    resizeAria: 'Redimensionar la ventana Acerca de',
    resizeTitle: 'Arrastra para redimensionar',
  },
  de: {
    close: 'Schließen',
    telegram: 'Der Telegram-Community beitreten',
    github: 'GitHub-Repository besuchen',
    donate: 'Spenden',
    linkError: 'Der Link konnte nicht im Browser geöffnet werden.',
    since: 'Neuheiten in Version 2.0',
    additions: 'Neuerungen und Verbesserungen',
    fixes: 'Korrekturen und Komfort',
    resizeAria: 'Über-Fenster in der Größe ändern',
    resizeTitle: 'Ziehen zum Ändern der Größe',
  },
  it: {
    close: 'Chiudi',
    telegram: 'Unisciti alla community Telegram',
    github: 'Visita il repository GitHub',
    donate: 'Fai una donazione',
    linkError: 'Impossibile aprire il link nel browser.',
    since: 'Novità della versione 2.0',
    additions: 'Novità e miglioramenti',
    fixes: 'Correzioni e comfort',
    resizeAria: 'Ridimensiona la finestra Informazioni',
    resizeTitle: 'Trascina per ridimensionare',
  },
  pt: {
    close: 'Fechar',
    telegram: 'Aderir à comunidade Telegram',
    github: 'Visitar o repositório GitHub',
    donate: 'Fazer um donativo',
    linkError: 'Não foi possível abrir a ligação no navegador.',
    since: 'Novidades da versão 2.0',
    additions: 'Novidades e melhorias',
    fixes: 'Correções e conforto',
    resizeAria: 'Redimensionar a janela Sobre',
    resizeTitle: 'Arrastar para redimensionar',
  },
  nl: {
    close: 'Sluiten',
    telegram: 'Word lid van de Telegram-community',
    github: 'Bezoek de GitHub-repository',
    donate: 'Doe een donatie',
    linkError: 'Kan de link niet openen in de browser.',
    since: 'Nieuw in versie 2.0',
    additions: 'Nieuwe functies en verbeteringen',
    fixes: 'Oplossingen en comfort',
    resizeAria: 'Venster Over verkleinen of vergroten',
    resizeTitle: 'Sleep om het formaat te wijzigen',
  },
  ja: {
    close: '閉じる',
    telegram: 'Telegram コミュニティに参加',
    github: 'GitHub リポジトリを見る',
    donate: '寄付する',
    linkError: 'ブラウザでリンクを開けませんでした。',
    since: 'バージョン 2.0 の新機能',
    additions: '新機能と改善',
    fixes: '修正と快適性',
    resizeAria: 'バージョン情報ウィンドウのサイズ変更',
    resizeTitle: 'ドラッグしてサイズ変更',
  },
  zh: {
    close: '关闭',
    telegram: '加入 Telegram 社区',
    github: '访问 GitHub 仓库',
    donate: '捐赠支持',
    linkError: '无法在浏览器中打开链接。',
    since: '2.0 版本新特性',
    additions: '新增功能与改进',
    fixes: '修复与体验优化',
    resizeAria: '调整“关于”窗口大小',
    resizeTitle: '拖动以调整大小',
  },
  ko: {
    close: '닫기',
    telegram: 'Telegram 커뮤니티 참여',
    github: 'GitHub 저장소 방문',
    donate: '후원하기',
    linkError: '브라우저에서 링크를 열 수 없습니다.',
    since: '버전 2.0의 새로운 기능',
    additions: '새로운 기능 및 개선 사항',
    fixes: '수정 사항 및 편의성',
    resizeAria: '정보 창 크기 조절',
    resizeTitle: '드래그하여 크기 조절',
  },
};

export const RELEASE_ADDITIONS_EN = [
  'New Z-Mastering studio: dedicated 3-column mastering console (Audio Track with +6 to -18 dB precision fader, L/R trim and continuous Stereo/Mono M/S width; drag-and-drop Effects Rack with module & chain presets; Master bus with brickwall 0 dBFS safety ceiling, graduated LED meters with red Peak Hold, and LUFS / dBFS / RMS / LRA readouts) plus three built-in native modules: Z-Maximizer, Z-Bass Control, and Z-Unlimiter.',
  '60 FPS Z-Mastering visualizer: true-RMS 3D volumetric spectrum analyzer (-66 dB floor), real-time stereo Oscilloscope mode, tempo-pulsing neon track title, transport bar with saved settings, and ZØNYX close confirmation.',
  'New Z-Multiband Monster & Z-VoX studio processors: configurable 3/4/5-band multiband dynamics with custom transfer curves, live 4x True Peak readout, 45 factory + custom presets, and complete 4-column vocal chain (Dynamics, Tone with AIR+, BPM-synced Space Reverb/Delay & Ping-Pong, and 8 creative SFX engines).',
  'Dedicated Z-Compressor, Z-Limiter (Lookahead & 4x True Peak), and Z-Clipper (Soft/Warm/Tight/Hard with oversampling), alongside Z-Pop/Click, Z-Reviver, Z-Transient, Z-Deesser, and 4-band Z-Stereo.',
  'Upgraded Z-Delay (Wow/Flutter, alternating Ping-Pong), Z-Reverb (Spring mode & 8x8 Hadamard FDN), and redesigned Z-Chorus & Z-Flanger (Through-Zero phase lock, LFO Bloom scope, and Tempo sync).',
  'Zero-latency real-time AudioWorklet engine (~2.6 ms) with 60 FPS waveform precision, WebGL2 GPU Bloom acceleration, and Edit → Reverse.',
  'New Z-Ripper (Audio CD), Z-Tag (Metadata) & Z-Splitter (.cue) studio tools: Audio CD ripping (tracks or full image + .cue, DiscID MusicBrainz / Apple Music / Discogs + HD covers), safe atomic metadata editor for 8 formats powered by Lofty 0.26.0, and lossless .cue splitting with HTOA/pregap support.',
  'New Join Files (Mix / .cue), Auto-Cue & Batch tools: combine files or open tabs into a continuous mix with automatic .cue generation, detect silence cue points (Auto-Cue), import/export .cue sheets, split by cue markers (.cue → WAV), and run multi-file Batch processing.',
  'International welcome with ZØNYX: instant 10-language selector with clickable color SVG flags (FR, EN, ES, DE, IT, PT, NL, JA, ZH, KO), full UI/preset/tutorial/help translations, unified effect titles, Matrix theme, and 8 hidden Easter Eggs.',
];

export const RELEASE_FIXES_EN = [
  'Unified Wet/Dry contract in Z-Mastering: eliminated double Wet/Dry on Z-Delay, Z-Reverb, Z-Chorus, and Z-Flanger, preserved Through-Zero phase, and disabled internal Mix knobs in rack mode ("Controlled by Slot Mix").',
  'Real-time / export parity: fixed offline latency alignment on Z-Clipper, clean delay initialization on Z-Delay, click-free bypass, and bit-exact neutral pass-through.',
  'Metadata reliability: upgraded to Lofty 0.26.0 with verified bit-exact audio preservation across all supported formats.',
  'Audio & UI performance: eliminated computing lag across real-time AudioWorklet effects, unlocked 60+ FPS visualizers, and refined kick attack alignment.',
  'Compact standalone portable Windows build (~11.8 MB) with crisp multi-resolution icon, idle ZØNYX mascot behavior, and unified confirmation dialogs.',
];

const RELEASE_NOTES_LOCALIZED: Record<Lang, { additions: string[]; fixes: string[] }> = {
  fr: { additions: RELEASE_ADDITIONS, fixes: RELEASE_FIXES },
  en: { additions: RELEASE_ADDITIONS_EN, fixes: RELEASE_FIXES_EN },
  es: {
    additions: [
      'Nuevo estudio Z-Mastering: consola de masterización de 3 columnas (pista de audio con fader de precisión, balance I/D y anchura estéreo/mono M/S; rack de efectos arrastrable; bus Master con limitador 0 dBFS, medidores LED con Peak Hold y lecturas LUFS / dBFS / RMS / LRA) más los módulos nativos Z-Maximizer, Z-Bass Control y Z-Unlimiter.',
      'Visualizador Z-Mastering a 60 FPS: analizador de espectro 3D true-RMS, osciloscopio estéreo en tiempo real y barra de transporte dedicada.',
      'Nuevos procesadores Z-Multiband Monster y Z-VoX: dinámica multibanda de 3/4/5 bandas con curvas personalizables, True Peak 4x y 45 presets, más cadena vocal completa de 4 columnas (Dynamics, Tone con AIR+, Space con sincronización BPM y Ping-Pong, y 8 motores SFX).',
      'Nuevos módulos Z-Compressor, Z-Limiter, Z-Clipper, Z-Pop/Clic, Z-Reviver, Z-Transient, Z-Deesser y Z-Stereo con procesamiento AudioWorklet de latencia ultrabaja.',
      'Z-Delay (Wow/Flutter, Ping-Pong alterno), Z-Reverb (Spring y FDN 8x8 Hadamard) y rediseño completo de Z-Chorus y Z-Flanger con osciloscopio LFO, Bloom GPU WebGL2 y sincronización de tempo.',
      'Nuevas herramientas Z-Ripper (extracción CD Audio + DiscID y carátulas HD), Z-Tag (editor seguro de metadatos en 8 formatos con Lofty 0.26.0) y Z-Splitter (división .cue sin pérdida con HTOA).',
      'Nuevas herramientas de mezcla y flujo: Unir archivos (Mix / .cue), Auto-Cue (detección automática de silencios), importar/exportar .cue, división por marcadores (.cue → WAV) y Procesamiento por lotes (Batch).',
      'Bienvenida internacional con ZØNYX: selector interactivo de 10 idiomas con banderas SVG, tutorial ampliado, tema Matrix y 8 Easter Eggs ocultos.',
    ],
    fixes: [
      'Rendimiento de audio e interfaz: latencia eliminada en efectos AudioWorklet y visualizadores fluidos a 60+ FPS.',
      'Títulos de efectos unificados, mezcla Wet/Dry coherente en Z-Mastering, latencia offline corregida en Z-Clipper y paridad entre escucha en directo y exportación.',
      'Fiabilidad de metadatos: actualización a Lofty 0.26.0 con preservación bit-exact del flujo de audio en todos los formatos.',
      'Versión portátil ligera para Windows (~11,8 MB) con icono multirresolución nítido y diálogos de confirmación unificados.',
    ],
  },
  de: {
    additions: [
      'Neues Z-Mastering-Studio: 3-Spalten-Mastering-Konsole (Audiospur mit Präzisionsfader, L/R-Trim und Stereo/Mono-M/S-Breite; Drag-and-Drop-Effekt-Rack; Master-Bus mit 0-dBFS-Sicherheitslimiter, LED-Pegelmetern mit Peak Hold sowie LUFS / dBFS / RMS / LRA) plus native Module Z-Maximizer, Z-Bass Control und Z-Unlimiter.',
      '60-FPS-Z-Mastering-Visualizer: True-RMS-3D-Spektrumanalysator, Echtzeit-Stereo-Oszilloskop und dedizierte Transportleiste.',
      'Neue Prozessoren Z-Multiband Monster & Z-VoX: 3/4/5-Band-Multiband-Dynamik mit frei formbaren Kurven, True-Peak-4x und 45 Presets sowie komplette 4-Spalten-Vocal-Chain (Dynamics, Tone mit AIR+, Space mit BPM-Sync & Ping-Pong, 8 SFX-Engines).',
      'Neue Module Z-Compressor, Z-Limiter, Z-Clipper, Z-Pop/Clic, Z-Reviver, Z-Transient, Z-Deesser und Z-Stereo mit latenzarmer AudioWorklet-Engine.',
      'Erweitertes Z-Delay (Wow/Flutter, alternierendes Ping-Pong), Z-Reverb (Spring & 8x8-Hadamard-FDN) und komplett überarbeitetes Z-Chorus & Z-Flanger mit LFO-Oszilloskop, WebGL2-GPU-Bloom und Tempo-Sync.',
      'Neue Studio-Tools Z-Ripper (Audio-CD-Ripper mit DiscID & HD-Covern), Z-Tag (sicherer Metadaten-Editor für 8 Formate mit Lofty 0.26.0) und Z-Splitter (verlustfreies .cue-Splitting inkl. HTOA).',
      'Neue Mix- & Workflow-Tools: Dateien zusammenfügen (Mix / .cue), Auto-Cue (automatische Stille-Erkennung), .cue-Import/-Export, Aufteilen nach Markern (.cue → WAV) und Stapelverarbeitung (Batch).',
      'Internationaler Start mit ZØNYX: interaktive 10-Sprachen-Auswahl mit farbigen SVG-Flaggen, erweitertes Tutorial, Matrix-Design und 8 versteckte Easter Eggs.',
    ],
    fixes: [
      'Audio- & UI-Leistung: Rechenverzögerungen bei Echtzeit-AudioWorklet-Effekten beseitigt und 60+-FPS-Darstellung freigeschaltet.',
      'Einheitliche Effekttitel, konsistenter Wet/Dry-Slot-Mix in Z-Mastering, korrigierte Offline-Latenz bei Z-Clipper und Parität zwischen Echtzeit und Offline-Export.',
      'Metadaten-Sicherheit: Upgrade auf Lofty 0.26.0 mit bitgenauer Erhaltung der Audiodaten über alle Formate.',
      'Kompakte portable Windows-Version (~11,8 MB) mit hochauflösendem Icon und einheitlichen Bestätigungsdialogen.',
    ],
  },
  it: {
    additions: [
      'Nuovo studio Z-Mastering: console a 3 colonne (traccia audio con fader di precisione, bilanciamento S/D e ampiezza stereo/mono M/S; rack effetti drag-and-drop; bus Master con limiter 0 dBFS, LED meter con Peak Hold e letture LUFS / dBFS / RMS / LRA) più moduli nativi Z-Maximizer, Z-Bass Control e Z-Unlimiter.',
      'Visualizzatore Z-Mastering a 60 FPS: analizzatore di spettro 3D true-RMS, oscilloscopio stereo in tempo reale e barra di trasporto dedicata.',
      'Nuovi processori Z-Multiband Monster e Z-VoX: dinamica multibanda a 3/4/5 bande con curve personalizzabili, True Peak 4x e 45 preset, più catena vocale completa a 4 colonne (Dynamics, Tone con AIR+, Space con sync BPM e Ping-Pong, 8 motori SFX).',
      'Nuovi moduli Z-Compressor, Z-Limiter, Z-Clipper, Z-Pop/Clic, Z-Reviver, Z-Transient, Z-Deesser e Z-Stereo con motore AudioWorklet a bassissima latenza.',
      'Z-Delay (Wow/Flutter, Ping-Pong alternato), Z-Reverb (Spring e FDN 8x8 Hadamard) e restyling di Z-Chorus e Z-Flanger con oscilloscopio LFO, Bloom GPU WebGL2 e sincronizzazione tempo.',
      'Nuovi strumenti Z-Ripper (estrazione CD Audio + DiscID e copertine HD), Z-Tag (editor metadati atomico per 8 formati con Lofty 0.26.0) e Z-Splitter (divisione .cue lossless con HTOA).',
      'Nuovi strumenti Mix & Workflow: Unisci file (Mix / .cue), Auto-Cue (rilevamento automatico dei silenzi), importa/esporta .cue, divisione per marcatori (.cue → WAV) ed Elaborazione in batch.',
      'Accoglienza internazionale con ZØNYX: selettore cliccabile in 10 lingue con bandiere SVG, tutorial esteso, tema Matrix e 8 Easter Egg segreti.',
    ],
    fixes: [
      'Prestazioni audio e UI: eliminati i ritardi sugli effetti AudioWorklet in tempo reale con visualizzatori fluidi a 60+ FPS.',
      'Titoli degli effetti uniformati, gestione coerente del Mix Wet/Dry in Z-Mastering, latenza offline corretta su Z-Clipper e parità tra tempo reale ed esportazione.',
      'Affidabilità metadati: aggiornamento a Lofty 0.26.0 con preservazione bit-exact del flusso audio su tutti i formati.',
      'Build portatile Windows compatta (~11,8 MB) con icona multi-risoluzione nitida e dialoghi di conferma unificati.',
    ],
  },
  pt: {
    additions: [
      'Novo estúdio Z-Mastering: consola de masterização de 3 colunas (faixa áudio com fader de precisão, ajuste E/D e largura estéreo/mono M/S; rack de efeitos arrastável; barramento Master com limitador 0 dBFS, medidores LED com Peak Hold e leituras LUFS / dBFS / RMS / LRA) mais módulos nativos Z-Maximizer, Z-Bass Control e Z-Unlimiter.',
      'Visualizador Z-Mastering a 60 FPS: analisador de espetro 3D true-RMS, osciloscópio estéreo em tempo real e barra de transporte dedicada.',
      'Novos processadores Z-Multiband Monster e Z-VoX: dinâmica multibanda de 3/4/5 bandas com curvas personalizáveis, True Peak 4x e 45 predefinições, mais cadeia vocal completa de 4 colunas (Dynamics, Tone com AIR+, Space com sincronização BPM e Ping-Pong, 8 motores SFX).',
      'Novos módulos Z-Compressor, Z-Limiter, Z-Clipper, Z-Pop/Clic, Z-Reviver, Z-Transient, Z-Deesser e Z-Stereo com motor AudioWorklet de baixíssima latência.',
      'Z-Delay (Wow/Flutter, Ping-Pong alternado), Z-Reverb (Spring e FDN 8x8 Hadamard) e remodelação do Z-Chorus e Z-Flanger com osciloscópio LFO, Bloom GPU WebGL2 e sincronização de tempo.',
      'Novas ferramentas Z-Ripper (extração CD Áudio + DiscID e capas HD), Z-Tag (editor seguro de metadados em 8 formatos com Lofty 0.26.0) e Z-Splitter (divisão .cue sem perdas com HTOA).',
      'Novas ferramentas Mix & Workflow: Juntar ficheiros (Mix / .cue), Auto-Cue (deteção automática de silêncios), importar/exportar .cue, dividir por marcadores (.cue → WAV) e Processamento em lote (Batch).',
      'Boas-vindas internacionais com ZØNYX: seletor clicável em 10 idiomas com bandeiras SVG, tutorial expandido, tema Matrix e 8 Easter Eggs escondidos.',
    ],
    fixes: [
      'Desempenho de áudio e interface: latência eliminada nos efeitos AudioWorklet em tempo real e visualizadores suaves a 60+ FPS.',
      'Títulos de efeitos uniformizados, mistura Wet/Dry coerente no Z-Mastering, latência offline corrigida no Z-Clipper e paridade entre tempo real e exportação.',
      'Fiabilidade de metadados: atualização para Lofty 0.26.0 com preservação bit-exact do áudio em todos os formatos.',
      'Compilação portátil Windows compacta (~11,8 MB) com ícone nítido multirresolução e diálogos de confirmação unificados.',
    ],
  },
  nl: {
    additions: [
      'Nieuwe Z-Mastering-studio: 3-koloms masteringconsole (audiospoor met precisiefader, L/R-trim en Stereo/Mono M/S-breedte; drag-and-drop effectenrack; Master-bus met 0 dBFS veiligheidsbegrenzer, LED-meters met Peak Hold en LUFS / dBFS / RMS / LRA) plus native modules Z-Maximizer, Z-Bass Control en Z-Unlimiter.',
      '60 FPS Z-Mastering-visualizer: true-RMS 3D-spectrumanalyzer, realtime stereo-oscilloscoop en eigen transportbalk.',
      'Nieuwe processors Z-Multiband Monster & Z-VoX: 3/4/5-bands multiband-dynamiek met vrij vormbare curves, True Peak 4x en 45 presets, plus complete 4-koloms vocale keten (Dynamics, Tone met AIR+, Space met BPM-sync & Ping-Pong, 8 SFX-engines).',
      'Nieuwe modules Z-Compressor, Z-Limiter, Z-Clipper, Z-Pop/Clic, Z-Reviver, Z-Transient, Z-Deesser en Z-Stereo op basis van realtime AudioWorklet-verwerking.',
      'Verbeterde Z-Delay (Wow/Flutter, alternerend Ping-Pong), Z-Reverb (Spring & 8x8 Hadamard FDN) en vernieuwde Z-Chorus & Z-Flanger met LFO-oscilloscoop, WebGL2 GPU Bloom en tempo-sync.',
      'Nieuwe tools Z-Ripper (Audio-CD-ripper met DiscID & HD-hoezen), Z-Tag (veilige metadata-editor voor 8 formaten met Lofty 0.26.0) en Z-Splitter (verliesvrije .cue-splitsing met HTOA).',
      'Nieuwe Mix- & Workflow-tools: Bestanden samenvoegen (Mix / .cue), Auto-Cue (automatische stiltedetectie), .cue importeren/exporteren, splitsen op markeringen (.cue → WAV) en Batchverwerking.',
      'Internationaal welkom met ZØNYX: klikbare 10-talenselector met SVG-vlaggen, uitgebreide tutorial, Matrix-thema en 8 verborgen Easter Eggs.',
    ],
    fixes: [
      'Audio- en UI-prestaties: vertragingen in realtime AudioWorklet-effecten verholpen en vloeiende 60+ FPS weergave.',
      'Uniforme effecttitels, consistente Wet/Dry-slotmix in Z-Mastering, herstelde offline-latentie bij Z-Clipper en pariteit tussen realtime weergave en export.',
      'Betrouwbare metadata: bijgewerkt naar Lofty 0.26.0 met bit-exact behoud van audiodata op alle formaten.',
      'Compacte draagbare Windows-versie (~11,8 MB) met scherp multi-resolutie pictogram en uniforme bevestigingsvensters.',
    ],
  },
  ja: {
    additions: [
      '新 Z-Mastering スタジオ：3カラム構成のマスタリングコンソール（精密フェーダー・L/Rトリム・連続Stereo/Mono M/S幅、ドラッグ＆ドロップ対応エフェクトラック、0 dBFS セーフティリミッター、Peak Hold 付き LED メーター、LUFS / dBFS / RMS / LRA 表示）に加え、ネイティブモジュール Z-Maximizer・Z-Bass Control・Z-Unlimiter を統合。',
      '60 FPS Z-Mastering ビジュアライザー：True-RMS 3D スペクトラムアナライザー、リアルタイムステレオオシロスコープ、専用トランスポートバー。',
      '新プロセッサー Z-Multiband Monster & Z-VoX：3/4/5バンド・カスタムカーブ対応マルチバンドダイナミクス（実測 True Peak 4x・45種プリセット付き）および 4カラム総合ボーカルチェーン（Dynamics、AIR+ 付き Tone、BPM同期・Ping-Pong 対応 Space、8種 SFX エンジン）。',
      '専用モジュール Z-Compressor・Z-Limiter・Z-Clipper および Z-Pop/Clic・Z-Reviver・Z-Transient・Z-Deesser・Z-Stereo を超低レイテンシ AudioWorklet で実装。',
      'Z-Delay（Wow/Flutter・交互 Ping-Pong）、Z-Reverb（Spring・8x8 Hadamard FDN）強化、Z-Chorus & Z-Flanger 全面刷新（LFO スコープ・WebGL2 GPU Bloom・テンポ同期）。',
      '新ツール Z-Ripper（音楽CDリッピング・DiscID検索・HDジャケット）、Z-Tag（Lofty 0.26.0 採用、8形式対応の安全なメタデータ編集）、Z-Splitter（HTOA対応ロスレス .cue 分割）。',
      '新ミックス＆ワークフロー機能：ファイル結合（Mix / .cue 生成）、Auto-Cue（無音自動検出）、.cue 読込/書出、マーカー分割（.cue → WAV）、バッチ処理。',
      'ZØNYX 国際ウェルカム画面：10言語のクリック式カラーSVG国旗セレクター、拡張チュートリアル、Matrix テーマ、8つの隠しイースターエッグ。',
    ],
    fixes: [
      'オーディオ＆UI 性能改善：リアルタイム AudioWorklet エフェクトの遅延を解消し 60+ FPS 描画を実現。',
      'エフェクトタイトル統一、Z-Mastering の Wet/Dry スロットミックス整合性向上、Z-Clipper のオフライン遅延補正、リアルタイム処理と書き出しの一致を確保。',
      'メタデータ信頼性向上：Lofty 0.26.0 への移行と全フォーマットでのビット完全一致（bit-exact）音声保護を検証。',
      '軽量ポータブル Windows 実行ファイル（約 11.8 MB）、高精細マルチ解像度アイコン、統一された確認ダイアログ。',
    ],
  },
  zh: {
    additions: [
      '全新 Z-Mastering 母带工作室：三栏专业母带台（带高精度推子、L/R 微调和连续 Stereo/Mono M/S 宽度的音轨；可拖拽效果机架；带 0 dBFS 安全限制器、红色峰值保持 LED 表和 LUFS / dBFS / RMS / LRA 读数的 Master 总线），内置 Z-Maximizer、Z-Bass Control 与 Z-Unlimiter 原生模块。',
      '60 FPS Z-Mastering 可视化引擎：True-RMS 3D 频谱分析仪、实时立体声示波器和独立走带控制条。',
      '全新 Z-Multiband Monster 与 Z-VoX 处理器：支持 3/4/5 频段自定义动态曲线、实测 True Peak 4x 与 45 个预设，以及完整 4 栏人声处理链（Dynamics、带 AIR+ 的 Tone、支持 BPM 同步与 Ping-Pong 的 Space 及 8 种创意 SFX 引擎）。',
      '独立模块 Z-Compressor、Z-Limiter、Z-Clipper，以及 Z-Pop/Clic、Z-Reviver、Z-Transient、Z-Deesser 与 Z-Stereo，均基于超低延迟实时 AudioWorklet 引擎。',
      '升级 Z-Delay（Wow/Flutter、交替 Ping-Pong）、Z-Reverb（Spring 模式与 8x8 Hadamard FDN）以及全面重制的 Z-Chorus 与 Z-Flanger（LFO 示波器、WebGL2 GPU Bloom 辉光与节拍同步）。',
      '全新工具 Z-Ripper（音频 CD 抓轨、DiscID 识别与高清封面）、Z-Tag（基于 Lofty 0.26.0 的 8 格式安全元数据编辑）与 Z-Splitter（支持 HTOA 的无损 .cue 分轨）。',
      '全新混音与批处理工具：合并文件（Mix / 自动生成 .cue）、Auto-Cue（静音自动检测）、.cue 导入导出、按标记分轨（.cue → WAV）以及批处理（Batch）。',
      'ZØNYX 国际欢迎页：支持 10 种语言的可点击彩色 SVG 国旗选择器、扩展教程、Matrix 主题以及 8 个隐藏彩蛋。',
    ],
    fixes: [
      '音频与界面性能：消除实时 AudioWorklet 效果计算卡顿，实现 60+ FPS 流畅频谱与波形渲染。',
      '统一所有效果标题外观、完善 Z-Mastering 槽位 Wet/Dry 混合机制、修复 Z-Clipper 离线延迟对齐并保证实时试听与离线导出完全一致。',
      '元数据可靠性升级：迁移至 Lofty 0.26.0 并验证全部支持格式的音频数据逐比特无损保留。',
      '轻量化 Windows 便携版（约 11.8 MB），配备高清多尺寸图标与统一的关闭确认弹窗。',
    ],
  },
  ko: {
    additions: [
      '신규 Z-Mastering 스튜디오: 3컬럼 마스터링 콘솔(정밀 페이더·L/R 트림·연속 Stereo/Mono M/S 폭, 드래그 앤 드롭 이펙트 랙, 0 dBFS 안전 리미터, Peak Hold LED 미터 및 LUFS / dBFS / RMS / LRA 표시)과 내장 네이티브 모듈 Z-Maximizer, Z-Bass Control, Z-Unlimiter.',
      '60 FPS Z-Mastering 비주얼라이저: True-RMS 3D 스펙트럼 애널라이저, 실시간 스테레오 오실로스코프, 전용 트랜스포트 바.',
      '신규 Z-Multiband Monster & Z-VoX 프로세서: 3/4/5밴드 커스텀 커브 멀티밴드 다이내믹스(실측 True Peak 4x·45개 프리셋) 및 4컬럼 보컬 체인(Dynamics, AIR+ 포함 Tone, BPM 동기화·Ping-Pong Space, 8가지 SFX 엔진).',
      '전용 모듈 Z-Compressor, Z-Limiter, Z-Clipper 및 Z-Pop/Clic, Z-Reviver, Z-Transient, Z-Deesser, Z-Stereo 초저지연 AudioWorklet 실시간 엔진.',
      '업그레이드된 Z-Delay(Wow/Flutter, 교차 Ping-Pong), Z-Reverb(Spring 및 8x8 Hadamard FDN)와 전면 개편된 Z-Chorus & Z-Flanger(LFO 스코프, WebGL2 GPU Bloom, 템포 동기화).',
      '신규 도구 Z-Ripper(오디오 CD 추출·DiscID 조회·HD 커버), Z-Tag(Lofty 0.26.0 기반 8개 포맷 안전 메타데이터 편집), Z-Splitter(HTOA 지원 무손실 .cue 분할).',
      '신규 믹스 및 워크플로 도구: 파일 합치기(Mix / .cue 자동 생성), Auto-Cue(무음 자동 감지), .cue 가져오기/내보내기, 마커 기준 분할(.cue → WAV), 일괄 처리(Batch).',
      'ZØNYX 다국어 환영 화면: 클릭 가능한 10개 언어 컬러 SVG 국기 선택기, 확장된 튜토리얼, Matrix 테마 및 8개의 숨겨진 이스터 에그.',
    ],
    fixes: [
      '오디오 및 UI 성능 개선: 실시간 AudioWorklet 이펙트 지연 제거 및 60+ FPS 부드러운 렌더링 구현.',
      '이펙트 타이틀 통일, Z-Mastering 슬롯 Wet/Dry 믹스 일관성 확보, Z-Clipper 오프라인 지연 정렬 수정 및 실시간/내보내기 동등성 보장.',
      '메타데이터 안정성 강화: Lofty 0.26.0 업그레이드 및 모든 지원 포맷의 비트 단위 무손실 오디오 보존 검증.',
      '가벼운 Windows 포터블 빌드(약 11.8 MB), 선명한 다중 해상도 아이콘 및 통합 확인 대화상자.',
    ],
  },
};

export function getReleaseNotes(lang: Lang): { additions: string[]; fixes: string[] } {
  return RELEASE_NOTES_LOCALIZED[lang] ?? RELEASE_NOTES_LOCALIZED.en;
}
