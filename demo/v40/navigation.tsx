import { useSyncExternalStore, useMemo, forwardRef, type ComponentProps } from 'react'
// Mirror Next's history subscription for filters and pagination that use the History API directly.
for (const key of ['pushState', 'replaceState'] as const) {
  const original = history[key].bind(history)
  history[key] = (...args: Parameters<History['pushState']>) => {
    original(...args)
    dispatchEvent(new Event('v40-url-change'))
  }
}
function move(url: string, replace = false) {
  const dest = new URL(url, location.href)
  if (dest.origin !== location.origin) return
  history[replace ? 'replaceState' : 'pushState']({}, '', dest)
  dispatchEvent(new PopStateEvent('popstate'))
  document.querySelector('#main')?.scrollTo(0, 0)
}
const router = {
  push: (path: string) => move(path),
  replace: (path: string) => move(path, true),
  back: () => history.back(),
  refresh: () => dispatchEvent(new PopStateEvent('popstate')),
  prefetch: () => {},
}
export const useRouter = () => router
const listen = (cb: () => void) => {
  addEventListener('popstate', cb)
  addEventListener('v40-url-change', cb)
  return () => {
    removeEventListener('popstate', cb)
    removeEventListener('v40-url-change', cb)
  }
}
export const usePathname = () => useSyncExternalStore(listen, () => location.pathname)
export function useSearchParams() {
  const search = useSyncExternalStore(listen, () => location.search)
  return useMemo(() => new URLSearchParams(search), [search])
}
export default forwardRef<
  HTMLAnchorElement,
  ComponentProps<'a'> & { prefetch?: boolean; scroll?: boolean; replace?: boolean }
>(function Link(source, ref) {
  const props = { ...source }
  delete props.prefetch
  delete props.scroll
  delete props.replace
  return <a {...props} ref={ref} />
})
document.addEventListener('click', (event) => {
  const link = event.target instanceof Element && event.target.closest('a')
  if (
    !link ||
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    event.button !== 0 ||
    link.target ||
    link.hasAttribute('download') ||
    link.origin !== location.origin
  )
    return
  event.preventDefault()
  move(link.href)
})
