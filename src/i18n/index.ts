import { en } from './en';
import { zhCN } from './zhCN';
import type { Locale, MessageKey } from './types';
import { articleContent } from './article';
import { zhCNArticleContent } from './article.zhCN';
import { enToolPages } from './toolPages';
import { svgToJpgArticle } from './svgToJpgArticle';
import { svgToPngArticle } from './svgToPngArticle';
import { legalPages } from './legal';
import type { LegalPageId } from './legal';

export type { Locale, MessageKey, Messages } from './types';
export { en } from './en';
export { zhCN } from './zhCN';
export { articleContent } from './article';
export { zhCNArticleContent } from './article.zhCN';
export { legalPages, SUPPORT_EMAIL, REPO_URL, LEGAL_PAGE_IDS, legalPageFromPath } from './legal';
export type { LegalPageId, LegalPageCopy, LegalSection, LegalBlock } from './legal';

const ZH_CN_HOME_PATH = '/zh-cn/';

/** Only the Chinese landing page is localized; all other routes are English. */
export function localeFromPath(pathname: string): Locale {
  return pathname === '/zh-cn' || pathname === ZH_CN_HOME_PATH || pathname === '/zh-cn/index.html'
    ? 'zh-CN'
    : 'en';
}

export const locale: Locale =
  typeof window === 'undefined' ? 'en' : localeFromPath(window.location.pathname);

const messages = locale === 'zh-CN' ? zhCN : en;

/** Typed nested lookup for the active copy catalog. */
export function t(key: MessageKey): string {
  const parts = key.split('.');
  let cur: unknown = messages;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return key;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'string' ? cur : key;
}

export function activeArticleContent() {
  return locale === 'zh-CN' ? zhCNArticleContent : articleContent;
}

export function homePath(): string {
  return locale === 'zh-CN' ? ZH_CN_HOME_PATH : '/';
}

export type LegalPath = `/${LegalPageId}/`;

export function localizedPath(
  path: '/' | '/svg-to-jpg/' | '/svg-to-png/' | LegalPath,
  targetLocale = locale,
): string {
  if (targetLocale === 'zh-CN' && path === '/') return ZH_CN_HOME_PATH;
  return path;
}

export function activeToolPageCopy() {
  return enToolPages;
}

export function activeSvgToJpgArticle() {
  return svgToJpgArticle;
}

export function activeSvgToPngArticle() {
  return svgToPngArticle;
}
