// @vitest-environment happy-dom
// @ts-expect-error react act flag
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_REGISTRY, createLazyWindowApp, getRegisteredApp } from './appRegistry';

describe('appRegistry & createLazyWindowApp lazy loading resilience', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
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

  it('shows loading state cleanly, caches resolved lazy component across reopen cycles, and isolates failed dynamic imports with Retry', async () => {
    let shouldFail = true;
    const loader = vi.fn(async () => {
      if (shouldFail) {
        throw new Error('ChunkLoadError: network timeout');
      }
      return {
        default: function LoadedDummyApp() {
          return <div data-testid="dummy-loaded">Lazy Loaded App Content</div>;
        },
      };
    });

    const LazyApp = createLazyWindowApp(loader, 'Loading Dummy App...', 'Dummy App');
    const root = createRoot(container);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // 1. Failed dynamic import renders fallback alert instead of crashing parent shell
    await act(async () => {
      root.render(
        <div data-testid="parent-shell">
          <LazyApp />
        </div>,
      );
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="parent-shell"]')).not.toBeNull();
    const alertBox = container.querySelector('[role="alert"]');
    expect(alertBox).not.toBeNull();
    expect(alertBox?.textContent).toContain('Failed to load Dummy App.');
    expect(alertBox?.textContent).toContain('ChunkLoadError: network timeout');
    expect(loader).toHaveBeenCalledTimes(1);

    // 2. Clicking Retry invokes fresh loader and mounts resolved component cleanly
    shouldFail = false;
    const retryBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Retry',
    );
    expect(retryBtn).toBeDefined();

    await act(async () => {
      retryBtn?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="dummy-loaded"]')?.textContent).toBe(
      'Lazy Loaded App Content',
    );
    expect(loader).toHaveBeenCalledTimes(2);

    // 3. Closing (unmounting) and reopening reuses cached lazy wrapper without duplicate fetch
    await act(async () => {
      root.unmount();
    });

    const root2 = createRoot(container);
    await act(async () => {
      root2.render(<LazyApp />);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="dummy-loaded"]')?.textContent).toBe(
      'Lazy Loaded App Content',
    );
    expect(loader).toHaveBeenCalledTimes(2);

    await act(async () => {
      root2.unmount();
    });
    errSpy.mockRestore();
  });
});
