import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { WindowContext } from '../../../os/Window';
import { PinballAudio } from './PinballAudio';
import { PinballGame, TABLE_HEIGHT } from './PinballGame';
import { RENDER_CANVAS_WIDTH, renderPinballScene } from './PinballRenderer';
import { SpaceCadetPanelArt } from './SpaceCadetPanelArt';
import type { FlipperSide, PinballHudSnapshot } from './types';
import './PinballApp.css';

function usePageVisible(): boolean {
  const [visible, setVisible] = useState<boolean>(() =>
    typeof document !== 'undefined' ? !document.hidden : true,
  );

  useEffect(() => {
    const onVisibilityChange = (): void => {
      setVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  return visible;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export function PinballApp() {
  const windowCtx = useContext(WindowContext);
  const isFocused = windowCtx?.isFocused ?? true;
  const isMinimized = windowCtx?.isMinimized ?? false;
  const pageVisible = usePageVisible();
  const active = isFocused && !isMinimized && pageVisible;

  const audioRef = useRef<PinballAudio | null>(null);
  if (!audioRef.current) {
    audioRef.current = new PinballAudio();
  }

  const gameRef = useRef<PinballGame | null>(null);
  if (!gameRef.current) {
    gameRef.current = new PinballGame({
      onSound: (evt) => audioRef.current?.play(evt),
    });
  }

  const [hud, setHud] = useState<PinballHudSnapshot>(() => gameRef.current!.getHudSnapshot());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [confirmRestart, setConfirmRestart] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasPxSizeRef = useRef<{ width: number; height: number }>({
    width: RENDER_CANVAS_WIDTH,
    height: TABLE_HEIGHT,
  });

  const leftPointersRef = useRef<Set<number>>(new Set());
  const rightPointersRef = useRef<Set<number>>(new Set());
  const launchPointersRef = useRef<Set<number>>(new Set());
  const canvasMouseLeftRef = useRef<boolean>(false);
  const canvasMouseRightRef = useRef<boolean>(false);
  const pausedByRestartModalRef = useRef<boolean>(false);
  const pausedByHelpModalRef = useRef<boolean>(false);
  const leftKeysRef = useRef<Set<string>>(new Set());
  const rightKeysRef = useRef<Set<string>>(new Set());
  const lastHudSyncRef = useRef<number>(0);

  const syncHudNow = useCallback((): void => {
    setHud(gameRef.current!.getHudSnapshot());
  }, []);

  const drawNow = useCallback((): void => {
    const canvas = canvasRef.current;
    const game = gameRef.current;
    if (!canvas || !game) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvasPxSizeRef.current;
    if (width <= 0 || height <= 0) return;
    renderPinballScene(ctx, game, width, height);
  }, []);

  const syncFlipperInputState = useCallback((): void => {
    const game = gameRef.current;
    if (!game) return;
    const leftActive =
      leftPointersRef.current.size > 0 ||
      leftKeysRef.current.size > 0 ||
      canvasMouseLeftRef.current;
    const rightActive =
      rightPointersRef.current.size > 0 ||
      rightKeysRef.current.size > 0 ||
      canvasMouseRightRef.current;
    game.setFlipperPressed('left', leftActive);
    game.setFlipperPressed('right', rightActive);
    syncHudNow();
  }, [syncHudNow]);

  const releaseAllInputs = useCallback((): void => {
    leftPointersRef.current.clear();
    rightPointersRef.current.clear();
    launchPointersRef.current.clear();
    canvasMouseLeftRef.current = false;
    canvasMouseRightRef.current = false;
    leftKeysRef.current.clear();
    rightKeysRef.current.clear();
    gameRef.current?.releaseAllControls();
  }, []);

  // Size canvas sharply for active stage dimensions + devicePixelRatio
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const updateCanvasSize = (): void => {
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const scale = Math.min(rect.width / RENDER_CANVAS_WIDTH, rect.height / TABLE_HEIGHT);
      const cssWidth = Math.max(120, Math.floor(RENDER_CANVAS_WIDTH * scale));
      const cssHeight = Math.max(194, Math.floor(TABLE_HEIGHT * scale));
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
      const backingWidth = Math.max(1, Math.round(cssWidth * dpr));
      const backingHeight = Math.max(1, Math.round(cssHeight * dpr));

      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
        canvas.width = backingWidth;
        canvas.height = backingHeight;
      }
      canvasPxSizeRef.current = { width: backingWidth, height: backingHeight };
      drawNow();
    };

    updateCanvasSize();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => updateCanvasSize());
    observer.observe(stage);
    return () => observer.disconnect();
  }, [drawNow]);

  // Pause safely and release stuck controls when window blurs, minimizes, or tab hides
  useEffect(() => {
    if (!active) {
      releaseAllInputs();
      const game = gameRef.current;
      if (game && (game.phase === 'playing' || game.phase === 'launching')) {
        game.pause();
        syncHudNow();
        drawNow();
      }
    }
  }, [active, drawNow, releaseAllInputs, syncHudNow]);

  // Dispose audio context cleanly on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      releaseAllInputs();
      audio?.dispose();
    };
  }, [releaseAllInputs]);

  // Main requestAnimationFrame simulation & render loop
  useEffect(() => {
    const game = gameRef.current;
    if (!game) return;

    drawNow();
    if (!active || showHelp || confirmRestart) {
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const frame = (now: number): void => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const prevPhase = game.phase;
      const prevScore = game.score;
      const prevBalls = game.ballsRemaining;
      const prevMult = game.multiplier;
      const prevMission = game.missionIndex;
      const prevProgress = game.missionProgress;

      game.update(dt);
      drawNow();

      const criticalChanged =
        game.phase !== prevPhase ||
        game.score !== prevScore ||
        game.ballsRemaining !== prevBalls ||
        game.multiplier !== prevMult ||
        game.missionIndex !== prevMission ||
        game.missionProgress !== prevProgress;

      if (criticalChanged || now - lastHudSyncRef.current > 80) {
        lastHudSyncRef.current = now;
        setHud(game.getHudSnapshot());
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [active, confirmRestart, drawNow, showHelp]);

  const handleStartOrNewGame = useCallback((): void => {
    audioRef.current?.unlock();
    pausedByRestartModalRef.current = false;
    pausedByHelpModalRef.current = false;
    setConfirmRestart(false);
    setShowHelp(false);
    releaseAllInputs();
    gameRef.current?.startNewGame();
    syncHudNow();
    drawNow();
  }, [drawNow, releaseAllInputs, syncHudNow]);

  const handleCloseConfirmRestart = useCallback((): void => {
    const shouldResume = pausedByRestartModalRef.current;
    pausedByRestartModalRef.current = false;
    setConfirmRestart(false);
    if (shouldResume) {
      gameRef.current?.resume();
      syncHudNow();
      drawNow();
    }
  }, [drawNow, syncHudNow]);

  const handleRequestRestart = useCallback((): void => {
    const game = gameRef.current;
    if (!game) return;
    if (game.phase === 'ready' || game.phase === 'game-over') {
      handleStartOrNewGame();
      return;
    }
    if (game.phase === 'playing' || game.phase === 'launching' || game.phase === 'ball-lost') {
      pausedByRestartModalRef.current = true;
      game.pause();
    } else {
      pausedByRestartModalRef.current = false;
    }
    releaseAllInputs();
    setConfirmRestart(true);
    syncHudNow();
    drawNow();
  }, [drawNow, handleStartOrNewGame, releaseAllInputs, syncHudNow]);

  const handleTogglePause = useCallback((): void => {
    const game = gameRef.current;
    if (!game) return;
    audioRef.current?.unlock();
    pausedByRestartModalRef.current = false;
    pausedByHelpModalRef.current = false;
    releaseAllInputs();
    game.togglePause();
    syncHudNow();
    drawNow();
  }, [drawNow, releaseAllInputs, syncHudNow]);

  const handleToggleSound = useCallback((): void => {
    setSoundEnabled((prev) => {
      const next = !prev;
      audioRef.current?.setEnabled(next);
      if (next) audioRef.current?.unlock();
      return next;
    });
  }, []);

  const handleCloseHelp = useCallback((): void => {
    const shouldResume = pausedByHelpModalRef.current;
    pausedByHelpModalRef.current = false;
    setShowHelp(false);
    if (shouldResume) {
      gameRef.current?.resume();
      syncHudNow();
      drawNow();
    }
  }, [drawNow, syncHudNow]);

  const handleToggleHelp = useCallback((): void => {
    const game = gameRef.current;
    if (showHelp) {
      handleCloseHelp();
      return;
    }
    if (game && (game.phase === 'playing' || game.phase === 'launching')) {
      pausedByHelpModalRef.current = true;
      game.pause();
      releaseAllInputs();
      syncHudNow();
      drawNow();
    } else {
      pausedByHelpModalRef.current = false;
    }
    setShowHelp(true);
  }, [drawNow, handleCloseHelp, releaseAllInputs, showHelp, syncHudNow]);

  // Global keyboard bindings strictly scoped to active focused window
  useEffect(() => {
    if (!active) return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableElement(e.target)) return;
      const game = gameRef.current;
      if (!game) return;

      const lower = e.key.toLowerCase();

      if (e.key === 'Escape') {
        if (confirmRestart) {
          e.preventDefault();
          handleCloseConfirmRestart();
          return;
        }
        if (showHelp) {
          e.preventDefault();
          handleCloseHelp();
          return;
        }
      }

      if (showHelp || confirmRestart) return;

      if (e.key === 'ArrowLeft' || lower === 'a' || lower === 'z') {
        e.preventDefault();
        audioRef.current?.unlock();
        if (!leftKeysRef.current.has(lower)) {
          leftKeysRef.current.add(lower);
          syncFlipperInputState();
        }
        return;
      }

      if (e.key === 'ArrowRight' || lower === 'd' || e.key === '/') {
        e.preventDefault();
        audioRef.current?.unlock();
        if (!rightKeysRef.current.has(lower)) {
          rightKeysRef.current.add(lower);
          syncFlipperInputState();
        }
        return;
      }

      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        audioRef.current?.unlock();
        if (game.phase === 'ready' || game.phase === 'game-over') {
          game.startNewGame();
          game.setPlungerHeld(true);
        } else if (game.phase === 'launching') {
          game.setPlungerHeld(true);
        }
        syncHudNow();
        drawNow();
        return;
      }

      if (lower === 'p' || e.key === 'Escape') {
        e.preventDefault();
        if (!e.repeat) {
          handleTogglePause();
        }
        return;
      }

      if (lower === 'r' && !e.repeat) {
        e.preventDefault();
        handleRequestRestart();
      }
    };

    const handleKeyUp = (e: KeyboardEvent): void => {
      const lower = e.key.toLowerCase();
      const game = gameRef.current;
      if (!game) return;

      if (e.key === 'ArrowLeft' || lower === 'a' || lower === 'z') {
        leftKeysRef.current.delete(lower);
        syncFlipperInputState();
        return;
      }

      if (e.key === 'ArrowRight' || lower === 'd' || e.key === '/') {
        rightKeysRef.current.delete(lower);
        syncFlipperInputState();
        return;
      }

      if (e.key === ' ' || e.code === 'Space') {
        if (game.phase === 'launching') {
          game.setPlungerHeld(false);
          syncHudNow();
          drawNow();
        }
      }
    };

    const handleWindowBlur = (): void => {
      releaseAllInputs();
      const game = gameRef.current;
      if (game && (game.phase === 'playing' || game.phase === 'launching')) {
        game.pause();
      }
      syncHudNow();
      drawNow();
    };

    const handleWindowPointerCancel = (): void => {
      releaseAllInputs();
      syncHudNow();
      drawNow();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('pointercancel', handleWindowPointerCancel);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('pointercancel', handleWindowPointerCancel);
    };
  }, [
    active,
    confirmRestart,
    drawNow,
    handleCloseConfirmRestart,
    handleCloseHelp,
    handleRequestRestart,
    handleTogglePause,
    releaseAllInputs,
    showHelp,
    syncFlipperInputState,
    syncHudNow,
  ]);

  const onFlipperPointerDown =
    (side: FlipperSide) =>
    (e: ReactPointerEvent<HTMLButtonElement>): void => {
      e.preventDefault();
      audioRef.current?.unlock();
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic events
      }
      const set = side === 'left' ? leftPointersRef.current : rightPointersRef.current;
      set.add(e.pointerId);
      syncFlipperInputState();
    };

  const onFlipperPointerEnd =
    (side: FlipperSide) =>
    (e: ReactPointerEvent<HTMLButtonElement>): void => {
      const set = side === 'left' ? leftPointersRef.current : rightPointersRef.current;
      if (set.delete(e.pointerId)) {
        syncFlipperInputState();
      }
    };

  const onCenterActionPointerDown = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    e.preventDefault();
    audioRef.current?.unlock();
    const game = gameRef.current;
    if (!game) return;

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    if (game.phase === 'ready' || game.phase === 'game-over') {
      launchPointersRef.current.add(e.pointerId);
      game.startNewGame();
      game.setPlungerHeld(true);
      syncHudNow();
      drawNow();
      return;
    }

    if (game.phase === 'launching') {
      launchPointersRef.current.add(e.pointerId);
      game.setPlungerHeld(true);
      syncHudNow();
      drawNow();
      return;
    }

    if (game.phase === 'playing' || game.phase === 'paused') {
      handleTogglePause();
    }
  };

  const onCenterActionPointerEnd = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    if (!launchPointersRef.current.delete(e.pointerId)) return;
    const game = gameRef.current;
    if (game && game.phase === 'launching' && launchPointersRef.current.size === 0) {
      game.setPlungerHeld(false);
      syncHudNow();
      drawNow();
    }
  };

  const syncCanvasMouseButtons = useCallback(
    (buttonsMask: number): void => {
      canvasMouseLeftRef.current = (buttonsMask & 1) !== 0;
      canvasMouseRightRef.current = (buttonsMask & 2) !== 0;
      syncFlipperInputState();
    },
    [syncFlipperInputState],
  );

  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (e.button === 1) return;
    audioRef.current?.unlock();
    e.currentTarget.focus({ preventScroll: true });
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
    const game = gameRef.current;
    if (!game || (game.phase !== 'launching' && game.phase !== 'playing')) {
      return;
    }
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') {
      const curMask = (canvasMouseLeftRef.current ? 1 : 0) | (canvasMouseRightRef.current ? 2 : 0);
      const nextMask =
        e.buttons !== 0
          ? e.buttons
          : curMask | (e.button === 2 ? 2 : e.button === 0 ? 1 : 0);
      syncCanvasMouseButtons(nextMask);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const isRightHalf = rect.width > 0 && e.clientX - rect.left >= rect.width / 2;
    const set = isRightHalf ? rightPointersRef.current : leftPointersRef.current;
    set.add(e.pointerId);
    syncFlipperInputState();
  };

  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') {
      if (canvasMouseLeftRef.current || canvasMouseRightRef.current || (e.buttons & 3) !== 0) {
        syncCanvasMouseButtons(e.buttons);
      }
    }
  };

  const onCanvasPointerEnd = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') {
      if (e.type === 'pointercancel' || e.type === 'lostpointercapture') {
        syncCanvasMouseButtons(0);
      } else {
        const curMask = (canvasMouseLeftRef.current ? 1 : 0) | (canvasMouseRightRef.current ? 2 : 0);
        const nextMask =
          e.buttons !== 0
            ? e.buttons & 3
            : curMask & ~(e.button === 0 ? 1 : e.button === 2 ? 2 : 3);
        syncCanvasMouseButtons(nextMask);
      }
      return;
    }
    const changedL = leftPointersRef.current.delete(e.pointerId);
    const changedR = rightPointersRef.current.delete(e.pointerId);
    if (changedL || changedR) {
      syncFlipperInputState();
    }
  };

  const onCanvasMouseDown = (e: ReactMouseEvent<HTMLCanvasElement>): void => {
    if (e.button === 1) return;
    const game = gameRef.current;
    if (!game || (game.phase !== 'launching' && game.phase !== 'playing')) {
      return;
    }
    if (e.buttons !== 0) {
      syncCanvasMouseButtons(e.buttons);
    } else if (e.button === 0 || e.button === 2) {
      const curMask = (canvasMouseLeftRef.current ? 1 : 0) | (canvasMouseRightRef.current ? 2 : 0);
      syncCanvasMouseButtons(curMask | (e.button === 2 ? 2 : 1));
    }
  };

  const onCanvasMouseUp = (e: ReactMouseEvent<HTMLCanvasElement>): void => {
    if (e.button === 1) return;
    if (e.buttons !== 0) {
      syncCanvasMouseButtons(e.buttons);
    } else {
      const curMask = (canvasMouseLeftRef.current ? 1 : 0) | (canvasMouseRightRef.current ? 2 : 0);
      syncCanvasMouseButtons(curMask & ~(e.button === 0 ? 1 : e.button === 2 ? 2 : 3));
    }
  };

  const onPlayfieldContextMenu = (e: ReactMouseEvent<HTMLElement>): void => {
    e.preventDefault();
  };

  const canPause = hud.phase === 'playing' || hud.phase === 'paused' || hud.phase === 'launching';

  const centerDeckLabel =
    hud.phase === 'ready' || hud.phase === 'launching'
      ? 'LAUNCH'
      : hud.phase === 'game-over'
        ? 'PLAY AGAIN'
        : hud.phase === 'paused'
          ? 'RESUME'
          : 'PAUSE';

  return (
    <div
      className="pinball-app"
      data-phase={hud.phase}
      data-score={hud.score}
      data-highscore={hud.highScore}
      data-balls={hud.ballsRemaining}
      data-rank={hud.rankTitle}
      data-mission={hud.missionId}
    >
      {/* Classic thin Windows 95/XP Menu Strip matching Game | Options | Help */}
      <nav className="pinball-menu-strip" aria-label="Pinball Game Menu">
        <button
          type="button"
          className="pinball-tool-btn"
          onClick={handleTogglePause}
          disabled={!canPause}
        >
          {hud.phase === 'paused' ? 'Resume' : 'Pause'}
        </button>
        <button type="button" className="pinball-tool-btn" onClick={handleRequestRestart}>
          Restart
        </button>
        <button
          type="button"
          className="pinball-tool-btn"
          aria-pressed={soundEnabled}
          onClick={handleToggleSound}
        >
          {soundEnabled ? 'Sound On' : 'Sound Off'}
        </button>
        <button
          type="button"
          className="pinball-tool-btn"
          aria-pressed={showHelp}
          onClick={handleToggleHelp}
        >
          Help
        </button>
      </nav>

      {/* Left Main Area: Pure Black Cabinet Backdrop + Playfield Stage */}
      <div
        className="pinball-stage"
        ref={stageRef}
        onContextMenu={onPlayfieldContextMenu}
      >
        <canvas
          ref={canvasRef}
          className="pinball-canvas"
          tabIndex={0}
          aria-label="Windows XP Space Cadet Pinball playfield canvas"
          onPointerDown={onCanvasPointerDown}
          onPointerMove={onCanvasPointerMove}
          onPointerUp={onCanvasPointerEnd}
          onPointerCancel={onCanvasPointerEnd}
          onLostPointerCapture={onCanvasPointerEnd}
          onMouseDown={onCanvasMouseDown}
          onMouseUp={onCanvasMouseUp}
          onContextMenu={onPlayfieldContextMenu}
        />

        {hud.phase === 'ready' && !showHelp && !confirmRestart && (
          <div
            className="pinball-overlay pinball-overlay-ready"
            role="dialog"
            aria-label="Windows XP Pinball Start Screen"
          >
            <div className="pinball-ready-banner">
              <div className="pinball-ready-title">Windows XP Pinball</div>
              <div className="pinball-ready-hint">
                Press <strong>Space</strong> to launch · <strong>Z</strong> / <strong>/</strong> flippers
              </div>
              <button
                type="button"
                className="pinball-primary-btn"
                onClick={handleStartOrNewGame}
              >
                Start Game
              </button>
            </div>
          </div>
        )}

        {hud.phase === 'paused' && !showHelp && !confirmRestart && (
          <div className="pinball-overlay" role="dialog" aria-label="Game Paused">
            <div className="pinball-modal-card">
              <h2 className="pinball-modal-title">Game Paused</h2>
              <p className="pinball-modal-subtitle">
                Player 1 ({hud.rankTitle}) · {hud.score.toLocaleString('en-US')} pts
              </p>
              <div className="pinball-modal-actions">
                <button
                  type="button"
                  className="pinball-primary-btn"
                  onClick={handleTogglePause}
                >
                  Resume
                </button>
                <button
                  type="button"
                  className="pinball-secondary-btn"
                  onClick={handleRequestRestart}
                >
                  Restart
                </button>
              </div>
            </div>
          </div>
        )}

        {hud.phase === 'game-over' && !showHelp && !confirmRestart && (
          <div className="pinball-overlay" role="dialog" aria-label="Game Over">
            <div className="pinball-modal-card">
              <h2 className="pinball-modal-title">Game Over</h2>
              {hud.isNewHighScore && (
                <span className="pinball-new-record-badge">NEW HIGH SCORE!</span>
              )}
              <div className="pinball-modal-score">
                Final Score: {hud.score.toLocaleString('en-US')}
              </div>
              <p className="pinball-modal-subtitle">
                Rank: <strong>{hud.rankTitle}</strong> · Best: {hud.highScore.toLocaleString('en-US')}
              </p>
              <div className="pinball-modal-actions">
                <button
                  type="button"
                  className="pinball-primary-btn"
                  onClick={handleStartOrNewGame}
                >
                  Play Again
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmRestart && (
          <div className="pinball-overlay" role="dialog" aria-label="Confirm Restart">
            <div className="pinball-modal-card">
              <h2 className="pinball-modal-title">Restart Game?</h2>
              <p className="pinball-modal-subtitle">
                Your current score ({hud.score.toLocaleString('en-US')}) will reset for 3 fresh
                balls.
              </p>
              <div className="pinball-modal-actions">
                <button
                  type="button"
                  className="pinball-primary-btn"
                  onClick={handleStartOrNewGame}
                >
                  Yes, Restart
                </button>
                <button
                  type="button"
                  className="pinball-secondary-btn"
                  onClick={handleCloseConfirmRestart}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {showHelp && (
          <div className="pinball-overlay" role="dialog" aria-label="Pinball Controls and Scoring">
            <div className="pinball-modal-card">
              <h2 className="pinball-modal-title">Controls &amp; Scoring</h2>
              <div className="pinball-help-panel">
                <strong>Keyboard:</strong>
                <ul>
                  <li>Left Flipper: Z, A, or ArrowLeft</li>
                  <li>Right Flipper: /, D, or ArrowRight</li>
                  <li>Plunger: Hold &amp; release Space</li>
                  <li>Pause: P or Esc · Restart: R</li>
                </ul>
                <strong>Playfield Features:</strong>
                <ul>
                  <li>Shoot left purple ramp loop to feed left flipper</li>
                  <li>Hit top attack bumpers (100–150 pts) &amp; target banks</li>
                  <li>Complete top 3 lanes (+1x multiplier) &amp; missions</li>
                </ul>
              </div>
              <div className="pinball-modal-actions">
                <button
                  type="button"
                  className="pinball-primary-btn"
                  onClick={handleCloseHelp}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right Side: Classic Silver-Beveled Recessed Black Space Cadet Scoreboard */}
      <aside className="pinball-hud" aria-label="Space Cadet Scoreboard">
        {/* 1. Large Upper Space Cadet Artwork & BALL Box */}
        <SpaceCadetPanelArt
          ballNumber={hud.currentBallNumber}
          ballsRemaining={hud.ballsRemaining}
          totalBalls={hud.totalBalls}
        />

        {/* 2. Recessed Black Split Box: [ Player 1 ] | [ Score ] */}
        <div className="sc-score-row">
          <div className="sc-display-box sc-player-num" aria-hidden="true">
            1
          </div>
          <div className="sc-display-box sc-score-val">
            <span className="sr-only">Score </span>
            <span data-testid="pinball-score">{hud.score.toLocaleString('en-US')}</span>
          </div>
        </div>

        {/* 3. Recessed Black Player / Bonus / High Score Box */}
        <div className="sc-display-box sc-player-box">
          <div className="sc-pixel-line sc-pixel-lg">Player 1</div>
          <div className="sc-meta-row">
            <span>
              Best <strong data-testid="pinball-highscore">{hud.highScore.toLocaleString('en-US')}</strong>
            </span>
            <span>Mult {hud.multiplier}x</span>
          </div>
        </div>

        {/* 4. Recessed Black Lower Status & Mission Instructions Box */}
        <div className="sc-display-box sc-status-box" role="status" aria-live="polite">
          <div className="sc-pixel-line sc-pixel-msg">{hud.displayMessage}</div>
          <div className="sc-mission-sub">
            {hud.rankTitle} · {hud.missionTitle} ({hud.missionProgress}/{hud.missionTarget})
          </div>
        </div>
      </aside>

      {/* Bottom Slim Controls Bar */}
      <div
        className="pinball-controls-deck"
        aria-label="Touch Flipper and Plunger Controls"
        onContextMenu={onPlayfieldContextMenu}
      >
        <button
          type="button"
          className={`pinball-flipper-btn${hud.leftFlipperPressed ? ' pressed' : ''}`}
          data-flipper="left"
          aria-pressed={hud.leftFlipperPressed}
          onPointerDown={onFlipperPointerDown('left')}
          onPointerUp={onFlipperPointerEnd('left')}
          onPointerCancel={onFlipperPointerEnd('left')}
          onLostPointerCapture={onFlipperPointerEnd('left')}
        >
          ◀ Left Flipper
        </button>

        <button
          type="button"
          className={`pinball-launch-btn${hud.plungerCharge > 0 ? ' pressed' : ''}`}
          onPointerDown={onCenterActionPointerDown}
          onPointerUp={onCenterActionPointerEnd}
          onPointerCancel={onCenterActionPointerEnd}
          onLostPointerCapture={onCenterActionPointerEnd}
        >
          {centerDeckLabel}
        </button>

        <button
          type="button"
          className={`pinball-flipper-btn${hud.rightFlipperPressed ? ' pressed' : ''}`}
          data-flipper="right"
          aria-pressed={hud.rightFlipperPressed}
          onPointerDown={onFlipperPointerDown('right')}
          onPointerUp={onFlipperPointerEnd('right')}
          onPointerCancel={onFlipperPointerEnd('right')}
          onLostPointerCapture={onFlipperPointerEnd('right')}
        >
          Right Flipper ▶
        </button>
      </div>
    </div>
  );
}

export default PinballApp;
