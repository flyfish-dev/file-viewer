import createDOMPurify from 'dompurify';
import type { Config, DOMPurify, WindowLike } from 'dompurify';
import type { MsDocRenderOptions } from './types.js';

type ExternalLinkPolicy = NonNullable<MsDocRenderOptions['externalLinkPolicy']>;

const purifierByWindow = new WeakMap<Window, DOMPurify>();
const trustedTypesPolicyByWindow = new WeakMap<Window, unknown>();

const getDocumentPurifier = (targetWindow: Window) => {
  const cached = purifierByWindow.get(targetWindow);
  if (cached) return cached;
  const purifier = createDOMPurify(targetWindow as unknown as WindowLike);
  if (!purifier.isSupported) return null;
  purifierByWindow.set(targetWindow, purifier);
  return purifier;
};

const getDocumentTrustedTypesPolicy = (targetWindow: Window) => {
  const cached = trustedTypesPolicyByWindow.get(targetWindow);
  if (cached) return cached;
  const trustedTypes = (targetWindow as Window & {
    trustedTypes?: {
      createPolicy: (name: string, rules: {
        createHTML: (value: string) => string;
        createScriptURL: (value: string) => string;
      }) => unknown;
    };
  }).trustedTypes;
  if (!trustedTypes?.createPolicy) return null;
  try {
    const policy = trustedTypes.createPolicy('file-viewer-document-sanitizer', {
      createHTML: value => value,
      createScriptURL: value => value,
    });
    trustedTypesPolicyByWindow.set(targetWindow, policy);
    return policy;
  } catch {
    return null;
  }
};

/**
 * Shared DOC/RTF DOMPurify boundary. A per-window purifier and Trusted Types
 * policy avoid duplicate policy creation when several Word formats are opened
 * in the same host document.
 */
export function sanitizeFileViewerDocumentMarkup(
  html: string,
  targetWindow: Window,
  config: Config,
): unknown | null {
  const purifier = getDocumentPurifier(targetWindow);
  if (!purifier) return null;
  const policy = getDocumentTrustedTypesPolicy(targetWindow);
  try {
    return purifier.sanitize(html, {
      ...config,
      ...(policy ? { TRUSTED_TYPES_POLICY: policy as Config['TRUSTED_TYPES_POLICY'] } : {}),
    });
  } catch {
    // If a host CSP forbids this policy name, callers fall back to a text node
    // rather than mounting unsanitized markup or failing the whole preview.
    return null;
  }
}

/**
 * Normalizes a document-provided hyperlink before it reaches generated HTML.
 * Internal bookmarks always remain available. External navigation is opt-in
 * and is still restricted to browser-safe schemes and relative paths.
 */
export function sanitizeMsDocLinkHref(
  href: string | undefined | null,
  policy: ExternalLinkPolicy = 'block',
): string | null {
  const value = String(href ?? '')
    .replace(/[\u0000-\u0020\u007f-\u009f]/g, '')
    .trim();
  if (!value) return null;
  if (value.startsWith('#')) return value;
  if (policy !== 'allow') return null;
  if (/^(?:https?:|mailto:|tel:)/i.test(value)) return value;
  if (value.startsWith('//') || value.includes('\\')) return null;
  if (/^(?:\/|\.\/|\.\.\/)/.test(value) && !value.startsWith('//')) {
    return value;
  }
  if (!/^[a-z][a-z\d+.-]*:/i.test(value)) return value;
  return null;
}
