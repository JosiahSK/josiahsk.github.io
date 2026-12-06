import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { DesktopView } from './DesktopView';
import { Window } from './Window';
import { MOBILE_BREAKPOINT, TASKBAR_HEIGHT } from './constants';
import { resetWindowIdSequence, useWindowStore } from './windowStore';
import { calculateInteractionBounds } from './useDragResize';
import type { AppDefinition, Viewport, WindowInstance } from './types';

const desktopViewport: Viewport = { width: 1280, height: 800 };

function makeWindow(overrides: Partial<WindowInstance> = {}): WindowInstance {
  return {
    id: 'test-window',
    appId: 'test-app',
    title: 'Test App',
    x: 100,
    y: 100,
    width: 400,
    height: 300,
    zIndex: 1,
    isMinimized: false,
    isMaximized: false,
    restoreBounds: null,
    ...overrides,
  };
}

beforeEach(() => {
  resetWindowIdSequence();
  useWindowStore.setState({
    windows: [],
    focusedWindowId: null,
    viewport: desktopViewport,
  });
});

describe('window store', () => {
  it('opens singleton apps once and focuses the existing window', () => {
    const firstId = useWindowStore.getState().openWindow('notes', 'Notes');
    const secondId = useWindowStore.getState().openWindow('notes', 'Notes');
    expect(secondId).toBe(firstId);
    expect(useWindowStore.getState().windows).toHaveLength(1);
    expect(useWindowStore.getState().focusedWindowId).toBe(firstId);
  });

  it('restores a minimized singleton when it is opened again', () => {
    const id = useWindowStore.getState().openWindow('notes', 'Notes');
    useWindowStore.getState().minimizeWindow(id);
    useWindowStore.getState().openWindow('notes', 'Notes');
    const state = useWindowStore.getState();
    expect(state.windows[0]?.isMinimized).toBe(false);
    expect(state.focusedWindowId).toBe(id);
  });

  it('does not change state when focus is requested for a minimized window', () => {
    const firstId = useWindowStore.getState().openWindow('first', 'First');
    const secondId = useWindowStore.getState().openWindow('second', 'Second');
    useWindowStore.getState().minimizeWindow(firstId);
    const before = useWindowStore.getState();
    useWindowStore.getState().focusWindow(firstId);
    const after = useWindowStore.getState();
    expect(after.windows).toBe(before.windows);
    expect(after.focusedWindowId).toBe(secondId);
  });

  it('does not update state when the already focused top window is focused again', () => {
    const id = useWindowStore.getState().openWindow('app', 'App');
    const before = useWindowStore.getState();
    useWindowStore.getState().focusWindow(id);
    expect(useWindowStore.getState()).toBe(before);
  });

  it('cascades new windows and keeps their initial bounds in the viewport', () => {
    const firstId = useWindowStore.getState().openWindow('one', 'One', { singleton: false });
    const secondId = useWindowStore.getState().openWindow('two', 'Two', { singleton: false });
    const first = useWindowStore.getState().windows.find((window) => window.id === firstId);
    const second = useWindowStore.getState().windows.find((window) => window.id === secondId);
    expect(first?.x).toBe(24);
    expect(second?.x).toBe(54);
    expect(second?.y).toBe(54);
  });

  it('normalizes z-order numerically when focusing a window', () => {
    const one = makeWindow({ id: 'one', zIndex: 10_001 });
    const two = makeWindow({ id: 'two', zIndex: 12_000 });
    useWindowStore.setState({ windows: [one, two], focusedWindowId: 'one' });
    useWindowStore.getState().focusWindow('one');
    const reordered = useWindowStore.getState().windows;
    expect(reordered.find((window) => window.id === 'one')?.zIndex).toBe(3);
    expect(reordered.find((window) => window.id === 'two')?.zIndex).toBe(2);
  });

  it('preserves maximized state and bounds when a maximized window is minimized and restored', () => {
    const id = useWindowStore.getState().openWindow('app', 'App');
    useWindowStore.getState().maximizeWindow(id);
    useWindowStore.getState().minimizeWindow(id);
    useWindowStore.getState().restoreWindow(id);
    const restored = useWindowStore.getState().windows[0];
    expect(restored?.isMinimized).toBe(false);
    expect(restored?.isMaximized).toBe(true);
    expect(restored?.height).toBe(desktopViewport.height - 40);
  });

  it('re-clamps existing normal windows above the taskbar when the viewport changes', () => {
    const window = makeWindow({ x: 700, y: 400, width: 350, height: 200 });
    useWindowStore.setState({ windows: [window] });
    useWindowStore.getState().setViewport({ width: 900, height: 500 });
    const updated = useWindowStore.getState().windows[0];
    expect(updated).toMatchObject({ x: 550, y: 260, width: 350, height: 200 });
    expect((updated?.y ?? 0) + (updated?.height ?? 0)).toBeLessThanOrEqual(500 - TASKBAR_HEIGHT);
  });

  it('auto-maximizes existing windows below the mobile breakpoint', () => {
    const id = useWindowStore.getState().openWindow('app', 'App');
    useWindowStore.getState().setViewport({ width: MOBILE_BREAKPOINT - 1, height: 700 });
    const mobileWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(mobileWindow?.isMaximized).toBe(true);
    expect(mobileWindow).toMatchObject({ x: 0, y: 0, width: 767, height: 660 });
  });

  it('restores saved floating bounds when a normal window transitions desktop -> mobile -> desktop', () => {
    const initialBounds = { x: 100, y: 100, width: 400, height: 300 };
    const id = useWindowStore.getState().openWindow('app', 'App', { bounds: initialBounds });
    useWindowStore.getState().setViewport({ width: MOBILE_BREAKPOINT - 1, height: 700 });
    const mobileWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(mobileWindow?.isMaximized).toBe(true);
    expect(mobileWindow).toMatchObject({ x: 0, y: 0, width: 767, height: 660 });

    useWindowStore.getState().setViewport(desktopViewport);
    const restoredWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(restoredWindow?.isMaximized).toBe(false);
    expect(restoredWindow?.restoreBounds).toBeNull();
    expect(restoredWindow).toMatchObject(initialBounds);
  });

  it('keeps manually maximized windows maximized when transitioning desktop -> mobile -> desktop', () => {
    const id = useWindowStore.getState().openWindow('app', 'App');
    useWindowStore.getState().maximizeWindow(id);
    expect(useWindowStore.getState().windows[0]?.isMaximized).toBe(true);

    useWindowStore.getState().setViewport({ width: MOBILE_BREAKPOINT - 1, height: 700 });
    const mobileWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(mobileWindow?.isMaximized).toBe(true);
    expect(mobileWindow).toMatchObject({ x: 0, y: 0, width: 767, height: 660 });

    useWindowStore.getState().setViewport(desktopViewport);
    const desktopWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(desktopWindow?.isMaximized).toBe(true);
    expect(desktopWindow).toMatchObject({ x: 0, y: 0, width: 1280, height: 760 });
  });

  it('keeps windows opened while in mobile mode maximized when returning to desktop mode', () => {
    useWindowStore.getState().setViewport({ width: 500, height: 700 });
    const id = useWindowStore.getState().openWindow('app', 'App');
    const mobileWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(mobileWindow?.isMaximized).toBe(true);
    expect(mobileWindow?.restoreBounds).toBeNull();
    expect(mobileWindow).toMatchObject({ x: 0, y: 0, width: 500, height: 660 });

    useWindowStore.getState().setViewport(desktopViewport);
    const desktopWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(desktopWindow?.isMaximized).toBe(true);
    expect(desktopWindow).toMatchObject({ x: 0, y: 0, width: 1280, height: 760 });
  });

  it('preserves minimized state across breakpoint transitions in both directions', () => {
    const initialBounds = { x: 100, y: 100, width: 400, height: 300 };
    const id = useWindowStore.getState().openWindow('app', 'App', { bounds: initialBounds });
    useWindowStore.getState().minimizeWindow(id);
    expect(useWindowStore.getState().windows[0]?.isMinimized).toBe(true);

    useWindowStore.getState().setViewport({ width: MOBILE_BREAKPOINT - 1, height: 700 });
    const mobileWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(mobileWindow?.isMinimized).toBe(true);
    expect(mobileWindow?.isMaximized).toBe(true);

    useWindowStore.getState().setViewport(desktopViewport);
    const desktopWindow = useWindowStore.getState().windows.find((window) => window.id === id);
    expect(desktopWindow?.isMinimized).toBe(true);
    expect(desktopWindow?.isMaximized).toBe(false);
    expect(desktopWindow).toMatchObject(initialBounds);
  });

  it('prevents restore bounds overwrite and geometry drift across repeated breakpoint transitions', () => {
    const initialBounds = { x: 150, y: 120, width: 420, height: 320 };
    const id = useWindowStore.getState().openWindow('app', 'App', { bounds: initialBounds });

    // Repeated transitions across breakpoint and within mobile
    useWindowStore.getState().setViewport({ width: 767, height: 700 });
    useWindowStore.getState().setViewport({ width: 500, height: 650 });
    useWindowStore.getState().setViewport({ width: 390, height: 844 });
    useWindowStore.getState().setViewport({ width: 768, height: 800 });

    let window = useWindowStore.getState().windows.find((w) => w.id === id);
    expect(window?.isMaximized).toBe(false);
    expect(window).toMatchObject(initialBounds);

    useWindowStore.getState().setViewport({ width: 600, height: 700 });
    useWindowStore.getState().setViewport({ width: 1024, height: 768 });

    window = useWindowStore.getState().windows.find((w) => w.id === id);
    expect(window?.isMaximized).toBe(false);
    expect(window).toMatchObject(initialBounds);

    useWindowStore.getState().setViewport({ width: 767, height: 700 });
    useWindowStore.getState().setViewport(desktopViewport);

    window = useWindowStore.getState().windows.find((w) => w.id === id);
    expect(window?.isMaximized).toBe(false);
    expect(window).toMatchObject(initialBounds);
  });

  it('restores bounds clamped to the new desktop viewport when desktop viewport changes between transitions', () => {
    // Start at 1440×900 desktop
    const wideViewport = { width: 1440, height: 900 };
    useWindowStore.getState().setViewport(wideViewport);
    const initialBounds = { x: 1100, y: 500, width: 300, height: 200 };
    const id = useWindowStore.getState().openWindow('app', 'App', { bounds: initialBounds });

    // Go mobile at 390 — window auto-maximized
    useWindowStore.getState().setViewport({ width: 390, height: 844 });
    const mobileWindow = useWindowStore.getState().windows.find((w) => w.id === id);
    expect(mobileWindow?.isMaximized).toBe(true);

    // Return to a narrower desktop: 1024×768
    // Restored x=1100 would exceed 1024, so it must be clamped
    useWindowStore.getState().setViewport({ width: 1024, height: 768 });
    const restoredWindow = useWindowStore.getState().windows.find((w) => w.id === id);
    expect(restoredWindow?.isMaximized).toBe(false);
    // x + width <= 1024 must hold after clamping
    expect((restoredWindow?.x ?? 0) + (restoredWindow?.width ?? 0)).toBeLessThanOrEqual(1024);
    // y + height <= 1024 - TASKBAR_HEIGHT must hold after clamping
    expect(restoredWindow?.width).toBe(300);
    expect(restoredWindow?.height).toBe(200);
  });

  it('setViewport does not alter focusedWindowId or window zIndex values during transitions', () => {
    const id1 = useWindowStore.getState().openWindow('one', 'One', { singleton: false });
    const id2 = useWindowStore.getState().openWindow('two', 'Two', { singleton: false });
    useWindowStore.getState().focusWindow(id1);

    const before = useWindowStore.getState();
    const zIndexBefore = before.windows.map((w) => ({ id: w.id, zIndex: w.zIndex }));

    // Transition to mobile and back
    useWindowStore.getState().setViewport({ width: 390, height: 844 });
    useWindowStore.getState().setViewport(desktopViewport);

    const after = useWindowStore.getState();
    expect(after.focusedWindowId).toBe(before.focusedWindowId);

    // z-order relative ranking must be preserved (absolute values may change due to normalization)
    const z1After = after.windows.find((w) => w.id === id1)?.zIndex ?? 0;
    const z2After = after.windows.find((w) => w.id === id2)?.zIndex ?? 0;
    const z1Before = zIndexBefore.find((w) => w.id === id1)?.zIndex ?? 0;
    const z2Before = zIndexBefore.find((w) => w.id === id2)?.zIndex ?? 0;
    expect(z1Before < z2Before).toBe(z1After < z2After);
  });

  it('keeps restored unmaximized windows above taskbar across portrait 390x844 <-> landscape 844x390 rotations', () => {
    const pinballBounds = { x: 24, y: 24, width: 650, height: 530 };
    useWindowStore.getState().setViewport({ width: 1280, height: 720 });
    const id = useWindowStore.getState().openWindow('pinball', 'Windows XP Pinball', { bounds: pinballBounds });

    // Portrait mobile (auto-maximizes above taskbar)
    useWindowStore.getState().setViewport({ width: 390, height: 844 });
    let win = useWindowStore.getState().windows.find((w) => w.id === id)!;
    expect(win.isMaximized).toBe(true);
    expect(win).toMatchObject({ x: 0, y: 0, width: 390, height: 844 - TASKBAR_HEIGHT });

    // Rotate portrait -> landscape at 844x390 (must not overlap taskbar!)
    useWindowStore.getState().setViewport({ width: 844, height: 390 });
    win = useWindowStore.getState().windows.find((w) => w.id === id)!;
    expect(win.isMaximized).toBe(false);
    expect(win.x).toBe(24);
    expect(win.y).toBe(0);
    expect(win.width).toBe(650);
    expect(win.height).toBe(390 - TASKBAR_HEIGHT);
    expect(win.x + win.width).toBeLessThanOrEqual(844);
    expect(win.y + win.height).toBeLessThanOrEqual(390 - TASKBAR_HEIGHT);

    // Repeated rotations remain drift-free and strictly above taskbar
    for (let i = 0; i < 3; i++) {
      useWindowStore.getState().setViewport({ width: 390, height: 844 });
      win = useWindowStore.getState().windows.find((w) => w.id === id)!;
      expect(win.isMaximized).toBe(true);
      expect(win.y + win.height).toBeLessThanOrEqual(844 - TASKBAR_HEIGHT);

      useWindowStore.getState().setViewport({ width: 844, height: 390 });
      win = useWindowStore.getState().windows.find((w) => w.id === id)!;
      expect(win.isMaximized).toBe(false);
      expect(win).toMatchObject({ x: 24, y: 0, width: 650, height: 350 });
    }
  });

  it('preserves position where possible, handles boundary/small viewports, maximized state, and multiple open windows on orientation changes', () => {
    useWindowStore.getState().setViewport({ width: 1280, height: 800 });

    // 1. Small unmaximized window that fits completely in 844x390 keeps exact position & size
    const idFit = useWindowStore.getState().openWindow('terminal', 'Terminal', {
      bounds: { x: 40, y: 30, width: 360, height: 220 },
    });
    // 2. Boundary window hugging bottom-right edge of desktop
    const idEdge = useWindowStore.getState().openWindow('projects', 'Projects', {
      bounds: { x: 960, y: 450, width: 320, height: 280 },
    });
    // 3. Manually maximized window
    const idMax = useWindowStore.getState().openWindow('about', 'About');
    useWindowStore.getState().maximizeWindow(idMax);

    // Rotate -> landscape 844x390 (stays >= MOBILE_BREAKPOINT) -> portrait 390x844 -> landscape 844x390
    useWindowStore.getState().setViewport({ width: 844, height: 390 });
    const assertAllInBounds = (vw: number, vh: number) => {
      for (const w of useWindowStore.getState().windows) {
        expect(w.x).toBeGreaterThanOrEqual(0);
        expect(w.y).toBeGreaterThanOrEqual(0);
        expect(w.x + w.width).toBeLessThanOrEqual(vw);
        expect(w.y + w.height).toBeLessThanOrEqual(Math.max(0, vh - TASKBAR_HEIGHT));
      }
    };
    assertAllInBounds(844, 390);
    expect(useWindowStore.getState().windows.find((w) => w.id === idFit)).toMatchObject({
      x: 40,
      y: 30,
      width: 360,
      height: 220,
    });
    expect(useWindowStore.getState().windows.find((w) => w.id === idMax)).toMatchObject({
      isMaximized: true,
      x: 0,
      y: 0,
      width: 844,
      height: 350,
    });

    // Landscape -> portrait 390x844
    useWindowStore.getState().setViewport({ width: 390, height: 844 });
    assertAllInBounds(390, 844);

    // Portrait -> landscape 844x390
    useWindowStore.getState().setViewport({ width: 844, height: 390 });
    assertAllInBounds(844, 390);
    expect(useWindowStore.getState().windows.find((w) => w.id === idEdge)?.isMaximized).toBe(false);
    expect(useWindowStore.getState().windows.find((w) => w.id === idMax)?.isMaximized).toBe(true);

    // Small viewport heights below MIN_HEIGHT + TASKBAR_HEIGHT never overflow taskbar or produce negative bounds
    useWindowStore.getState().setViewport({ width: 800, height: 150 });
    assertAllInBounds(800, 150);
    useWindowStore.getState().setViewport({ width: 800, height: 30 });
    assertAllInBounds(800, 30);
  });
});

describe('drag and resize geometry', () => {
  const viewport = { width: 900, height: 500 };

  it('keeps east resizing anchored and stops at the viewport edge', () => {
    const result = calculateInteractionBounds(
      { x: 600, y: 100, width: 250, height: 200 },
      200,
      0,
      'e',
      viewport,
    );
    expect(result).toMatchObject({ x: 600, width: 300 });
  });

  it('keeps south resizing anchored above the taskbar', () => {
    const result = calculateInteractionBounds(
      { x: 100, y: 200, width: 300, height: 200 },
      0,
      200,
      's',
      viewport,
    );
    expect(result).toMatchObject({ y: 200, height: 260 });
  });

  it('west resize keeps the east edge fixed and respects the minimum width', () => {
    const result = calculateInteractionBounds(
      { x: 200, y: 100, width: 400, height: 200 },
      100,
      0,
      'w',
      viewport,
    );
    expect(result).toMatchObject({ x: 300, width: 300 });
  });

  it('north resize keeps the south edge fixed and respects the minimum height', () => {
    const result = calculateInteractionBounds(
      { x: 100, y: 200, width: 300, height: 300 },
      0,
      100,
      'n',
      viewport,
    );
    expect(result).toMatchObject({ y: 300, height: 200 });
  });

  it('supports corner resizing on both axes', () => {
    const result = calculateInteractionBounds(
      { x: 100, y: 100, width: 400, height: 300 },
      50,
      40,
      'se',
      viewport,
    );
    expect(result).toMatchObject({ x: 100, y: 100, width: 450, height: 340 });
  });
});

describe('presentational rendering', () => {
  const TestApp = () => createElement('p', null, 'App body');
  const apps: Record<string, AppDefinition> = {
    'test-app': { id: 'test-app', title: 'Test App', component: TestApp },
  };

  it('renders a Window from explicit props without reading store state for its identity', () => {
    const markup = renderToStaticMarkup(
      createElement(Window, {
        window: makeWindow(),
        app: apps['test-app'],
        isFocused: true,
        isMobile: false,
      }),
    );
    expect(markup).toContain('Test App');
    expect(markup).toContain('App body');
    expect(markup).not.toContain('inactive');
  });

  it('keeps minimized windows mounted in DesktopView but hides them', () => {
    const visible = makeWindow({ id: 'visible' });
    const minimized = makeWindow({ id: 'minimized', isMinimized: true, zIndex: 2 });
    const markup = renderToStaticMarkup(
      createElement(DesktopView, {
        windows: [visible, minimized],
        focusedWindowId: 'visible',
        apps,
        isMobile: false,
      }),
    );
    expect(markup).toContain('data-window-id="minimized"');
    expect(markup).toContain('hidden=""');
  });
});
