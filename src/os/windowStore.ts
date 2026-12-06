import { create } from 'zustand';
import {
  CASCADE_OFFSET,
  CASCADE_ORIGIN,
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MOBILE_BREAKPOINT,
  MIN_HEIGHT,
  MIN_WIDTH,
  TASKBAR_HEIGHT,
} from './constants';
import type { OpenWindowOptions, Viewport, WindowBounds, WindowId, WindowInstance } from './types';
import { soundManager } from '../sound/soundManager';

interface WindowStoreState {
  windows: WindowInstance[];
  focusedWindowId: WindowId | null;
  viewport: Viewport;
  requestedProjectSlug: string | null;
  openWindow: (appId: string, title?: string, options?: OpenWindowOptions) => WindowId;
  requestProjectDetail: (slug: string | null) => void;
  closeWindow: (id: WindowId) => void;
  minimizeWindow: (id: WindowId) => void;
  maximizeWindow: (id: WindowId) => void;
  restoreWindow: (id: WindowId) => void;
  focusWindow: (id: WindowId) => void;
  setViewport: (viewport: Viewport) => void;
  commitWindowBounds: (id: WindowId, bounds: WindowBounds) => void;
}

const INITIAL_VIEWPORT: Viewport = { width: 1280, height: 800 };
let nextWindowId = 1;

function usableHeight(viewport: Viewport): number {
  return Math.max(0, viewport.height - TASKBAR_HEIGHT);
}

function maxWidth(viewport: Viewport): number {
  return Math.max(0, viewport.width);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Clamp a window without allowing it to cross the desktop's usable boundary. */
export function clampWindowBounds(
  bounds: WindowBounds,
  viewport: Viewport,
  reserveTaskbar = true,
): WindowBounds {
  const widthLimit = maxWidth(viewport);
  const heightLimit = Math.max(0, viewport.height - (reserveTaskbar ? TASKBAR_HEIGHT : 0));
  const widthFloor = Math.min(MIN_WIDTH, widthLimit);
  const heightFloor = Math.min(MIN_HEIGHT, heightLimit);
  const width = clamp(bounds.width, widthFloor, widthLimit);
  const height = clamp(bounds.height, heightFloor, heightLimit);
  return {
    x: clamp(bounds.x, 0, widthLimit - width),
    y: clamp(bounds.y, 0, heightLimit - height),
    width,
    height,
  };
}

function maximizedBounds(viewport: Viewport): WindowBounds {
  return { x: 0, y: 0, width: viewport.width, height: usableHeight(viewport) };
}

function normalizeZOrder(windows: WindowInstance[]): WindowInstance[] {
  return [...windows]
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((window, index) => ({ ...window, zIndex: index + 1 }));
}

function highestVisibleWindow(windows: WindowInstance[]): WindowInstance | undefined {
  return windows
    .filter((window) => !window.isMinimized)
    .sort((a, b) => b.zIndex - a.zIndex)[0];
}

function nextCascadeBounds(index: number, viewport: Viewport): WindowBounds {
  const width = Math.min(DEFAULT_WINDOW_WIDTH, Math.max(MIN_WIDTH, viewport.width - 32));
  const height = Math.min(DEFAULT_WINDOW_HEIGHT, Math.max(MIN_HEIGHT, usableHeight(viewport) - 32));
  const x = CASCADE_ORIGIN + index * CASCADE_OFFSET;
  const y = CASCADE_ORIGIN + index * CASCADE_OFFSET;
  return clampWindowBounds({ x, y, width, height }, viewport);
}

export const useWindowStore = create<WindowStoreState>((set, get) => ({
  windows: [],
  focusedWindowId: null,
  viewport: INITIAL_VIEWPORT,
  requestedProjectSlug: null,

  requestProjectDetail: (slug) => {
    set({ requestedProjectSlug: slug });
  },

  openWindow: (appId, title = appId, options = {}) => {
    soundManager.playSystemSound('window-open');
    const state = get();
    const singleton = options.singleton ?? true;
    if (singleton) {
      const existing = state.windows.find((window) => window.appId === appId);
      if (existing) {
        if (existing.isMinimized) {
          set((current) => ({
            windows: current.windows.map((window) =>
              window.id === existing.id ? { ...window, isMinimized: false } : window,
            ),
          }));
        }
        get().focusWindow(existing.id);
        return existing.id;
      }
    }

    const id = `window-${nextWindowId++}`;
    const isMobile = state.viewport.width < MOBILE_BREAKPOINT;
    const cascade = nextCascadeBounds(state.windows.length, state.viewport);
    const requestedBounds = { ...cascade, ...options.bounds };
    const bounds = isMobile
      ? maximizedBounds(state.viewport)
      : clampWindowBounds(requestedBounds, state.viewport);
    const window: WindowInstance = {
      id,
      appId,
      title,
      ...bounds,
      zIndex: state.windows.length + 1,
      isMinimized: false,
      isMaximized: isMobile,
      restoreBounds: null,
      autoMaximizedByMobile: false,
    };

    set((current) => {
      const normalized = normalizeZOrder(current.windows);
      return {
        windows: [...normalized, { ...window, zIndex: normalized.length + 1 }],
        focusedWindowId: id,
      };
    });
    return id;
  },

  closeWindow: (id) => {
    soundManager.playSystemSound('window-close');
    set((state) => {
      const windows = normalizeZOrder(state.windows.filter((window) => window.id !== id));
      const focusedWindowId =
        state.focusedWindowId === id
          ? highestVisibleWindow(windows)?.id ?? null
          : state.focusedWindowId;
      return { windows, focusedWindowId };
    });
  },

  minimizeWindow: (id) => {
    soundManager.playSystemSound('window-minimize');
    set((state) => {
      const target = state.windows.find((window) => window.id === id);
      if (!target || target.isMinimized) return state;
      const windows = state.windows.map((window) =>
        window.id === id ? { ...window, isMinimized: true } : window,
      );
      const nextFocused = highestVisibleWindow(windows);
      return {
        windows,
        focusedWindowId: state.focusedWindowId === id ? nextFocused?.id ?? null : state.focusedWindowId,
      };
    });
  },

  maximizeWindow: (id) => {
    soundManager.playSystemSound('window-restore');
    set((state) => {
      const target = state.windows.find((window) => window.id === id);
      if (!target || target.isMinimized) return state;
      const next = target.isMaximized
        ? {
            ...target,
            ...clampWindowBounds(target.restoreBounds ?? nextCascadeBounds(0, state.viewport), state.viewport),
            isMaximized: false,
            autoMaximizedByMobile: false,
            restoreBounds: null,
          }
        : {
            ...target,
            ...maximizedBounds(state.viewport),
            isMaximized: true,
            autoMaximizedByMobile: false,
            restoreBounds: {
              x: target.x,
              y: target.y,
              width: target.width,
              height: target.height,
            },
          };
      return {
        windows: state.windows.map((window) => (window.id === id ? next : window)),
        focusedWindowId: id,
      };
    });
  },

  restoreWindow: (id) => {
    soundManager.playSystemSound('window-restore');
    set((state) => {
      const target = state.windows.find((window) => window.id === id);
      if (!target || !target.isMinimized) return state;
      return {
        windows: state.windows.map((window) =>
          window.id === id ? { ...window, isMinimized: false } : window,
        ),
        focusedWindowId: id,
      };
    });
  },

  focusWindow: (id) => {
    set((state) => {
      const target = state.windows.find((window) => window.id === id);
      // A hidden/minimized window cannot steal focus or clear the current focus.
      if (!target || target.isMinimized) return state;
      const topZ = Math.max(0, ...state.windows.map((window) => window.zIndex));
      if (state.focusedWindowId === id && target.zIndex === topZ) return state;
      const normalized = topZ > 10_000 ? normalizeZOrder(state.windows) : state.windows;
      const normalizedTarget = normalized.find((window) => window.id === id);
      const normalizedTop = Math.max(0, ...normalized.map((window) => window.zIndex));
      return {
        windows: normalized.map((window) =>
          window.id === id ? { ...window, zIndex: normalizedTop + 1 } : window,
        ),
        focusedWindowId: normalizedTarget ? id : state.focusedWindowId,
      };
    });
  },

  setViewport: (viewport) => {
    const safeViewport = {
      width: Math.max(0, viewport.width),
      height: Math.max(0, viewport.height),
    };
    set((state) => {
      const isMobile = safeViewport.width < MOBILE_BREAKPOINT;
      const windows = state.windows.map((window) => {
        if (isMobile) {
          if (!window.isMaximized) {
            const normalBounds = { x: window.x, y: window.y, width: window.width, height: window.height };
            return {
              ...window,
              ...maximizedBounds(safeViewport),
              isMaximized: true,
              autoMaximizedByMobile: true,
              restoreBounds: normalBounds,
            };
          }
          return { ...window, ...maximizedBounds(safeViewport) };
        } else {
          if (window.isMaximized && window.autoMaximizedByMobile && window.restoreBounds) {
            const restored = clampWindowBounds(window.restoreBounds, safeViewport);
            return {
              ...window,
              ...restored,
              isMaximized: false,
              autoMaximizedByMobile: false,
              restoreBounds: null,
            };
          }
          if (window.isMaximized) {
            return { ...window, ...maximizedBounds(safeViewport) };
          }
          // Re-clamp normal windows against usable viewport bounds (reserving the taskbar).
          return { ...window, ...clampWindowBounds(window, safeViewport) };
        }
      });
      return { viewport: safeViewport, windows };
    });
  },

  commitWindowBounds: (id, bounds) => {
    set((state) => ({
      windows: state.windows.map((window) =>
        window.id === id && !window.isMaximized && !window.isMinimized
          ? { ...window, ...clampWindowBounds(bounds, state.viewport) }
          : window,
      ),
    }));
  },
}));

// Exported for deterministic tests and controlled test teardown only.
export function resetWindowIdSequence(): void {
  nextWindowId = 1;
}
