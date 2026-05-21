import type { Page } from 'playwright';

export interface DomElementInfo {
  tag: string;
  className?: string;
  text?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  backgroundColor?: string;
  fontSize?: string;
  fontWeight?: string;
  lineHeight?: string;
  borderRadius?: string;
  boxShadow?: string;
  src?: string;
  backgroundImage?: string;
  maskImage?: string;
  ariaLabel?: string;
  role?: string;
  title?: string;
  viewBox?: string;
  svgOuterHtml?: string;
}

export interface DomInfo {
  url: string;
  title: string;
  viewport: {
    width: number;
    height: number;
  };
  document: {
    width: number;
    height: number;
    backgroundColor?: string;
  };
  elements: DomElementInfo[];
}

export interface ExtractDomInfoOptions {
  maxElements?: number;
}

export async function extractDomInfo(page: Page, options: ExtractDomInfoOptions = {}): Promise<DomInfo> {
  const maxElements = options.maxElements ?? 1000;

  return page.evaluate((limit) => {
    const toNumber = (value: string): number | undefined => {
      const numeric = Number.parseFloat(value);
      return Number.isFinite(numeric) ? numeric : undefined;
    };

    const normalizeText = (value: string | null | undefined): string | undefined => {
      const normalized = (value ?? '').replace(/\s+/g, ' ').trim();
      return normalized ? normalized.slice(0, 100) : undefined;
    };

    const isVisible = (element: Element, rect: DOMRect, style: CSSStyleDeclaration): boolean => {
      if (rect.width <= 0 || rect.height <= 0) {
        return false;
      }

      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        return false;
      }

      const htmlElement = element as HTMLElement;
      if (htmlElement.hidden || htmlElement.getAttribute('aria-hidden') === 'true') {
        return false;
      }

      return true;
    };

    const bodyStyle = window.getComputedStyle(document.body);
    const bodyBackground = bodyStyle.backgroundColor && bodyStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
      ? bodyStyle.backgroundColor
      : window.getComputedStyle(document.documentElement).backgroundColor;

    const elements = Array.from(document.querySelectorAll('body *'));
    const visibleElements = [];

    for (const element of elements) {
      if (visibleElements.length >= limit) {
        break;
      }

      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);

      if (!isVisible(element, rect, style)) {
        continue;
      }

      const htmlElement = element as HTMLElement;
      const imageElement = element as HTMLImageElement;
      const borderRadius = toNumber(style.borderRadius);
      const info = {
        tag: element.tagName.toLowerCase(),
        className: htmlElement.className && typeof htmlElement.className === 'string'
          ? htmlElement.className.slice(0, 200)
          : undefined,
        text: normalizeText(htmlElement.innerText || htmlElement.textContent),
        x: rect.left + window.scrollX,
        y: rect.top + window.scrollY,
        width: rect.width,
        height: rect.height,
        color: style.color,
        backgroundColor: style.backgroundColor,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        borderRadius: Number.isFinite(borderRadius) ? style.borderRadius : undefined,
        boxShadow: style.boxShadow !== 'none' ? style.boxShadow : undefined,
        src: imageElement.currentSrc || imageElement.src || undefined,
        backgroundImage: style.backgroundImage !== 'none' ? style.backgroundImage : undefined,
        maskImage: (style.maskImage && style.maskImage !== 'none' ? style.maskImage : undefined)
          || (style.webkitMaskImage && style.webkitMaskImage !== 'none' ? style.webkitMaskImage : undefined),
        ariaLabel: htmlElement.getAttribute('aria-label') ?? undefined,
        role: htmlElement.getAttribute('role') ?? undefined,
        title: htmlElement.getAttribute('title') ?? undefined,
        viewBox: element.tagName.toLowerCase() === 'svg' ? element.getAttribute('viewBox') ?? undefined : undefined,
        svgOuterHtml: element.tagName.toLowerCase() === 'svg'
          ? htmlElement.outerHTML.slice(0, 5000)
          : undefined,
      };

      visibleElements.push(info);
    }

    return {
      url: window.location.href,
      title: document.title,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      document: {
        width: Math.max(
          document.documentElement.scrollWidth,
          document.body.scrollWidth,
          window.innerWidth,
        ),
        height: Math.max(
          document.documentElement.scrollHeight,
          document.body.scrollHeight,
          window.innerHeight,
        ),
        backgroundColor: bodyBackground,
      },
      elements: visibleElements,
    };
  }, maxElements);
}
