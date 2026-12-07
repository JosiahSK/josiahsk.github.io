// @vitest-environment happy-dom
// @ts-expect-error react act flag
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import { act, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_REGISTRY,
  ChunkLoadFailureError,
  LazyWindowErrorBoundary,
  MAX_RENDER_RETRIES,
  createLazyWindowApp,
  getRegisteredApp,
  isChunkLoadError,
  lazyRecoveryActions,
} from './appRegistry';

describe('appRegistry & LazyWindowErrorBoundary recovery', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.doUnmock('./apps/PaintApp');
    vi.doUnmock('./apps/MediaPlayerApp');
    vi.resetModules();
    if (container && container.parentNode) {
      container.parentNode.removeChild(container);
    }
  });

  it('retains all expected application registrations including lazy-split apps', () => {
    const ids = new Set(APP_REGISTRY.map((a) => a.id));
    for (const requiredId of [
      'my-documents',
      'my-computer',
      'recycle-bin',
      'internet-explorer',
      'control-panel',
      'media-player',
      'projects',
      'resume',
      'about',
      'contact',
      'terminal',
      'github',
      'game',
      'pinball',
      'services',
      'products',
      'case-studies',
      'paint',
      'image-viewer',
      'sound-properties',
      'recruiter-mode',
      'system-info',
    ]) {
      expect(ids.has(requiredId)).toBe(true);
      expect(getRegisteredApp(requiredId)).toBeDefined();
    }
  });

  it('identifies cross-browser chunk-loading errors accurately without misclassifying ordinary render errors', () => {
    expect(isChunkLoadError(new ChunkLoadFailureError(new Error('HTTP 500')))).toBe(true);
    expect(
      isChunkLoadError(
        new Error('Failed to fetch dynamically imported module: https://josiahsk.github.io/assets/PaintApp.js'),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/PaintApp.css'))).toBe(true);
    const namedChunk = new Error('network error');
    namedChunk.name = 'ChunkLoadError';
    expect(isChunkLoadError(namedChunk)).toBe(true);

    expect(isChunkLoadError(new Error('Cannot read properties of null'))).toBe(false);
    expect(isChunkLoadError(new Error('Canvas 2D context unavailable'))).toBe(false);
  });

  it('handles Paint chunk loading failure with Reload Page, isolates failure from sibling windows, and recovers after reload', async () => {
    vi.resetModules();
    vi.doMock('./apps/PaintApp', () => ({
      get PaintApp() {
        throw new Error('Failed to fetch dynamically imported module: /assets/PaintApp-chunk.js');
      },
    }));

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const modFail = await import('./appRegistry');
    const reloadSpy = vi.spyOn(modFail.lazyRecoveryActions, 'reloadPage').mockImplementation(() => {});
    const paintEntry = modFail.getRegisteredApp('paint');
    expect(paintEntry).toBeDefined();
    const PaintComponent = paintEntry!.component;

    function SiblingWindow() {
      const [clicks, setClicks] = useState(0);
      return (
        <div data-testid="sibling-window">
          <button type="button" data-testid="sibling-btn" onClick={() => setClicks((c) => c + 1)}>
            Sibling count: {clicks}
          </button>
        </div>
      );
    }

    const root = createRoot(container);
    await act(async () => {
      root.render(
        <div data-testid="xp-desktop">
          <SiblingWindow />
          <div className="window-shell" data-testid="paint-frame">
            <PaintComponent />
          </div>
        </div>,
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    // 1. Paint chunk failure renders honest Reload Page recovery UI inside intact window frame
    const alert = container.querySelector('[data-testid="paint-frame"] [role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.getAttribute('data-error-kind')).toBe('chunk-load');
    expect(alert?.textContent).toContain('Failed to load Paint.');
    expect(alert?.textContent).toContain('Failed to fetch dynamically imported module: /assets/PaintApp-chunk.js');

    const buttons = Array.from(alert!.querySelectorAll('button')).map((b) => b.textContent?.trim());
    expect(buttons).toEqual(['Reload Page']);

    // 2. Sibling window & desktop shell remain isolated and interactive
    expect(container.querySelector('[data-testid="xp-desktop"]')).not.toBeNull();
    const siblingBtn = container.querySelector('[data-testid="sibling-btn"]') as HTMLButtonElement;
    await act(async () => {
      siblingBtn.click();
    });
    expect(siblingBtn.textContent).toBe('Sibling count: 1');

    // 3. Reload Page invokes reload mechanism
    const reloadBtn = alert!.querySelector('button') as HTMLButtonElement;
    await act(async () => {
      reloadBtn.click();
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });

    // 4. Simulate clean recovery after page reload
    vi.doUnmock('./apps/PaintApp');
    vi.doMock('./apps/PaintApp', () => ({
      PaintApp: function RecoveredPaintApp() {
        return <div data-testid="paint-recovered">untitled - Paint Ready</div>;
      },
    }));
    vi.resetModules();
    const modRecovered = await import('./appRegistry');
    const RecoveredPaint = modRecovered.getRegisteredApp('paint')!.component;

    const rootAfterReload = createRoot(container);
    await act(async () => {
      rootAfterReload.render(<RecoveredPaint />);
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(container.querySelector('[data-testid="paint-recovered"]')?.textContent).toBe(
      'untitled - Paint Ready',
    );

    await act(async () => {
      rootAfterReload.unmount();
    });
    errSpy.mockRestore();
  });

  it('handles Media Player chunk loading failure honestly and reloads current page cleanly', async () => {
    vi.resetModules();
    vi.doMock('./apps/MediaPlayerApp', () => ({
      get MediaPlayerApp() {
        throw new Error('Importing a module script failed.');
      },
    }));

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mod = await import('./appRegistry');
    const originalLocation = window.location;
    const nativeReloadSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload: nativeReloadSpy },
    });

    try {
      const MediaPlayerComponent = mod.getRegisteredApp('media-player')!.component;
      const root = createRoot(container);

      await act(async () => {
        root.render(
          <div className="window-shell" data-testid="wmp-frame">
            <MediaPlayerComponent />
          </div>,
        );
        await new Promise((r) => setTimeout(r, 20));
      });

      const alert = container.querySelector('[data-testid="wmp-frame"] [role="alert"]');
      expect(alert).not.toBeNull();
      expect(alert?.getAttribute('data-error-kind')).toBe('chunk-load');
      expect(alert?.textContent).toContain('Failed to load Windows Media Player.');
      expect(alert?.textContent).toContain('Importing a module script failed.');

      const buttons = Array.from(alert!.querySelectorAll('button')).map((b) => b.textContent?.trim());
      expect(buttons).toEqual(['Reload Page']);

      await act(async () => {
        (alert!.querySelector('button') as HTMLButtonElement).click();
      });
      expect(nativeReloadSpy).toHaveBeenCalledTimes(1);

      await act(async () => {
        root.unmount();
      });
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
      errSpy.mockRestore();
    }
  });

  it('supports bounded Retry on ordinary component rendering errors, prevents infinite retry loops, and reloads cleanly', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reloadSpy = vi.spyOn(lazyRecoveryActions, 'reloadPage').mockImplementation(() => {});

    // Case A: transient render error resolves on Retry without duplicating module load
    let failFirstRender = true;
    const loader = vi.fn(async () => ({
      default: function TransientComponent() {
        if (failFirstRender) {
          throw new Error('Transient state crash');
        }
        return <div data-testid="render-recovered">Recovered Successfully</div>;
      },
    }));

    const LazyTransient = createLazyWindowApp(loader, 'Loading Transient...', 'Transient App');
    const root = createRoot(container);

    await act(async () => {
      root.render(<LazyTransient />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.getAttribute('data-error-kind')).toBe('render');
    expect(alert?.textContent).toContain('Transient App encountered a rendering error.');
    expect(alert?.textContent).toContain('Transient state crash');

    failFirstRender = false;
    const retryBtn = Array.from(alert!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Retry',
    );
    expect(retryBtn).toBeDefined();

    await act(async () => {
      retryBtn!.click();
    });

    expect(container.querySelector('[data-testid="render-recovered"]')?.textContent).toBe(
      'Recovered Successfully',
    );
    expect(loader).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });

    // Case B: persistent render crash stops retrying after MAX_RENDER_RETRIES
    function AlwaysBrokenComponent(): ReactNode {
      throw new Error('Persistent DOM error');
    }
    const root2 = createRoot(container);
    await act(async () => {
      root2.render(
        <LazyWindowErrorBoundary appTitle="Broken App">
          <AlwaysBrokenComponent />
        </LazyWindowErrorBoundary>,
      );
    });

    for (let i = 0; i < MAX_RENDER_RETRIES; i++) {
      const btn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Retry',
      );
      expect(btn).toBeDefined();
      await act(async () => {
        btn!.click();
      });
    }

    // Retry button must now be removed to prevent infinite retry loops
    const remainingButtons = Array.from(container.querySelectorAll('button')).map((b) =>
      b.textContent?.trim(),
    );
    expect(remainingButtons).toEqual(['Reload Page']);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Maximum retry attempts reached',
    );

    await act(async () => {
      (container.querySelector('button') as HTMLButtonElement).click();
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      root2.unmount();
    });
    errSpy.mockRestore();
  });

  it('handles repeated closing and reopening after a successful load with zero duplicate module downloads', async () => {
    const loader = vi.fn(async () => ({
      default: function StableApp() {
        return <div data-testid="stable-app">Stable Lazy App Content</div>;
      },
    }));

    const LazyStable = createLazyWindowApp(loader, 'Loading Stable App...', 'Stable App');

    for (let cycle = 0; cycle < 3; cycle++) {
      const root = createRoot(container);
      await act(async () => {
        root.render(<LazyStable />);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector('[data-testid="stable-app"]')?.textContent).toBe(
        'Stable Lazy App Content',
      );
      await act(async () => {
        root.unmount();
      });
    }

    expect(loader).toHaveBeenCalledTimes(1);
  });
});
