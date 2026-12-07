// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundManager, playSystemSound, AUTHENTIC_SOUND_MAP, FALLBACK_SOUND_MAP } from './soundManager';
import { PinballAudio } from '../shell/apps/pinball/PinballAudio';
import type { SoundSettings } from './soundManager';
import { SYNTHESIZERS } from './soundSynthesis';
import type { SystemSoundId } from './soundSynthesis';
import { getProfileItem, setProfileItem } from '../os/profiles/profileStorage';

describe('SoundManager', () => {
  beforeEach(() => {
    soundManager.__resetForTesting();
    vi.clearAllMocks();
  });

  it('initializes with default sound settings (windows-original authentic)', () => {
    const settings = soundManager.getSettings();
    expect(settings.volume).toBe(0.75);
    expect(settings.isMuted).toBe(false);
    expect(settings.soundEnabled).toBe(true);
    expect(settings.scheme).toBe('windows-original');
  });

  it('allows master volume adjustment within [0.0, 1.0]', () => {
    soundManager.setMasterVolume(0.5);
    expect(soundManager.getSettings().volume).toBe(0.5);

    // Clamps out of range values
    soundManager.setMasterVolume(1.5);
    expect(soundManager.getSettings().volume).toBe(1.0);

    soundManager.setMasterVolume(-0.2);
    expect(soundManager.getSettings().volume).toBe(0.0);
  });

  it('toggles and sets mute correctly', () => {
    expect(soundManager.getSettings().isMuted).toBe(false);
    soundManager.setMuted(true);
    expect(soundManager.getSettings().isMuted).toBe(true);
    soundManager.toggleMute();
    expect(soundManager.getSettings().isMuted).toBe(false);
  });

  it('switches sound schemes between windows-original, xp-synthesized, and no-sounds', () => {
    soundManager.setSoundScheme('no-sounds');
    expect(soundManager.getSettings().scheme).toBe('no-sounds');

    soundManager.setSoundScheme('xp-synthesized');
    expect(soundManager.getSettings().scheme).toBe('xp-synthesized');

    soundManager.setSoundScheme('windows-original');
    expect(soundManager.getSettings().scheme).toBe('windows-original');
  });

  it('notifies subscribers upon settings change', () => {
    const listener = vi.fn();
    const unsubscribe = soundManager.subscribe(listener);

    // Listener is called immediately upon subscribing
    expect(listener).toHaveBeenCalledTimes(1);

    soundManager.setMasterVolume(0.9);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls[1]![0].volume).toBe(0.9);

    unsubscribe();
    soundManager.setMasterVolume(0.4);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('persists and restores profile-isolated sound preferences', () => {
    // Set settings for Josiah profile
    soundManager.initProfile('josiah');
    soundManager.setMasterVolume(0.42);
    soundManager.setSoundScheme('no-sounds');

    // Verify stored in profileStorage
    const storedJosiah = getProfileItem<Partial<SoundSettings>>('josiah', 'sound_settings', { volume: 0 });
    expect(storedJosiah.volume).toBe(0.42);
    expect(storedJosiah.scheme).toBe('no-sounds');

    // Switch to Guest profile — Guest should have independent default settings
    soundManager.initProfile('guest');
    expect(soundManager.getSettings().volume).toBe(0.75);
    expect(soundManager.getSettings().scheme).toBe('windows-original');

    // Switch back to Josiah profile — settings restored
    soundManager.initProfile('josiah');
    expect(soundManager.getSettings().volume).toBe(0.42);
    expect(soundManager.getSettings().scheme).toBe('no-sounds');
  });

  it('suppresses audio playback when muted, disabled, or scheme is no-sounds', () => {
    soundManager.setSoundScheme('xp-synthesized');
    const synthSpy = vi.spyOn(SYNTHESIZERS, 'logon');

    // Setup mock AudioContext
    const mockResume = vi.fn().mockResolvedValue(undefined);
    const mockCreateGain = vi.fn().mockReturnValue({
      gain: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
    });
    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = mockResume;
      createGain = mockCreateGain;
    };

    // 1. Suppressed when isMuted = true
    soundManager.setMuted(true);
    soundManager.playSystemSound('logon');
    expect(synthSpy).not.toHaveBeenCalled();

    // 2. Suppressed when soundEnabled = false
    soundManager.setMuted(false);
    soundManager.setSoundEnabled(false);
    soundManager.playSystemSound('logon');
    expect(synthSpy).not.toHaveBeenCalled();

    // 3. Suppressed when scheme = 'no-sounds'
    soundManager.setSoundEnabled(true);
    soundManager.setSoundScheme('no-sounds');
    soundManager.playSystemSound('logon');
    expect(synthSpy).not.toHaveBeenCalled();
  });

  it('debounces rapid duplicate triggers of the same sound to prevent echo', () => {
    soundManager.setSoundScheme('xp-synthesized');
    const synthSpy = vi.spyOn(SYNTHESIZERS, 'click');

    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createGain = vi.fn().mockReturnValue({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      });
      createOscillator = vi.fn().mockReturnValue({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      });
    };

    // Play once
    playSystemSound('click');
    expect(synthSpy).toHaveBeenCalledTimes(1);

    // Play immediately again (within debounce window) -> debounced
    playSystemSound('click');
    expect(synthSpy).toHaveBeenCalledTimes(1);
  });

  it('does not suppress different legitimate sounds triggered within the same interval', () => {
    soundManager.setSoundScheme('xp-synthesized');
    const clickSpy = vi.spyOn(SYNTHESIZERS, 'click');
    const openSpy = vi.spyOn(SYNTHESIZERS, 'window-open');

    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createGain = vi.fn().mockReturnValue({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      });
      createOscillator = vi.fn().mockReturnValue({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      });
    };

    // Trigger two distinct sound IDs in rapid succession
    playSystemSound('click');
    playSystemSound('window-open');

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  it('handles missing AudioContext or headless environment without throwing', () => {
    // Delete AudioContext to simulate headless or unsupported browser
    // @ts-expect-error test override
    delete window.AudioContext;

    expect(() => {
      soundManager.unlockAudio();
      soundManager.playSystemSound('window-open');
    }).not.toThrow();
  });

  it('does not fall back to synthesized audio when authentic file is missing', async () => {
    soundManager.setSoundScheme('windows-original');
    const synthLogonSpy = vi.spyOn(SYNTHESIZERS, 'logon');

    // Simulate fetch 404 for authentic sound file
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    } as Response);

    await soundManager.loadAuthenticSound('Windows XP Logon Sound.wav');
    expect(soundManager.isSoundFileAvailable('Windows XP Logon Sound.wav')).toBe(false);

    // Play sound under windows-original scheme
    soundManager.playSystemSound('logon');

    // Synthesizer must NOT be called (no silent fallback to synthesis under authentic scheme)
    expect(synthLogonSpy).not.toHaveBeenCalled();
  });

  it('caches missing authentic audio status without firing repeated 404 fetches', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      headers: new Headers(),
    } as unknown as Response);
    global.fetch = fetchMock;

    await soundManager.loadAuthenticSound('Windows XP Menu Command.wav');
    await soundManager.loadAuthenticSound('Windows XP Menu Command.wav');

    expect(soundManager.isSoundFileAvailable('Windows XP Menu Command.wav')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('resolves playSystemSoundWithCompletion without hanging when AudioContext.resume remains pending', async () => {
    soundManager.setSoundScheme('windows-original');
    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      resume = vi.fn(() => new Promise<void>(() => {}));
      createGain = vi.fn().mockReturnValue({
        gain: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      });
    };
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      headers: new Headers(),
    } as unknown as Response);

    const start = Date.now();
    await soundManager.playSystemSoundWithCompletion('logoff');
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('skips /sounds/authentic/*.wav 404 probes in production mode, plays bundled fallback WAVs, and caches repeated playback', async () => {
    soundManager.__setAuthenticProbeEnabledForTesting(false);
    soundManager.setSoundScheme('windows-original');

    const startSpy = vi.fn();
    const decodeSpy = vi.fn().mockResolvedValue({ duration: 0.25 } as AudioBuffer);
    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createGain = vi.fn().mockReturnValue({
        gain: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      });
      createBufferSource = vi.fn().mockReturnValue({
        buffer: null,
        connect: vi.fn(),
        start: startSpy,
        onended: null,
      });
      decodeAudioData = decodeSpy;
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'audio/wav' }),
      arrayBuffer: async () => new ArrayBuffer(16),
    } as unknown as Response);
    global.fetch = fetchMock;

    // Preload in public/production mode must never probe /sounds/authentic/
    soundManager.unlockAudio();
    soundManager.preloadCoreSounds();
    await new Promise((r) => setTimeout(r, 15));

    const calledUrlsAfterPreload = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calledUrlsAfterPreload.some((u) => u.includes('/sounds/authentic/'))).toBe(false);
    expect(calledUrlsAfterPreload).toContain('/sounds/logon.wav');
    expect(calledUrlsAfterPreload).toContain('/sounds/logoff.wav');
    expect(soundManager.isAuthenticSchemeAvailable()).toBe(false);

    // Repeated sound playback for bundled click.wav fetches only once and replays cached AudioBuffer
    soundManager.playSystemSound('click');
    await new Promise((r) => setTimeout(r, 15));
    expect(startSpy).toHaveBeenCalledTimes(1);

    const clickFetchCountAfterFirst = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/sounds/click.wav')).length;
    expect(clickFetchCountAfterFirst).toBe(1);

    // Wait past 45ms debounce and replay click
    await new Promise((r) => setTimeout(r, 60));
    soundManager.playSystemSound('click');
    expect(startSpy).toHaveBeenCalledTimes(2);
    const clickFetchCountAfterRepeat = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/sounds/click.wav')).length;
    expect(clickFetchCountAfterRepeat).toBe(1);
    expect(calledUrlsAfterPreload.some((u) => u.includes('/sounds/authentic/'))).toBe(false);
  });

  it('resumes suspended AudioContext on user interaction and tab visibility return for SoundManager and PinballAudio', async () => {
    soundManager.__setAuthenticProbeEnabledForTesting(false);
    soundManager.setSoundScheme('windows-original');

    let ctxState: 'suspended' | 'running' = 'suspended';
    const startSpy = vi.fn();
    const resumeSpy = vi.fn(async () => {
      ctxState = 'running';
    });

    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      get state() {
        return ctxState;
      }
      currentTime = 0;
      destination = {};
      resume = resumeSpy;
      createGain = vi.fn().mockReturnValue({
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      });
      createOscillator = vi.fn().mockReturnValue({
        type: 'triangle',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: startSpy,
        stop: vi.fn(),
      });
      createBufferSource = vi.fn().mockReturnValue({
        buffer: null,
        connect: vi.fn(),
        start: startSpy,
        onended: null,
      });
      decodeAudioData = vi.fn().mockResolvedValue({ duration: 0.2 } as AudioBuffer);
      close = vi.fn().mockResolvedValue(undefined);
    };

    // AudioContext is lazily created on first interaction / unlock
    expect(soundManager.getAudioContextState()).toBe('none');
    expect(soundManager.unlockAudio()).toBe(true);
    expect(resumeSpy).toHaveBeenCalled();

    // Simulate tab going hidden then visible while suspended
    ctxState = 'suspended';
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    const callsBeforeVisible = resumeSpy.mock.calls.length;

    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(resumeSpy.mock.calls.length).toBeGreaterThan(callsBeforeVisible);

    // PinballAudio resumes cleanly on visibility return & plays flipper sound cleanly
    const pinballAudio = new PinballAudio();
    ctxState = 'suspended';
    pinballAudio.unlock();
    pinballAudio.play({ type: 'flipper', side: 'left' });
    await new Promise((r) => setTimeout(r, 15));
    expect(startSpy).toHaveBeenCalled();

    ctxState = 'suspended';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ctxState).toBe('running');
    pinballAudio.dispose();
  });

  it('covers all 30 SystemSoundId values in FALLBACK_SOUND_MAP and SYNTHESIZERS, and enforces volume/mute gain', async () => {
    soundManager.__setAuthenticProbeEnabledForTesting(false);
    soundManager.setSoundScheme('windows-original');

    const gainSetSpy = vi.fn();
    const startSpy = vi.fn();
    const decodeSpy = vi.fn().mockResolvedValue({ duration: 0.15 } as AudioBuffer);
    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createGain = vi.fn().mockReturnValue({
        gain: { setValueAtTime: gainSetSpy },
        connect: vi.fn(),
      });
      createBufferSource = vi.fn().mockReturnValue({
        buffer: null,
        connect: vi.fn(),
        start: startSpy,
        onended: null,
      });
      decodeAudioData = decodeSpy;
      close = vi.fn().mockResolvedValue(undefined);
    };

    const bundledFiles = new Set([
      'beep.wav',
      'chord.wav',
      'click.wav',
      'ding.wav',
      'logoff.wav',
      'logon.wav',
      'menu-close.wav',
      'menu-navigate.wav',
      'menu-open.wav',
      'notify.wav',
      'question.wav',
      'recycle.wav',
      'shutdown.wav',
      'window-close.wav',
      'window-minimize.wav',
      'window-open.wav',
      'window-restore.wav',
    ]);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'audio/wav' }),
      arrayBuffer: async () => new ArrayBuffer(16),
    } as unknown as Response);
    global.fetch = fetchMock;

    const allIds = Object.keys(SYNTHESIZERS) as SystemSoundId[];
    expect(allIds.length).toBe(30);

    for (const id of allIds) {
      const fb = FALLBACK_SOUND_MAP[id];
      expect(fb, `Missing FALLBACK_SOUND_MAP entry for ${id}`).toBeDefined();
      expect(bundledFiles.has(fb!), `Unexpected fallback asset ${fb} for ${id}`).toBe(true);
      soundManager.playSystemSound(id);
    }

    await new Promise((r) => setTimeout(r, 40));
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('/sounds/authentic/'))).toBe(false);
    expect(startSpy).toHaveBeenCalledTimes(30);

    // Master volume and mute update GainNode target value cleanly
    soundManager.setMasterVolume(0.35);
    expect(gainSetSpy).toHaveBeenLastCalledWith(0.35, 0);
    soundManager.setMuted(true);
    expect(gainSetSpy).toHaveBeenLastCalledWith(0, 0);
    soundManager.setMuted(false);
    expect(gainSetSpy).toHaveBeenLastCalledWith(0.35, 0);
  });

  it('negative-caches decodeAudioData failures cleanly without repeated fetches or unhandled rejections, and detaches listeners on dispose()', async () => {
    soundManager.__setAuthenticProbeEnabledForTesting(false);
    soundManager.setSoundScheme('windows-original');

    const removeWindowSpy = vi.spyOn(window, 'removeEventListener');
    const removeDocSpy = vi.spyOn(document, 'removeEventListener');

    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createGain = vi.fn().mockReturnValue({
        gain: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      });
      decodeAudioData = vi.fn().mockRejectedValue(new Error('EncodingError: corrupt WAV'));
      close = vi.fn().mockResolvedValue(undefined);
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'audio/wav' }),
      arrayBuffer: async () => new ArrayBuffer(8),
    } as unknown as Response);
    global.fetch = fetchMock;

    soundManager.ensureGestureUnlockListeners();
    soundManager.unlockAudio();

    const first = await soundManager.loadAuthenticSound('beep.wav');
    const second = await soundManager.loadAuthenticSound('beep.wav');
    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(soundManager.isSoundFileAvailable('beep.wav')).toBe(false);
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('beep.wav')).length).toBe(1);

    await expect(soundManager.playSystemSoundWithCompletion('beep')).resolves.toBeUndefined();

    soundManager.dispose();
    expect(removeDocSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(removeWindowSpy).toHaveBeenCalledWith('pointerdown', expect.any(Function), true);
    expect(removeWindowSpy).toHaveBeenCalledWith('keydown', expect.any(Function), true);
    expect(removeWindowSpy).toHaveBeenCalledWith('touchend', expect.any(Function), true);
  });

  it('handles iOS-style interrupted AudioContext recovery and PinballAudio mute/volume guards cleanly', async () => {
    soundManager.__setAuthenticProbeEnabledForTesting(false);
    soundManager.setSoundScheme('windows-original');

    let ctxState: 'suspended' | 'interrupted' | 'running' = 'running';
    const startSpy = vi.fn();
    const resumeSpy = vi.fn(async () => {
      ctxState = 'running';
    });

    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      get state() {
        return ctxState;
      }
      currentTime = 0;
      destination = {};
      resume = resumeSpy;
      createGain = vi.fn().mockReturnValue({
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      });
      createOscillator = vi.fn().mockReturnValue({
        type: 'triangle',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: startSpy,
        stop: vi.fn(),
      });
      createBufferSource = vi.fn().mockReturnValue({
        buffer: null,
        connect: vi.fn(),
        start: startSpy,
        onended: null,
      });
      decodeAudioData = vi.fn().mockResolvedValue({ duration: 0.1 } as AudioBuffer);
      close = vi.fn().mockResolvedValue(undefined);
    };

    soundManager.unlockAudio();
    const pinballAudio = new PinballAudio();
    pinballAudio.unlock();

    // Respect global mute cleanly
    soundManager.setMuted(true);
    pinballAudio.play({ type: 'bumper', pitchIndex: 0 });
    expect(startSpy).not.toHaveBeenCalled();

    soundManager.setMuted(false);
    soundManager.setMasterVolume(0.6);

    // Simulate OS interruption (e.g. iOS Safari screen lock / phone call)
    ctxState = 'interrupted';
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));

    // Returning to foreground triggers resume + gesture listener recovery
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ctxState).toBe('running');

    // PinballAudio resumes cleanly from interrupted on play
    ctxState = 'interrupted';
    pinballAudio.play({ type: 'launch', charge: 0.9 });
    await new Promise((r) => setTimeout(r, 15));
    expect(ctxState).toBe('running');
    expect(startSpy).toHaveBeenCalled();

    pinballAudio.dispose();
  });
});
