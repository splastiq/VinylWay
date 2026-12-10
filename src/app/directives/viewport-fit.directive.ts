import { Directive, DestroyRef, ElementRef, afterNextRender, inject } from '@angular/core';

export function visibleHeight(height: number, offsetTop: number, elementTop: number): number {
  return Math.max(0, height + offsetTop - Math.max(elementTop, offsetTop));
}

/** Large viewport units may exceed the drawable iOS standalone surface. */
@Directive({ selector: '[appViewportFit]' })
export class ViewportFitDirective {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.element.nativeElement;
      const viewport = window.visualViewport;
      const mode = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)');
      let frame = 0;
      const update = () => {
        if (document.hidden) return;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (!mode.matches && !(navigator as Navigator & { standalone?: boolean }).standalone) {
            el.style.removeProperty('--app-visible-height');
            return;
          }
          const height = visibleHeight(viewport?.height ?? window.innerHeight,
            viewport?.offsetTop ?? 0, el.getBoundingClientRect().top);
          if (height > 0) el.style.setProperty('--app-visible-height', `${height}px`);
        });
      };
      update();
      viewport?.addEventListener('resize', update);
      viewport?.addEventListener('scroll', update);
      window.addEventListener('resize', update);
      window.addEventListener('pageshow', update);
      document.addEventListener('visibilitychange', update);
      mode.addEventListener('change', update);
      destroy.onDestroy(() => {
        cancelAnimationFrame(frame);
        viewport?.removeEventListener('resize', update);
        viewport?.removeEventListener('scroll', update);
        window.removeEventListener('resize', update);
        window.removeEventListener('pageshow', update);
        document.removeEventListener('visibilitychange', update);
        mode.removeEventListener('change', update);
      });
    });
  }
}
