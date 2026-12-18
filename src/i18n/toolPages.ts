export interface ToolStep {
  title: string;
  body: string;
}

export interface CommonToolCopy {
  metaTitle: string;
  metaDescription: string;
  heading: string;
  headingAccent: string;
  lead: string;
  openError: string;
  canvasError: string;
  renderError: string;
  createError: string;
  dropTitle: string;
  dropHint: string;
  sample: string;
  replace: string;
  outputSize: string;
  aspectLocked: string;
  outputHeight: string;
  sizeHint: (maximum: number) => string;
  invalidSize: (maximum: number) => string;
  renderingPreview: string;
  rendering: string;
  exporting: string;
  preview: string;
  renderedPreview: string;
  calculating: string;
  steps: ToolStep[];
  faqTitle: string;
}

export interface JpgToolCopy extends CommonToolCopy {
  quality: {
    compact: string;
    balanced: string;
    best: string;
  };
  imageQuality: string;
  backgroundColor: string;
  backgroundHex: string;
  useBackground: (color: string) => string;
  download: string;
  transparentAreas: string;
}

export interface PngToolCopy extends CommonToolCopy {
  background: string;
  backgrounds: {
    transparent: string;
    white: string;
    dark: string;
    custom: string;
  };
  customBackground: string;
  losslessPng: string;
  noQualitySetting: string;
  download: string;
  backgroundCaption: string;
  transparencyPreserved: string;
  lossless: string;
}

export interface ToolPageCopy {
  jpg: JpgToolCopy;
  png: PngToolCopy;
}

const englishCommon = {
  openError: 'This SVG could not be opened.',
  canvasError: 'Canvas is unavailable in this browser.',
  renderError: 'This SVG uses features the browser cannot render. Try simplifying the file.',
  dropTitle: 'Drop your SVG here',
  dropHint: 'or click to choose a file · up to 10 MB',
  replace: 'Replace',
  outputSize: 'Output size',
  aspectLocked: 'Aspect ratio locked',
  outputHeight: 'Output height',
  sizeHint: (maximum: number) => `Aspect ratio locked · maximum ${maximum}px per side`,
  invalidSize: (maximum: number) => `Keep both dimensions between 1 and ${maximum}px.`,
  renderingPreview: 'Rendering preview…',
  rendering: 'Rendering…',
  exporting: 'Exporting…',
  calculating: 'Calculating…',
  steps: [
    { title: 'Choose an SVG', body: 'Drop in a logo, icon, illustration, or exported vector file.' },
  ],
};

export const enToolPages: ToolPageCopy = {
  jpg: {
    ...englishCommon,
    metaTitle: 'SVG to JPG Converter – Convert SVG to JPEG | SVGlo',
    metaDescription:
      "Use SVGlo's free SVG to JPG converter to set image size, quality, and background color. Convert SVG to JPEG without uploading the source file.",
    heading: 'SVG to JPG Converter',
    headingAccent: 'for clear, ready-to-share images.',
    lead: 'Convert SVG to JPG or JPEG online. Set the exact size, background, and compression.',
    createError: 'The JPG could not be created. Try a smaller output size.',
    sample: 'Try the sample artwork',
    quality: {
      compact: 'Small file',
      balanced: 'Balanced',
      best: 'Best quality',
    },
    imageQuality: 'Image quality',
    backgroundColor: 'Background color',
    backgroundHex: 'Background hex color',
    useBackground: (color: string) => `Use ${color} background`,
    download: 'Download JPG',
    preview: 'JPG preview',
    renderedPreview: 'Rendered JPG preview',
    transparentAreas: 'Transparent areas become',
    steps: [
      ...englishCommon.steps,
      { title: 'Convert SVG to JPG', body: 'Pick a pixel size, quality level, and solid background for transparent areas.' },
      { title: 'Download the JPG', body: 'Save a JPEG ready for slides, stores, and social posts.' },
    ],
    faqTitle: 'SVG to JPG converter FAQ',
  },
  png: {
    ...englishCommon,
    metaTitle: 'SVG to PNG Converter – Convert SVG to PNG Online | SVGlo',
    metaDescription:
      'Convert SVG to PNG online for free with SVGlo. Preserve transparency, set exact dimensions, preview the result, and download a lossless PNG.',
    heading: 'SVG to PNG Converter',
    headingAccent: 'with transparency kept intact.',
    lead: 'Convert SVG to PNG online at the exact size you need. Export clean, lossless pixels.',
    createError: 'The PNG could not be created. Try a smaller output size.',
    sample: 'Try the transparent sample',
    background: 'Background',
    backgrounds: {
      transparent: 'Transparent',
      white: 'White',
      dark: 'Dark',
      custom: 'Custom',
    },
    customBackground: 'Custom PNG background',
    losslessPng: 'Lossless PNG',
    noQualitySetting: 'No quality setting needed',
    download: 'Download PNG',
    preview: 'PNG preview',
    renderedPreview: 'Rendered PNG preview',
    backgroundCaption: 'Background',
    transparencyPreserved: 'Transparency preserved',
    lossless: 'Lossless',
    steps: [
      ...englishCommon.steps,
      { title: 'Convert SVG to PNG', body: 'Choose exact dimensions and keep transparency or add a background.' },
      { title: 'Download the PNG', body: 'Save a lossless pixel image ready for websites, apps, and documents.' },
    ],
    faqTitle: 'SVG to PNG converter FAQ',
  },
};
