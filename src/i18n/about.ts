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
    since: 'Nouveautés de la version 2.1',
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
    since: 'What’s new in version 2.1',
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
    since: 'Novedades de la versión 2.1',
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
    since: 'Neuheiten in Version 2.1',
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
    since: 'Novità della versione 2.1',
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
    since: 'Novidades da versão 2.1',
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
    since: 'Nieuw in versie 2.1',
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
    since: 'バージョン 2.1 の新機能',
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
    since: '2.1 版本新特性',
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
    since: '버전 2.1의 새로운 기능',
    additions: '새로운 기능 및 개선 사항',
    fixes: '수정 사항 및 편의성',
    resizeAria: '정보 창 크기 조절',
    resizeTitle: '드래그하여 크기 조절',
  },
};

export const RELEASE_ADDITIONS_EN = [
  'New Foundry theme: full industrial cast-iron and darkened steel design with rounded bolted plates, V2 screws, cracked plexiglass overlays, forged B5/B6/C3 metal buttons, knurled P5 knobs with glowing orange ticks, machined faders, orange digital readouts, 3 welded monoblocks, and matching ZØNYX artwork.',
  'Deep executable size optimization: deduplicated MP3/OGG WASM encoders, lossless WebP Foundry textures, stripped unused PNG cover from the tutorial audio, removed unused assets, and switched Rust release profile to opt-level = "z" + fat LTO.',
  'Streamlined theme selector: keeps the 3 finalized themes (Studio Dark by default, Foundry, and Matrix) in Settings.',
];

export const RELEASE_FIXES_EN = [
  'Z-Mastering dialogs (Foundry): close confirmation, Preferences, and Export dialogs now use cast-iron/steel framing and forged B5/B6 metal buttons without orange outlines.',
  'Embedded Z-Mastering module knobs: removed stray square button frames around knobs across all added modules (Z-Chorus, Z-Clipper, Z-Compressor, Z-Deesser, Z-Equalizer, Z-Flanger, Z-Limiter, Z-Reverb, Z-Reviver, Z-Transient).',
  'Z-Multiband Monster: added full Foundry forged metal buttons (B5/B6/C3) in both standalone and embedded Z-Mastering views.',
  'Foundry visual polish: centered digital displays, unified orange readout color in Control, uniform machined faders across effects, and cracked waveform glass aligned to the wave start.',
];

const RELEASE_NOTES_LOCALIZED: Record<Lang, { additions: string[]; fixes: string[] }> = {
  fr: { additions: RELEASE_ADDITIONS, fixes: RELEASE_FIXES },
  en: { additions: RELEASE_ADDITIONS_EN, fixes: RELEASE_FIXES_EN },
  es: {
    additions: [
      'Nuevo tema Foundry: diseño industrial en hierro fundido y acero oscuro con placas redondeadas, tornillos V2, plexiglás agrietado, botones metálicos forjados (B5/B6/C3), perillas P5 con muescas naranjas luminosas, faders mecanizados, pantallas digitales naranjas y 3 monobloques soldados.',
      'Optimización del ejecutable portátil: deduplicación de codificadores WASM (MP3/OGG), texturas WebP sin pérdida, limpieza de recursos y compilación Rust opt-level = "z" + LTO fat.',
      'Selector de temas depurado: 3 temas finalizados en Ajustes (Studio Dark por defecto, Foundry y Matrix).',
    ],
    fixes: [
      'Diálogos de Z-Mastering (Foundry): confirmación de cierre, Preferencias y Exportación con chasis metálico y botones forjados B5/B6.',
      'Perillas en módulos de Z-Mastering: eliminados los marcos cuadrados alrededor de los controles rotativos en todos los módulos añadidos.',
      'Z-Multiband Monster: botones metálicos Foundry completos (B5/B6/C3) en modo independiente e integrado.',
      'Pulido visual Foundry: centrado óptico de pantallas digitales, color naranja unificado en Control y faders mecanizados uniformes.',
    ],
  },
  de: {
    additions: [
      'Neues Foundry-Design: vollständiger Industrielook aus Gusseisen und dunklem Stahl mit abgerundeten Platten, V2-Schrauben, rissigem Plexiglas, geschmiedeten Metalltasten (B5/B6/C3), gerändelten P5-Reglern mit glühenden orangefarbenen Skalen, gefrästen Fadern, orangefarbenen Digitalanzeigen und 3 verschweißten Monoblöcken.',
      'Größenoptimierung der portablen EXE: deduplizierte WASM-Encoder (MP3/OGG), verlustfreies WebP für alle Foundry-Texturen, Entfernung ungenutzter Dateien und Rust opt-level = "z" + fat LTO.',
      'Aufgeräumte Themenauswahl: 3 finale Designs in den Einstellungen (Studio Dark Standard, Foundry und Matrix).',
    ],
    fixes: [
      'Z-Mastering-Dialoge (Foundry): Beenden-Bestätigung, Einstellungen und Export im Metallgehäuse mit echten B5/B6-Tasten.',
      'Regler in Z-Mastering-Modulen: störende quadratische Rahmen um alle Drehregler in allen hinzugefügten Modulen entfernt.',
      'Z-Multiband Monster: vollständige geschmiedete Foundry-Metalltasten (B5/B6/C3) im Einzel- und Rack-Modus.',
      'Foundry-Feinschliff: optisch zentrierte Digitalanzeigen, einheitliches Orange in Steuerung und einheitliche gefräste Fader.',
    ],
  },
  it: {
    additions: [
      'Nuovo tema Foundry: estetica industriale completa in ghisa e acciaio brunito con piastre arrotondate, viti V2, plexiglass incrinato, pulsanti metallici forgiati (B5/B6/C3), manopole P5 con tacche arancioni incandescenti, fader lavorati, display digitali arancioni e 3 monoblocchi saldati.',
      'Ottimizzazione dell’eseguibile portatile: deduplicazione encoder WASM (MP3/OGG), WebP lossless per tutte le texture Foundry, pulizia asset e Rust opt-level = "z" + fat LTO.',
      'Selettore temi ripulito: 3 temi definitivi nelle Impostazioni (Studio Dark predefinito, Foundry e Matrix).',
    ],
    fixes: [
      'Dialoghi Z-Mastering (Foundry): conferma di chiusura, Preferenze ed Esportazione in metallo con pulsanti forgiati B5/B6.',
      'Manopole nei moduli di Z-Mastering: rimossi i riquadri quadrati attorno ai potenziometri in tutti i moduli aggiunti.',
      'Z-Multiband Monster: pulsanti metallici Foundry completi (B5/B6/C3) in modalità autonoma e integrata.',
      'Rifiniture Foundry: centraggio ottico dei display digitali, arancione uniforme in Controllo e fader lavorati coerenti.',
    ],
  },
  pt: {
    additions: [
      'Novo tema Foundry: design industrial completo em ferro fundido e aço escuro com placas arredondadas, parafusos V2, acrílico rachado, botões metálicos forjados (B5/B6/C3), botões rotativos P5 com marcações laranja incandescentes, faders maquinados, ecrãs digitais laranja e 3 monoblocos soldados.',
      'Otimização do executável portátil: deduplicação de codificadores WASM (MP3/OGG), WebP sem perdas nas texturas Foundry, remoção de ficheiros não usados e Rust opt-level = "z" + fat LTO.',
      'Seleção de temas simplificada: 3 temas finalizados nas Definições (Studio Dark por defeito, Foundry e Matrix).',
    ],
    fixes: [
      'Diálogos do Z-Mastering (Foundry): confirmação de saída, Preferências e Exportação com chassi metálico e botões forjados B5/B6.',
      'Botões rotativos nos módulos Z-Mastering: removidas as molduras quadradas à volta dos botões em todos os módulos adicionados.',
      'Z-Multiband Monster: botões metálicos Foundry completos (B5/B6/C3) em modo autónomo e integrado.',
      'Polimento Foundry: centragem ótica dos ecrãs digitais, laranja unificado em Controlo e faders maquinados uniformes.',
    ],
  },
  nl: {
    additions: [
      'Nieuw Foundry-thema: volledig industrieel gietijzer- en donkerstaalontwerp met afgeronde platen, V2-schroeven, gebarsten plexiglas, gesmede metalen knoppen (B5/B6/C3), gekartelde P5-draaiknoppen met gloeiende oranje markeringen, gefreesde faders, oranje digitale displays en 3 gelaste monoblokken.',
      'Optimalisatie van het draagbare uitvoerbare bestand: gedupliceerde WASM-encoders (MP3/OGG) verwijderd, lossless WebP voor Foundry-texturen, overbodige bestanden gewist en Rust opt-level = "z" + fat LTO.',
      'Opgeruimde themakeuze: 3 voltooide thema’s in Instellingen (Studio Dark standaard, Foundry en Matrix).',
    ],
    fixes: [
      'Z-Mastering-vensters (Foundry): sluitbevestiging, Voorkeuren en Export in metalen behuizing met echte B5/B6-knoppen.',
      'Draaiknoppen in Z-Mastering-modules: ongewenste vierkante kaders rond draaiknoppen verwijderd in alle toegevoegde modules.',
      'Z-Multiband Monster: volledige metalen Foundry-knoppen (B5/B6/C3) in losse en ingebedde weergave.',
      'Foundry-afwerking: optisch gecentreerde displays, uniform oranje in Bediening en gelijke gefreesde faders.',
    ],
  },
  ja: {
    additions: [
      '新テーマ Foundry：鋳鉄と黒化鋼の重厚な工業デザイン、角丸プレート、V2ネジ、ひび割れアクリルガラス、鍛造金属ボタン (B5/B6/C3)、オレンジ発光目盛り付き P5 ノブ、切削フェーダー、オレンジデジタル表示、3つの溶接モノブロックと専用 ZØNYX イラスト。',
      'ポータブル実行ファイルの最適化：WASM エンコーダー (MP3/OGG) の重複排除、Foundry テクスチャのロスレス WebP 化、不要ファイル削除、Rust opt-level = "z" + fat LTO。',
      'テーマ選択の整理：設定には完成済みの3テーマ（デフォルトの Studio Dark、Foundry、Matrix）を収録。',
    ],
    fixes: [
      'Z-Mastering ダイアログ（Foundry）：終了確認・設定・書き出し画面を金属フレームと鍛造 B5/B6 ボタンに統一。',
      'Z-Mastering 内モジュールのノブ：追加された全モジュールでノブ周囲の四角い枠を解消。',
      'Z-Multiband Monster：単体表示・Z-Mastering 埋め込み表示の両方で金属ボタン (B5/B6/C3) を適用。',
      'Foundry の仕上げ調整：デジタル表示の中央揃え、コントロール欄のオレンジ色統一、切削フェーダーの統一。',
    ],
  },
  zh: {
    additions: [
      '全新 Foundry 主题：铸铁与发黑钢材工业风格，圆角金属板、V2 螺丝、裂纹亚克力玻璃、锻造金属按钮 (B5/B6/C3)、带橙色发光刻度的 P5 旋钮、机加工推子、橙色数字显示、三段焊接一体机身及配套 ZØNYX 插画。',
      '便携版体积深度优化：去重 MP3/OGG WASM 编码器、Foundry 纹理无损 WebP 化、清理冗余资源并启用 Rust opt-level = "z" + fat LTO。',
      '精简主题选择：设置中保留 3 个已完成主题（默认 Studio Dark、Foundry、Matrix）。',
    ],
    fixes: [
      'Z-Mastering 弹窗（Foundry）：退出确认、偏好设置和导出弹窗现采用金属机身与锻造 B5/B6 按钮。',
      'Z-Mastering 内嵌模块旋钮：移除所有已添加模块旋钮周围多余的方形边框。',
      'Z-Multiband Monster：独立与内嵌模式均已配备完整 Foundry 金属按钮 (B5/B6/C3)。',
      'Foundry 细节打磨：数字显示光学居中、控制栏橙色统一及机加工推子样式统一。',
    ],
  },
  ko: {
    additions: [
      '신규 Foundry 테마: 주철과 흑색 강철 기반의 인더스트리얼 디자인, 둥근 금속 플레이트, V2 나사, 금이 간 아크릴 유리, 단조 금속 버튼(B5/B6/C3), 주황빛 발광 눈금이 있는 P5 노브, 가공 페이더, 주황색 디지털 표시, 3단 용접 모노블록 및 전용 ZØNYX 아트워크.',
      '포터블 실행 파일 최적화: MP3/OGG WASM 인코더 중복 제거, Foundry 텍스처 무손실 WebP 변환, 불필요 파일 정리 및 Rust opt-level = "z" + fat LTO.',
      '테마 선택 정리: 설정에 완성된 3가지 테마(기본 Studio Dark, Foundry, Matrix)만 유지.',
    ],
    fixes: [
      'Z-Mastering 대화상자(Foundry): 종료 확인, 환경설정 및 내보내기 창에 금속 프레임과 B5/B6 단조 버튼 적용.',
      'Z-Mastering 내장 모듈 노브: 추가된 모든 모듈에서 노브를 둘러싸던 사각형 테두리 제거.',
      'Z-Multiband Monster: 독립 창과 Z-Mastering 내장 모드 모두에 Foundry 금속 버튼(B5/B6/C3) 적용.',
      'Foundry 마감 개선: 디지털 표시 광학 중앙 정렬, 컨트롤 영역 주황색 통일 및 가공 페이더 통일.',
    ],
  },
};

export function getReleaseNotes(lang: Lang): { additions: string[]; fixes: string[] } {
  return RELEASE_NOTES_LOCALIZED[lang] ?? RELEASE_NOTES_LOCALIZED.en;
}
