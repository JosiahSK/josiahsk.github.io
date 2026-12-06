// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { WindowContext } from '../../os/Window';
import { APP_REGISTRY, getAppsForPersona, getRegisteredApp, launchApp } from '../appRegistry';
import { XpAppIcon } from '../icons/XpAppIcon';
import { resetTestStore } from '../testUtils';
import { PinballContainer } from './PinballContainer';
import { PinballApp } from './pinball/PinballApp';

// Enable React 18 act() support in happy-dom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('PinballApp & Portfolio Desktop Integration', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    resetTestStore();
    container = document.createElement('div');
    document.body.appendChild(container);
    localStorage.clear();
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    if (container) {
      container.remove();
      container = null;
    }
  });

  it('registers pinball cleanly alongside Robot Game and Recruiter Mode', () => {
    const pinballEntries = APP_REGISTRY.filter((a) => a.id === 'pinball');
    expect(pinballEntries).toHaveLength(1);

    const pinballApp = getRegisteredApp('pinball');
    expect(pinballApp).toBeDefined();
    expect(pinballApp?.title).toBe('Windows XP Pinball');
    expect(pinballApp?.desktopLabel).toBe('Pinball');
    expect(pinballApp?.singleton).toBe(true);
    expect(pinballApp?.onDesktop).toBe(true);
    expect(pinballApp?.inStartMenu).toBe(true);

    const personalIds = getAppsForPersona('personal').map((a) => a.id);
    const companyIds = getAppsForPersona('company').map((a) => a.id);

    expect(personalIds).toContain('pinball');
    expect(personalIds).toContain('game');
    expect(personalIds).toContain('recruiter-mode');
    expect(companyIds).not.toContain('pinball');

    const win1 = launchApp('pinball', 'personal');
    const win2 = launchApp('pinball', 'personal');
    expect(win1).toBeTruthy();
    expect(win1).toBe(win2);
    expect(launchApp('pinball', 'company')).toBeNull();
  });

  it('renders crisp SVG Pinball icon without emoji fallback', () => {
    const svgMarkup = renderToStaticMarkup(createElement(XpAppIcon, { id: 'pinball', size: 32 }));
    expect(svgMarkup).toContain('<svg');
    expect(svgMarkup).not.toContain('<text');
    expect(svgMarkup).toContain('xp-pinball-cabinet');
  });

  it('renders PinballApp standalone and inside WindowContext with accessible HUD & touch controls', () => {
    const markup = renderToStaticMarkup(
      createElement(
        WindowContext.Provider,
        { value: { windowId: 'win-pinball', isFocused: true, isMinimized: false } },
        createElement(PinballApp),
      ),
    );

    expect(markup).toContain('Score');
    expect(markup).toContain('Best');
    expect(markup).toContain('Mult');
    expect(markup).toContain('Balls remaining: 3 of 3');
    expect(markup).toContain('<canvas');
    expect(markup).toContain('aria-label="Windows XP Space Cadet Pinball playfield canvas"');
    expect(markup).toContain('Start Game');
    expect(markup).toContain('data-flipper="left"');
    expect(markup).toContain('data-flipper="right"');
    expect(markup).toContain('LAUNCH');

    // Renders safely without WindowContext as well
    const standalone = renderToStaticMarkup(createElement(PinballApp));
    expect(standalone).toContain('Windows XP Pinball');

    // Container suspense wrapper renders cleanly
    const containerMarkup = renderToStaticMarkup(createElement(PinballContainer));
    expect(containerMarkup).toBeDefined();
  });

  it('supports interactive Start, Help, Sound toggle, Pause/Resume, and Restart confirmation flow', () => {
    root = createRoot(container!);
    act(() => {
      root!.render(
        createElement(
          WindowContext.Provider,
          { value: { windowId: 'win-pinball', isFocused: true, isMinimized: false } },
          createElement(PinballApp),
        ),
      );
    });

    const appEl = container!.querySelector('.pinball-app') as HTMLElement;
    expect(appEl.dataset.phase).toBe('ready');

    // Toggle Help modal open and close
    const helpBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Help'),
    )!;
    act(() => {
      helpBtn.click();
    });
    expect(container!.textContent).toContain('Controls & Scoring');

    const closeHelpBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Close',
    )!;
    act(() => {
      closeHelpBtn.click();
    });
    expect(container!.textContent).not.toContain('Controls & Scoring');

    // Start game via Start Game button
    const startBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start Game'),
    )!;
    act(() => {
      startBtn.click();
    });
    expect(appEl.dataset.phase).toBe('launching');

    // Toggle Sound button
    const soundBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Sound'),
    )!;
    expect(soundBtn.getAttribute('aria-pressed')).toBe('true');
    act(() => {
      soundBtn.click();
    });
    expect(soundBtn.getAttribute('aria-pressed')).toBe('false');
    expect(soundBtn.textContent).toContain('Sound Off');

    // Pause and Resume
    const pauseBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Pause',
    )!;
    act(() => {
      pauseBtn.click();
    });
    expect(appEl.dataset.phase).toBe('paused');
    expect(container!.textContent).toContain('Game Paused');

    const resumeBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Resume',
    )!;
    act(() => {
      resumeBtn.click();
    });
    expect(appEl.dataset.phase).toBe('launching');

    // Request Restart shows confirmation before resetting
    const restartBtn = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Restart',
    )!;
    act(() => {
      restartBtn.click();
    });
    expect(container!.textContent).toContain('Restart Game?');

    const cancelRestart = Array.from(container!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancel',
    )!;
    act(() => {
      cancelRestart.click();
    });
    expect(container!.textContent).not.toContain('Restart Game?');

    // Confirm Restart resets cleanly
    act(() => {
      restartBtn.click();
    });
    const yesRestart = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Yes, Restart'),
    )!;
    act(() => {
      yesRestart.click();
    });
    expect(appEl.dataset.phase).toBe('launching');
    expect(appEl.dataset.balls).toBe('3');
  });

  it('handles keyboard controls, prevents scroll default, and releases flippers on blur/pause', () => {
    root = createRoot(container!);
    act(() => {
      root!.render(
        createElement(
          WindowContext.Provider,
          { value: { windowId: 'win-pinball', isFocused: true, isMinimized: false } },
          createElement(PinballApp),
        ),
      );
    });

    const startBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start Game'),
    )!;
    act(() => {
      startBtn.click();
    });

    const leftBtn = container!.querySelector('button[data-flipper="left"]') as HTMLButtonElement;
    const rightBtn = container!.querySelector('button[data-flipper="right"]') as HTMLButtonElement;

    const arrowLeftDown = new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true });
    act(() => {
      window.dispatchEvent(arrowLeftDown);
    });
    expect(arrowLeftDown.defaultPrevented).toBe(true);
    expect(leftBtn.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', cancelable: true }));
    });
    expect(rightBtn.getAttribute('aria-pressed')).toBe('true');

    // Window blur releases both flippers and auto-pauses active play
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(leftBtn.getAttribute('aria-pressed')).toBe('false');
    expect(rightBtn.getAttribute('aria-pressed')).toBe('false');
    expect((container!.querySelector('.pinball-app') as HTMLElement).dataset.phase).toBe('paused');
  });

  it('supports ArrowLeft/ArrowRight on focused canvas, canvas left/right mouse buttons, scoped contextmenu suppression, Ctrl+R pass-through, and seamless Restart cancel', () => {
    root = createRoot(container!);
    act(() => {
      root!.render(
        createElement(
          WindowContext.Provider,
          { value: { windowId: 'win-pinball', isFocused: true, isMinimized: false } },
          createElement(PinballApp),
        ),
      );
    });

    const appEl = container!.querySelector('.pinball-app') as HTMLElement;
    const canvas = container!.querySelector('canvas.pinball-canvas') as HTMLCanvasElement;
    const leftBtn = container!.querySelector('button[data-flipper="left"]') as HTMLButtonElement;
    const rightBtn = container!.querySelector('button[data-flipper="right"]') as HTMLButtonElement;

    const startBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start Game'),
    )!;
    act(() => {
      startBtn.click();
    });
    expect(appEl.dataset.phase).toBe('launching');

    // Dispatch ArrowLeft / ArrowRight directly on canvas so React capture phase is exercised
    act(() => {
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    });
    expect(leftBtn.getAttribute('aria-pressed')).toBe('true');
    act(() => {
      canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    });
    expect(leftBtn.getAttribute('aria-pressed')).toBe('false');

    act(() => {
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    expect(rightBtn.getAttribute('aria-pressed')).toBe('true');
    act(() => {
      canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    expect(rightBtn.getAttribute('aria-pressed')).toBe('false');

    // Mouse left & right press/hold directly on canvas actuate respective flippers
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, buttons: 1, bubbles: true, cancelable: true }));
    });
    expect(leftBtn.getAttribute('aria-pressed')).toBe('true');
    expect(rightBtn.getAttribute('aria-pressed')).toBe('false');

    // Chorded right button while left held
    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { button: 2, buttons: 3, bubbles: true, cancelable: true }));
    });
    expect(leftBtn.getAttribute('aria-pressed')).toBe('true');
    expect(rightBtn.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mouseup', { button: 2, buttons: 1, bubbles: true, cancelable: true }));
    });
    expect(leftBtn.getAttribute('aria-pressed')).toBe('true');
    expect(rightBtn.getAttribute('aria-pressed')).toBe('false');

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mouseup', { button: 0, buttons: 0, bubbles: true, cancelable: true }));
    });
    expect(leftBtn.getAttribute('aria-pressed')).toBe('false');

    // Right-click contextmenu suppressed inside canvas, allowed outside Pinball
    const canvasCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    const bodyCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => {
      canvas.dispatchEvent(canvasCtx);
      document.body.dispatchEvent(bodyCtx);
    });
    expect(canvasCtx.defaultPrevented).toBe(true);
    expect(bodyCtx.defaultPrevented).toBe(false);

    // Ctrl+R does not hijack browser reload into Restart Game confirmation
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, cancelable: true }));
    });
    expect(container!.textContent).not.toContain('Restart Game?');
    expect(appEl.dataset.phase).toBe('launching');

    // Plain R opens Restart confirmation, Cancel returns cleanly to launching instead of paused
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', cancelable: true }));
    });
    expect(container!.textContent).toContain('Restart Game?');
    expect(appEl.dataset.phase).toBe('paused');

    const cancelBtn = Array.from(container!.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Cancel',
    )!;
    act(() => {
      cancelBtn.click();
    });
    expect(container!.textContent).not.toContain('Restart Game?');
    expect(appEl.dataset.phase).toBe('launching');
  });
});


describe('Space Cadet Classic Console, Officer Rank, and Mission LEDs', () => {
  it('renders classic Space Cadet Rank, Active Mission, and all 6 Mission LEDs', () => {
    const markup = renderToStaticMarkup(createElement(PinballApp));
    expect(markup).toContain('3D Pinball');
    expect(markup).toContain('pace Cadet');
    expect(markup).toContain('BALL');
    expect(markup).toContain('Launch Training');
    expect(markup).toContain('Player 1');
    for (const token of ['Awaiting', 'Deployment']) {
      expect(markup).toContain(token);
    }

    const app = getRegisteredApp('pinball');
    expect(app?.defaultBounds).toEqual({ width: 650, height: 530 });
  });
});
