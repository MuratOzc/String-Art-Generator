const en = {
  design: 'Design',
  build: 'Build',
  buildThis: 'Build this',
  backToDesign: 'Edit design',
  export: 'Export',
  language: 'Türkçe',
  themeDark: 'Dark theme',
  themeLight: 'Light theme',

  viewThread: 'Thread',
  viewPhoto: 'Photo',
  viewSplit: 'Split',
  view3d: '3D',

  image: 'Image',
  choosePhoto: 'Choose a photo',
  replacePhoto: 'Replace',
  cropAdjust: 'Crop & adjust',
  faceDetail: 'Face detail',
  faceDetailHint: 'Finds faces on this device and spends more thread on eyes, nose and mouth',
  facesFinding: 'Looking for faces…',
  facesNone: 'No face found',
  facesFound: '{n} face found',
  facesFoundMany: '{n} faces found',
  facesFailed: 'Face detection unavailable',
  dropHere: 'Drop a photo here',
  dropHint: 'or paste it, or',
  browse: 'browse',
  dropRelease: 'Release to use this photo',
  trySample: 'or try it with a sample',

  boardSection: 'Board',
  circle: 'Circle',
  square: 'Square',
  size: 'Size',
  nails: 'Nails',
  boardColour: 'Board',
  whiteBoard: 'White, dark thread',
  blackBoard: 'Black, light thread',

  threadSection: 'Thread',
  lines: 'Max. strings',
  thickness: 'Thickness',
  minSkip: 'Min. skip',
  minSkipHint: 'Nails to skip at least between two ends of a string',

  result: 'Result',
  stringsWord: 'strings',
  threadNeeded: 'Thread needed',
  nailsUsed: 'Nails used',
  busiestNail: 'Busiest nail',
  style: 'Style',
  tryVariations: 'Try variations',
  variationsTitle: 'Variations',
  variationsHint: 'The same photo and board, solved in different styles. Click one to use it, or “More like this” to explore around it.',
  variationsSolving: 'Solving…',
  styleCustom: 'Custom',
  style_balanced: 'Balanced',
  style_detailed: 'Detailed',
  style_contrast: 'High contrast',
  style_dense: 'Dense',
  style_light: 'Light',
  style_shadows: 'Deep shadows',
  style_edges: 'Strong edges',
  style_soft: 'Soft',
  style_denseContrast: 'Dense contrast',
  style_heavy: 'Heavy',
  style_fine: 'Fine shading',
  style_graphic: 'Graphic',
  style_airy: 'Airy',
  style_dramatic: 'Dramatic',
  style_portrait: 'Portrait',
  style_darkSoft: 'Dark & soft',
  moreLikeThis: 'More like this',
  solving: 'Solving…',
  solvedIn: 'Solved in {s}',
  stoppedEarly: 'Stopped at {n}: no remaining string brings the tones closer to the photo',

  nextNail: 'Next nail',
  fromNail: 'from {n}',
  step: 'Step',
  stepOf: '{a} of {b}',
  upNext: 'Then',
  speed: 'Auto-advance',
  perStep: '{s} s per string',
  voice: 'Read nails aloud',
  restart: 'Start over',
  finished: 'All strings done',
  goTo: 'Go to step',
  prev: 'Previous string',
  next: 'Next string',
  play: 'Play',
  pause: 'Pause',
  keysHint: 'Space plays/pauses · ← → step',

  cropTitle: 'Crop & adjust',
  cropHint: 'Drag to move · scroll or pinch to zoom',
  zoom: 'Zoom',
  brightness: 'Brightness',
  contrast: 'Contrast',
  reset: 'Reset',
  cancel: 'Cancel',
  apply: 'Apply',

  exportPdf: 'Instructions (PDF)',
  exportSvg: 'Nail template (SVG, true size)',
  exportPng: 'Picture (PNG)',
  saveProject: 'Save project file',
  openProject: 'Open project file…',
  copyLink: 'Copy share link',
  linkCopied: 'Link copied',
  linkTooLong: 'This project is too big for a link. Save a project file instead.',
  badFile: 'That file isn’t a Murtileyto’s Stringer project.',
  badImage: 'Couldn’t read that image.',
  nothingYet: 'Generate a design first.',

  confirmResetTitle: 'Start a new design?',
  confirmResetBody: 'You’re on string {n} of the build. Changing the design replaces the sequence and resets your progress.',
  confirmResetOk: 'Change design',

  pdfTitle: 'String art instructions',
  pdfSettings: 'Board',
  pdfShape: 'Shape',
  pdfNails: 'Nails',
  pdfSize: 'Size',
  pdfStrings: 'Strings',
  pdfThread: 'Thread',
  pdfThreadLen: 'Thread length',
  pdfHowTo: 'Number the nails clockwise starting at the top. Tie the thread to nail {first}, then take it to each nail in turn. Tick the boxes as you go.',
  pdfSequence: 'Sequence',
  pdfPage: 'Page {a} of {b}',
};

type Dict = typeof en;

const tr: Dict = {
  design: 'Tasarım',
  build: 'Yapım',
  buildThis: 'Yapmaya başla',
  backToDesign: 'Tasarımı düzenle',
  export: 'Dışa aktar',
  language: 'English',
  themeDark: 'Koyu tema',
  themeLight: 'Açık tema',

  viewThread: 'İp',
  viewPhoto: 'Fotoğraf',
  viewSplit: 'Karşılaştır',
  view3d: '3B',

  image: 'Görsel',
  choosePhoto: 'Fotoğraf seç',
  replacePhoto: 'Değiştir',
  cropAdjust: 'Kırp ve ayarla',
  faceDetail: 'Yüz detayı',
  faceDetailHint: 'Yüzleri bu cihazda bulur; gözlere, buruna ve ağza daha çok ip harcar',
  facesFinding: 'Yüzler aranıyor…',
  facesNone: 'Yüz bulunamadı',
  facesFound: '{n} yüz bulundu',
  facesFoundMany: '{n} yüz bulundu',
  facesFailed: 'Yüz algılama kullanılamıyor',
  dropHere: 'Fotoğrafı buraya bırakın',
  dropHint: 'ya da yapıştırın veya',
  browse: 'dosya seçin',
  dropRelease: 'Bu fotoğrafı kullanmak için bırakın',
  trySample: 'ya da örnek bir görselle deneyin',

  boardSection: 'Pano',
  circle: 'Daire',
  square: 'Kare',
  size: 'Boyut',
  nails: 'Çivi',
  boardColour: 'Pano',
  whiteBoard: 'Beyaz, koyu ip',
  blackBoard: 'Siyah, açık ip',

  threadSection: 'İp',
  lines: 'Maks. hat',
  thickness: 'Kalınlık',
  minSkip: 'Min. atlama',
  minSkipHint: 'Bir hattın iki ucu arasında atlanacak en az çivi',

  result: 'Sonuç',
  stringsWord: 'hat',
  threadNeeded: 'Gereken ip',
  nailsUsed: 'Kullanılan çivi',
  busiestNail: 'En yoğun çivi',
  style: 'Stil',
  tryVariations: 'Varyasyonları dene',
  variationsTitle: 'Varyasyonlar',
  variationsHint: 'Aynı fotoğraf ve pano, farklı stillerde. Kullanmak için birine, etrafında gezinmek için “Buna benzer”e tıklayın.',
  variationsSolving: 'Hesaplanıyor…',
  styleCustom: 'Özel',
  style_balanced: 'Dengeli',
  style_detailed: 'Detaylı',
  style_contrast: 'Yüksek kontrast',
  style_dense: 'Yoğun',
  style_light: 'Açık',
  style_shadows: 'Derin gölgeler',
  style_edges: 'Keskin hatlar',
  style_soft: 'Yumuşak',
  style_denseContrast: 'Yoğun kontrast',
  style_heavy: 'Ağır',
  style_fine: 'İnce gölgeleme',
  style_graphic: 'Grafik',
  style_airy: 'Ferah',
  style_dramatic: 'Dramatik',
  style_portrait: 'Portre',
  style_darkSoft: 'Koyu ve yumuşak',
  moreLikeThis: 'Buna benzer',
  solving: 'Hesaplanıyor…',
  solvedIn: '{s} içinde hesaplandı',
  stoppedEarly: '{n}. hatta durdu: kalan hiçbir hat tonları fotoğrafa yaklaştırmıyor',

  nextNail: 'Sıradaki çivi',
  fromNail: '{n} numaradan',
  step: 'Adım',
  stepOf: '{a} / {b}',
  upNext: 'Sonra',
  speed: 'Otomatik ilerleme',
  perStep: 'hat başına {s} sn',
  voice: 'Çivileri sesli oku',
  restart: 'Baştan başla',
  finished: 'Tüm hatlar bitti',
  goTo: 'Adıma git',
  prev: 'Önceki hat',
  next: 'Sonraki hat',
  play: 'Oynat',
  pause: 'Duraklat',
  keysHint: 'Boşluk oynat/duraklat · ← → adım',

  cropTitle: 'Kırp ve ayarla',
  cropHint: 'Taşımak için sürükleyin · yakınlaştırmak için kaydırın',
  zoom: 'Yakınlaştır',
  brightness: 'Parlaklık',
  contrast: 'Kontrast',
  reset: 'Sıfırla',
  cancel: 'Vazgeç',
  apply: 'Uygula',

  exportPdf: 'Talimatlar (PDF)',
  exportSvg: 'Çivi şablonu (SVG, gerçek boyut)',
  exportPng: 'Resim (PNG)',
  saveProject: 'Proje dosyasını kaydet',
  openProject: 'Proje dosyası aç…',
  copyLink: 'Paylaşım bağlantısını kopyala',
  linkCopied: 'Bağlantı kopyalandı',
  linkTooLong: 'Bu proje bağlantı için çok büyük. Bunun yerine proje dosyasını kaydedin.',
  badFile: 'Bu dosya bir Murtileyto’s Stringer projesi değil.',
  badImage: 'Bu görsel okunamadı.',
  nothingYet: 'Önce bir tasarım oluşturun.',

  confirmResetTitle: 'Yeni tasarım mı?',
  confirmResetBody: 'Yapımda {n}. hattasınız. Tasarımı değiştirmek sırayı yeniler ve ilerlemenizi sıfırlar.',
  confirmResetOk: 'Tasarımı değiştir',

  pdfTitle: 'İp sanatı talimatları',
  pdfSettings: 'Pano',
  pdfShape: 'Şekil',
  pdfNails: 'Çivi',
  pdfSize: 'Boyut',
  pdfStrings: 'Hat',
  pdfThread: 'İp',
  pdfThreadLen: 'İp uzunluğu',
  pdfHowTo: 'Çivileri en üstten başlayarak saat yönünde numaralayın. İpi {first} numaralı çiviye bağlayın, sonra sırayla her çiviye götürün. İlerledikçe kutuları işaretleyin.',
  pdfSequence: 'Sıra',
  pdfPage: 'Sayfa {a} / {b}',
};

export type Lang = 'en' | 'tr';
export type Key = keyof Dict;

const dicts: Record<Lang, Dict> = { en, tr };
let lang: Lang = 'en';

export function setLang(l: Lang) {
  lang = l;
  document.documentElement.lang = l;
}

export function getLang(): Lang {
  return lang;
}

export function detectLang(): Lang {
  return (navigator.language || 'en').toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

export function t(key: Key, vars?: Record<string, string | number>): string {
  let s = dicts[lang][key] ?? en[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

/** Locale-aware number formatting (1 400 / 1.400). */
export function num(n: number, digits = 0): string {
  return n.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Fill every [data-i18n] / [data-i18n-title] / [data-i18n-aria] in a subtree. */
export function translate(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n as Key)));
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => (el.title = t(el.dataset.i18nTitle as Key)));
  root.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria as Key)));
}
