/** Local, on-demand geometry only: never includes track details or sends telemetry. */
export function layoutDiagnostics(): string {
  const main = document.querySelector<HTMLElement>('app-player main');
  const section = main?.querySelector('section');
  const controls = main?.querySelector('[data-transport-controls]');
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;height:100lvh;width:1px;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);box-sizing:border-box';
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const safeTop = style.paddingTop;
  const safeBottom = style.paddingBottom;
  const largeViewport = probe.getBoundingClientRect().height;
  probe.remove();
  const rect = (element: Element | null | undefined) => {
    const r = element?.getBoundingClientRect();
    return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) } : null;
  };
  return JSON.stringify({
    standalone: matchMedia('(display-mode: standalone)').matches || !!(navigator as Navigator & { standalone?: boolean }).standalone,
    screen: { width: screen.width, height: screen.height },
    inner: { width: innerWidth, height: innerHeight },
    visual: window.visualViewport ? { height: window.visualViewport.height, offsetTop: window.visualViewport.offsetTop, scale: window.visualViewport.scale } : null,
    largeViewport, safeTop, safeBottom,
    heightLimit: main ? getComputedStyle(main).maxHeight : null,
    position: main ? getComputedStyle(main).position : null,
    document: { clientHeight: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight, scrollY: window.scrollY },
    main: rect(main), section: rect(section), controls: rect(controls),
  }, null, 2);
}
