export type SiteVariant = 'desktop' | 'mobile';

const VIEW_COOKIE_NAME = 'dkz_view';
const VIEW_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

/**
 * Set explicit desktop/mobile preference cookie and reload the current route
 * so Nginx / dev server serves the requested variant.
 */
export function switchSiteVariant(target: SiteVariant): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${VIEW_COOKIE_NAME}=${target}; Path=/; Max-Age=${VIEW_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;

  const url = new URL(window.location.href);
  url.searchParams.delete('view');
  window.location.replace(url.toString());
}

/**
 * Clear any manual override cookie and return to automatic UA detection.
 */
export function resetSiteVariantAuto(): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${VIEW_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;

  const url = new URL(window.location.href);
  url.searchParams.delete('view');
  window.location.replace(url.toString());
}
