export interface PresetMessages {
  name: string;
  description: string;
}

export type Locale = 'en' | 'zh-CN';

export interface Messages {
  meta: {
    title: string;
    description: string;
  };
  header: {
    tagline: string;
    newImage: string;
    newSvg: string;
    imageToSvg: string;
    svgToJpg: string;
    svgToPng: string;
    language: string;
    languageMenu: string;
    menu: string;
    siteNav: string;
  };
  hero: {
    titleBefore: string;
    titleAccent: string;
    lead: string;
    featLocal: string;
    featModes: string;
    featParams: string;
    featExport: string;
  };
  dropzone: {
    title: string;
    formats: string;
    hint: string;
    aria: string;
    unsupported: string;
    tooLarge: string;
    tooManyPixels: string;
    unreadable: string;
    tryExample: string;
    exampleName: string;
  };
  presets: {
    default: PresetMessages;
    bw: PresetMessages;
    poster: PresetMessages;
    photo: PresetMessages;
    pixel: PresetMessages;
  };
  smart: {
    badge: string;
    apply: string;
    dismiss: string;
    reasonBw: string;
    reasonBwShadow: string;
    reasonPhoto: string;
    reasonPoster: string;
    reasonPixel: string;
  };
  controls: {
    presets: string;
    presetGuide: string;
    adjusted: string;
    resetPreset: string;
    quickTune: string;
    quickTuneHint: string;
    quickColors: string;
    quickColorsAuto: string;
    quickColorsHint: string;
    quickCleanup: string;
    quickCleanupHint: string;
    quickCleanupOff: string;
    quickEdgeStyle: string;
    edgeSharp: string;
    edgeBalanced: string;
    edgeSmooth: string;
    edgeSoft: string;
    quickEdgeHint: string;
    quickEdgeCustom: string;
    quickLayers: string;
    hierarchyStacked: string;
    hierarchyCutout: string;
    stackedHint: string;
    cutoutHint: string;
    quickBinarize: string;
    thresholdFixed: string;
    thresholdAdaptive: string;
    thresholdFixedHint: string;
    thresholdAdaptiveHint: string;
    quickBlackLevel: string;
    quickBlackLevelHint: string;
    quickLineSensitivity: string;
    quickLineSensitivityHint: string;
    advancedSettings: string;
    optional: string;
    clustering: string;
    colorMode: string;
    colorModeColor: string;
    colorModeWatershed: string;
    colorModeBinary: string;
    colorHint: string;
    watershedHint: string;
    binaryHint: string;
    colorPrecision: string;
    colorPrecisionHint: string;
    gradientStep: string;
    gradientStepHint: string;
    watershedDetail: string;
    watershedDetailHint: string;
    maxColors: string;
    maxColorsHint: string;
    adaptiveWindow: string;
    adaptiveWindowHint: string;
    curveFitting: string;
    mode: string;
    modeSpline: string;
    modePolygon: string;
    modePixel: string;
    curveSimplify: string;
    curveSimplifyHint: string;
    cornerThreshold: string;
    cornerThresholdHint: string;
    segmentLength: string;
    segmentLengthHint: string;
    spliceThreshold: string;
    spliceThresholdHint: string;
    output: string;
    svgOptimize: string;
    optimizeOff: string;
    optimizeStandard: string;
    optimizeCompact: string;
    svgOptimizeHint: string;
    pathPrecision: string;
    pathPrecisionHint: string;
  };
  preview: {
    original: string;
    vector: string;
    compare: string;
    copy: string;
    copied: string;
    copyTitle: string;
    download: string;
    loadingEngine: string;
    vectorizing: string;
    cancel: string;
    replace: string;
    replaceTitle: string;
    dropToReplace: string;
    failed: string;
    failedHint: string;
    retry: string;
    chooseAnother: string;
    empty: string;
    size: string;
    tracedAt: string;
    paths: string;
    heavyTitle: string;
    heavyBody: string;
    largeResult: string;
    manyPaths: string;
    shrink: string;
    shrinkMore: string;
    shrinkTitle: string;
    shrinkUndo: string;
    shrinkSaved: string;
    originalAlt: string;
    vectorAlt: string;
    zoom: string;
    zoomIn: string;
    zoomOut: string;
    zoomReset: string;
    compareAria: string;
  };
  footer: {
    privacyTitle: string;
    privacySummary: string;
    privacy: string;
    about: string;
    contact: string;
    terms: string;
    cookieSettings: string;
    copyright: string;
    imageToSvg: string;
    svgToJpg: string;
    svgToPng: string;
  };
  consent: {
    title: string;
    body: string;
    accept: string;
    reject: string;
    privacyLink: string;
  };
  notFound: {
    metaTitle: string;
    metaDescription: string;
    code: string;
    title: string;
    lead: string;
    home: string;
  };
}

/** Dot-path keys into Messages, e.g. "header.tagline" */
export type MessageKey = JoinKeys<Messages>;

type JoinKeys<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? Prefix extends ''
      ? K
      : `${Prefix}.${K}`
    : T[K] extends object
      ? JoinKeys<T[K], Prefix extends '' ? K : `${Prefix}.${K}`>
      : never;
}[keyof T & string];
