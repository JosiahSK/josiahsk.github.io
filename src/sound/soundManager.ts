/**
 * Centralized Windows XP Sound Manager.
 *
 * Manages AudioContext lifecycle, master volume, muting, sound schemes,
 * profile-isolated settings, debounce prevention, optional local authentic WAV playback,
 * and zero-404 bundled fallback / Web Audio API synthesis.
 */

import type { Persona } from '../app/appState';
import { getProfileItem, setProfileItem } from '../os/profiles/profileStorage';
import { SYNTHESIZERS } from './soundSynthesis';
import type { SystemSoundId } from './soundSynthesis';

export type SoundSchemeId = 'windows-original' | 'xp-synthesized' | 'no-sounds' | 'windows-default';

export interface SoundSettings {
  volume: number; // 0.0 to 1.0
  isMuted: boolean;
  soundEnabled: boolean;
  scheme: SoundSchemeId;
}

export interface AudioPlaybackTelemetry {
  soundId: SystemSoundId;
  resolvedFile: string;
  bufferDuration: number;
  audioCtxState: string;
  playbackStartTime: number;
  onendedTime: number | null;
  resolutionReason: 'onended' | 'timeout' | 'immediate' | 'error';
  totalElapsedMs: number;
  requestCount: number;
}

const DEFAULT_SETTINGS: SoundSettings = {
  volume: 0.75,
  isMuted: false,
  soundEnabled: true,
  scheme: 'windows-original',
};

/**
 * Optional local-only Windows XP system sound mapping.
 * Never redistributed in public production builds.
 */
export const AUTHENTIC_SOUND_MAP: Partial<Record<SystemSoundId, string>> = {
  logon: 'Windows XP Logon Sound.wav',
  logoff: 'Windows XP Logoff Sound.wav',
  startup: 'Windows XP Startup.wav',
  shutdown: 'Windows XP Shutdown.wav',
  chord: 'Windows XP Critical Stop.wav',
  error: 'Windows XP Critical Stop.wav',
  'error-dialog': 'Windows XP Error.wav',
  ding: 'Windows XP Ding.wav',
  warning: 'Windows XP Exclamation.wav',
  exclamation: 'Windows XP Exclamation.wav',
  notify: 'Windows XP Notify.wav',
  information: 'Windows XP Notify.wav',
  balloon: 'Windows XP Balloon.wav',
  'default-sound': 'Windows XP Ding.wav',
  recycle: 'Windows XP Recycle.wav',
  'recycle-bin-empty': 'Windows XP Recycle.wav',
  'menu-command': 'Windows XP Menu Command.wav',
  click: 'Windows XP Menu Command.wav',
  'menu-navigate': 'Windows XP Start.wav',
  'window-minimize': 'Windows XP Minimize.wav',
  'window-restore': 'Windows XP Restore.wav',
  'window-maximize': 'Windows XP Restore.wav',
  beep: 'Windows XP Default.wav',
  'default-beep': 'Windows XP Default.wav',
};

/**
 * Bundled repo-owned procedural WAV assets shipped under public/sounds/.
 */
export const FALLBACK_SOUND_MAP: Partial<Record<SystemSoundId, string>> = {
  logon: 'logon.wav',
  logoff: 'logoff.wav',
  startup: 'logon.wav',
  shutdown: 'shutdown.wav',
  beep: 'beep.wav',
  'default-beep': 'beep.wav',
  chord: 'chord.wav',
  error: 'chord.wav',
  'error-dialog': 'chord.wav',
  click: 'click.wav',
  'menu-command': 'click.wav',
  ding: 'ding.wav',
  warning: 'ding.wav',
  exclamation: 'ding.wav',
  'default-sound': 'ding.wav',
  notify: 'notify.wav',
  information: 'notify.wav',
  balloon: 'notify.wav',
  question: 'question.wav',
  recycle: 'recycle.wav',
  'recycle-bin-empty': 'recycle.wav',
  'window-close': 'window-close.wav',
  'window-minimize': 'window-minimize.wav',
  'window-open': 'window-open.wav',
  'window-restore': 'window-restore.wav',
  'window-maximize': 'window-restore.wav',
  'menu-open': 'menu-open.wav',
  'menu-close': 'menu-close.wav',
  'menu-navigate': 'menu-navigate.wav',
  'paint-tool': 'click.wav',
};

function isTestMode(): boolean {
  return typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test';
}

function isSuspendedOrInterrupted(state: string): boolean {
  return state === 'suspended' || state === 'interrupted';
}

type SettingsListener = (settings: SoundSettings) => void;

class SoundManager {
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activePersona: Persona | null = null;
  private settings: SoundSettings = { ...DEFAULT_SETTINGS };
  private listeners: Set<SettingsListener> = new Set();
  private lastPlayedTime: Map<string, number> = new Map();
  private isUnlocked = false;
  private hasPreloadedCore = false;
  private visibilityHandler: (() => void) | null = null;
  private gestureHandler: (() => void) | null = null;
  private authenticProbeOverrideForTesting: boolean | null = null;

  // Audio Buffer Cache & Availability
  private audioBuffers: Map<string, AudioBuffer | null> = new Map();
  private fileAvailability: Map<string, boolean> = new Map();
  private loadingPromises: Map<string, Promise<AudioBuffer | null>> = new Map();
  private activeCompletionPromises: Map<SystemSoundId, Promise<void>> = new Map();

  // Audio Playback Telemetry & Logging
  private playbackTelemetry: AudioPlaybackTelemetry | null = null;
  private soundRequestCounts: Map<SystemSoundId, number> = new Map();
  private soundEventLog: { soundId: SystemSoundId; timestamp: number }[] = [];

  constructor() {
    // Lazy initialization on first user gesture
  }

  public hasAuthenticAudioBundled(): boolean {
    if (this.authenticProbeOverrideForTesting !== null) {
      return this.authenticProbeOverrideForTesting;
    }
    if (isTestMode()) {
      return true;
    }
    return typeof __AUTHENTIC_AUDIO_AVAILABLE__ !== 'undefined' ? Boolean(__AUTHENTIC_AUDIO_AVAILABLE__) : false;
  }

  private getSoundAssetUrl(filename: string): string {
    const rawBase = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
    const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    if (filename.startsWith('Windows XP ')) {
      return `${base}sounds/authentic/${encodeURIComponent(filename)}`;
    }
    return `${base}sounds/${encodeURIComponent(filename)}`;
  }

  public ensureGestureUnlockListeners(): void {
    if (this.gestureHandler || typeof window === 'undefined') return;
    const handler = () => {
      this.unlockAudio();
      if (this.getAudioContextState() === 'running') {
        this.removeGestureUnlockListeners();
      }
    };
    this.gestureHandler = handler;
    window.addEventListener('pointerdown', handler, true);
    window.addEventListener('keydown', handler, true);
    window.addEventListener('touchend', handler, true);
  }

  private removeGestureUnlockListeners(): void {
    if (!this.gestureHandler || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this.gestureHandler, true);
    window.removeEventListener('keydown', this.gestureHandler, true);
    window.removeEventListener('touchend', this.gestureHandler, true);
    this.gestureHandler = null;
  }

  private attachVisibilityRecovery(): void {
    if (this.visibilityHandler || typeof document === 'undefined') return;
    this.visibilityHandler = () => {
      if (!document.hidden && this.audioCtx && isSuspendedOrInterrupted(this.audioCtx.state)) {
        if (this.settings.soundEnabled && !this.settings.isMuted && this.settings.scheme !== 'no-sounds') {
          this.audioCtx.resume().catch(() => {});
          // Re-arm gesture listeners in case OS/browser requires a tap after returning to foreground (e.g. iOS Safari)
          this.ensureGestureUnlockListeners();
        }
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  public initProfile(persona: Persona): void {
    this.activePersona = persona;
    const stored = getProfileItem<SoundSettings>(persona, 'sound_settings', DEFAULT_SETTINGS);

    let resolvedScheme: SoundSchemeId = 'windows-original';
    if (stored.scheme === 'no-sounds') {
      resolvedScheme = 'no-sounds';
    } else if (stored.scheme === 'xp-synthesized') {
      resolvedScheme = 'xp-synthesized';
    } else {
      resolvedScheme = 'windows-original';
    }

    this.settings = {
      volume: typeof stored.volume === 'number' ? Math.max(0, Math.min(1, stored.volume)) : DEFAULT_SETTINGS.volume,
      isMuted: Boolean(stored.isMuted),
      soundEnabled: stored.soundEnabled !== false,
      scheme: resolvedScheme,
    };
    this.updateMasterGain();
    this.notifyListeners();

    if (this.isUnlocked && !isTestMode()) {
      this.preloadCoreSounds();
    }
  }

  public getSettings(): SoundSettings {
    return { ...this.settings };
  }

  public subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    listener(this.getSettings());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const s = this.getSettings();
    this.listeners.forEach((listener) => {
      try {
        listener(s);
      } catch (err) {
        console.warn('Sound settings listener error:', err);
      }
    });
  }

  private persistSettings(): void {
    if (this.activePersona) {
      setProfileItem(this.activePersona, 'sound_settings', this.settings);
    }
  }

  public unlockAudio(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const AudioCtxClass =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxClass) return false;

      if (!this.audioCtx) {
        this.audioCtx = new AudioCtxClass();
      }

      this.attachVisibilityRecovery();

      if (isSuspendedOrInterrupted(this.audioCtx.state)) {
        this.audioCtx.resume().catch(() => {});
      }

      if (!this.masterGain && this.audioCtx) {
        this.masterGain = this.audioCtx.createGain();
        this.masterGain.connect(this.audioCtx.destination);
        this.updateMasterGain();
      }

      this.isUnlocked = true;
      if (!isTestMode()) {
        this.preloadCoreSounds();
      }
      return true;
    } catch {
      return false;
    }
  }

  private updateMasterGain(): void {
    if (!this.masterGain || !this.audioCtx) return;
    try {
      const targetGain =
        this.settings.isMuted || !this.settings.soundEnabled || this.settings.scheme === 'no-sounds'
          ? 0
          : this.settings.volume;
      this.masterGain.gain.setValueAtTime(targetGain, this.audioCtx.currentTime);
    } catch {
      // Ignore audio param errors cleanly
    }
  }

  public setMasterVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.settings.volume = clamped;
    this.updateMasterGain();
    this.persistSettings();
    this.notifyListeners();
  }

  public setMuted(muted: boolean): void {
    this.settings.isMuted = Boolean(muted);
    this.updateMasterGain();
    this.persistSettings();
    this.notifyListeners();
  }

  public toggleMute(): void {
    this.setMuted(!this.settings.isMuted);
  }

  public setSoundEnabled(enabled: boolean): void {
    this.settings.soundEnabled = Boolean(enabled);
    this.updateMasterGain();
    this.persistSettings();
    this.notifyListeners();
  }

  public setSoundScheme(scheme: SoundSchemeId): void {
    if (scheme === 'no-sounds') {
      this.settings.scheme = 'no-sounds';
    } else if (scheme === 'xp-synthesized') {
      this.settings.scheme = 'xp-synthesized';
    } else {
      this.settings.scheme = 'windows-original';
    }
    this.updateMasterGain();
    this.persistSettings();
    this.notifyListeners();
  }

  /**
   * Preload essential WAV assets without triggering 404 probes for excluded proprietary files.
   */
  public preloadCoreSounds(): void {
    if (typeof window === 'undefined' || this.hasPreloadedCore) return;
    this.hasPreloadedCore = true;

    const authenticFiles = Object.values(AUTHENTIC_SOUND_MAP).filter(Boolean) as string[];
    if (!this.hasAuthenticAudioBundled()) {
      for (const file of new Set(authenticFiles)) {
        this.fileAvailability.set(file, false);
      }
      // Preload transition WAVs from bundled public/sounds/ for instant login/logoff response
      for (const bundled of ['logon.wav', 'logoff.wav']) {
        this.loadAuthenticSound(bundled).catch(() => {});
      }
      return;
    }

    for (const file of new Set(authenticFiles)) {
      this.loadAuthenticSound(file).catch(() => {});
    }
  }

  public isSoundFileAvailable(filename: string): boolean | undefined {
    return this.fileAvailability.get(filename);
  }

  public isAuthenticSchemeAvailable(): boolean {
    if (!this.hasAuthenticAudioBundled()) {
      return false;
    }
    const coreFiles = Object.values(AUTHENTIC_SOUND_MAP).filter(Boolean) as string[];
    for (const f of coreFiles) {
      if (this.fileAvailability.get(f) === false) {
        return false;
      }
    }
    return true;
  }

  /**
   * Load and decode a WAV asset (authentic if bundled, or bundled fallback under /sounds/).
   * Caches missing availability states and coalesces concurrent fetches to prevent repeated 404s.
   */
  public async loadAuthenticSound(filename: string): Promise<AudioBuffer | null> {
    if (filename.startsWith('Windows XP ') && !this.hasAuthenticAudioBundled()) {
      this.fileAvailability.set(filename, false);
      return null;
    }

    if (this.fileAvailability.get(filename) === false) {
      return null;
    }

    const cached = this.audioBuffers.get(filename);
    if (cached) {
      return cached;
    }

    if (this.loadingPromises.has(filename)) {
      return this.loadingPromises.get(filename)!;
    }

    const loadPromise = (async (): Promise<AudioBuffer | null> => {
      try {
        const url = this.getSoundAssetUrl(filename);
        const resp = await fetch(url);
        const contentType = resp.headers?.get('content-type') || '';

        if (!resp.ok || contentType.includes('text/html')) {
          this.fileAvailability.set(filename, false);
          return null;
        }

        const arrayBuffer = await resp.arrayBuffer();

        if (!this.audioCtx) {
          this.unlockAudio();
        }
        if (!this.audioCtx) {
          return null;
        }

        const audioBuffer = await this.audioCtx.decodeAudioData(arrayBuffer.slice(0));
        this.fileAvailability.set(filename, true);
        this.audioBuffers.set(filename, audioBuffer);
        return audioBuffer;
      } catch {
        this.fileAvailability.set(filename, false);
        return null;
      } finally {
        this.loadingPromises.delete(filename);
      }
    })();

    this.loadingPromises.set(filename, loadPromise);
    return loadPromise;
  }

  private async resolveWavAssetForSound(
    soundId: SystemSoundId,
  ): Promise<{ buffer: AudioBuffer; filename: string } | null> {
    const authenticFilename = AUTHENTIC_SOUND_MAP[soundId];
    if (
      authenticFilename &&
      this.hasAuthenticAudioBundled() &&
      this.fileAvailability.get(authenticFilename) !== false
    ) {
      const authBuf = this.audioBuffers.get(authenticFilename) || (await this.loadAuthenticSound(authenticFilename));
      if (authBuf) {
        return { buffer: authBuf, filename: authenticFilename };
      }
    }

    const fallbackFilename = FALLBACK_SOUND_MAP[soundId];
    if (fallbackFilename && this.fileAvailability.get(fallbackFilename) !== false) {
      const fbBuf = this.audioBuffers.get(fallbackFilename) || (await this.loadAuthenticSound(fallbackFilename));
      if (fbBuf) {
        return { buffer: fbBuf, filename: fallbackFilename };
      }
    }

    return null;
  }

  private getCachedWavForSound(soundId: SystemSoundId): AudioBuffer | null {
    const authenticFilename = AUTHENTIC_SOUND_MAP[soundId];
    if (authenticFilename && this.hasAuthenticAudioBundled()) {
      const cached = this.audioBuffers.get(authenticFilename);
      if (cached) return cached;
    }
    const fallbackFilename = FALLBACK_SOUND_MAP[soundId];
    if (fallbackFilename) {
      const cached = this.audioBuffers.get(fallbackFilename);
      if (cached) return cached;
    }
    return null;
  }

  public playSystemSound(soundId: SystemSoundId): void {
    if (typeof window === 'undefined') return;

    if (!this.settings.soundEnabled || this.settings.isMuted || this.settings.scheme === 'no-sounds') {
      return;
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lastPlayed = this.lastPlayedTime.get(soundId) || 0;
    if (now - lastPlayed < 45) {
      return;
    }
    this.lastPlayedTime.set(soundId, now);
    this.soundEventLog.push({ soundId, timestamp: now });

    try {
      this.unlockAudio();
      if (!this.audioCtx || !this.masterGain) return;

      if (this.settings.scheme === 'windows-original' || this.settings.scheme === 'windows-default') {
        const cachedBuffer = this.getCachedWavForSound(soundId);
        if (cachedBuffer) {
          this.playAudioBuffer(cachedBuffer);
        } else {
          void this.resolveWavAssetForSound(soundId)
            .then((resolved) => {
              if (
                resolved &&
                this.settings.scheme !== 'no-sounds' &&
                !this.settings.isMuted &&
                this.settings.soundEnabled
              ) {
                this.playAudioBuffer(resolved.buffer);
              }
            })
            .catch(() => {});
        }
      } else if (this.settings.scheme === 'xp-synthesized') {
        this.playSynthSound(soundId);
      }
    } catch (err) {
      console.warn(`[SoundManager] Could not play sound "${soundId}":`, err);
    }
  }

  private playSynthSound(soundId: SystemSoundId): void {
    if (!this.audioCtx || !this.masterGain) return;
    const synth = SYNTHESIZERS[soundId];
    if (!synth) return;

    const trigger = () => {
      if (!this.audioCtx || !this.masterGain) return;
      synth(this.audioCtx, this.masterGain);
    };

    if (isSuspendedOrInterrupted(this.audioCtx.state)) {
      const requestedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.audioCtx
        .resume()
        .then(() => {
          const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - requestedAt;
          if (elapsed <= 250 && this.audioCtx?.state === 'running') {
            trigger();
          }
        })
        .catch(() => {});
      return;
    }
    trigger();
  }

  private playAudioBuffer(buffer: AudioBuffer): void {
    if (!this.audioCtx || !this.masterGain) return;

    const startSource = () => {
      if (!this.audioCtx || !this.masterGain) return;
      try {
        const source = this.audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(this.masterGain);
        source.start(0);
      } catch (err) {
        console.warn('[SoundManager] playAudioBuffer error:', err);
      }
    };

    if (isSuspendedOrInterrupted(this.audioCtx.state)) {
      const requestedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.audioCtx
        .resume()
        .then(() => {
          const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - requestedAt;
          if (elapsed <= 250 && this.audioCtx?.state === 'running') {
            startSource();
          }
        })
        .catch(() => {});
      return;
    }

    startSource();
  }

  public playSystemSoundWithCompletion(soundId: SystemSoundId): Promise<void> {
    if (typeof window === 'undefined') {
      return Promise.resolve();
    }

    if (!this.settings.soundEnabled || this.settings.isMuted || this.settings.scheme === 'no-sounds') {
      return Promise.resolve();
    }

    const existing = this.activeCompletionPromises.get(soundId);
    if (existing) {
      return existing;
    }

    const currentCount = (this.soundRequestCounts.get(soundId) || 0) + 1;
    this.soundRequestCounts.set(soundId, currentCount);

    const promise = this.executePlayWithCompletion(soundId);
    this.activeCompletionPromises.set(soundId, promise);
    void promise
      .catch(() => {})
      .finally(() => {
        this.activeCompletionPromises.delete(soundId);
      });
    return promise;
  }

  private async executePlayWithCompletion(soundId: SystemSoundId): Promise<void> {
    try {
      this.unlockAudio();
      if (!this.audioCtx || !this.masterGain) {
        return;
      }

      if (isSuspendedOrInterrupted(this.audioCtx.state)) {
        await Promise.race([
          this.audioCtx.resume().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 150)),
        ]);
      }

      if (this.settings.scheme === 'windows-original' || this.settings.scheme === 'windows-default') {
        const resolved = await this.resolveWavAssetForSound(soundId);

        if (!resolved) {
          this.playbackTelemetry = {
            soundId,
            resolvedFile: 'none',
            bufferDuration: 0,
            audioCtxState: this.audioCtx?.state || 'none',
            playbackStartTime: performance.now(),
            onendedTime: null,
            resolutionReason: 'immediate',
            totalElapsedMs: 0,
            requestCount: this.soundRequestCounts.get(soundId) || 1,
          };
          if (typeof window !== 'undefined') {
            (window as unknown as { __SOUND_TELEMETRY__?: AudioPlaybackTelemetry }).__SOUND_TELEMETRY__ =
              this.playbackTelemetry;
          }
          return;
        }

        const { buffer, filename: resolvedFilename } = resolved;

        if (!this.settings.soundEnabled || this.settings.isMuted || isSuspendedOrInterrupted(this.audioCtx.state)) {
          return;
        }

        const startTime = performance.now();
        const requestCount = this.soundRequestCounts.get(soundId) || 1;

        return new Promise<void>((resolve) => {
          try {
            const source = this.audioCtx!.createBufferSource();
            source.buffer = buffer;
            source.connect(this.masterGain!);

            let settled = false;
            const settle = (reason: 'onended' | 'timeout') => {
              if (!settled) {
                settled = true;
                const endTime = performance.now();
                source.onended = null;
                clearTimeout(timeoutId);

                this.playbackTelemetry = {
                  soundId,
                  resolvedFile: resolvedFilename,
                  bufferDuration: buffer.duration,
                  audioCtxState: this.audioCtx!.state,
                  playbackStartTime: startTime,
                  onendedTime: reason === 'onended' ? endTime : null,
                  resolutionReason: reason,
                  totalElapsedMs: endTime - startTime,
                  requestCount,
                };

                if (typeof window !== 'undefined') {
                  (window as unknown as { __SOUND_TELEMETRY__?: AudioPlaybackTelemetry }).__SOUND_TELEMETRY__ =
                    this.playbackTelemetry;
                }

                resolve();
              }
            };

            source.onended = () => settle('onended');
            const durationMs = Math.ceil((buffer.duration || 2.0) * 1000) + 350;
            const timeoutId = setTimeout(() => settle('timeout'), Math.min(durationMs, 4500));

            source.start(0);
          } catch (err) {
            console.warn(`[SoundManager] playSystemSoundWithCompletion buffer source error:`, err);
            resolve();
          }
        });
      } else if (this.settings.scheme === 'xp-synthesized') {
        const synth = SYNTHESIZERS[soundId];
        if (synth) {
          this.playSynthSound(soundId);
          const synthDurationMs = soundId === 'logoff' ? 1200 : soundId === 'logon' ? 1500 : 500;
          return new Promise<void>((resolve) => {
            setTimeout(resolve, synthDurationMs);
          });
        }
      }
    } catch (err) {
      console.warn(`[SoundManager] playSystemSoundWithCompletion error for "${soundId}":`, err);
    }
  }

  public getAudioContextState(): AudioContextState | 'none' {
    return this.audioCtx ? this.audioCtx.state : 'none';
  }

  public getPlaybackTelemetry(): AudioPlaybackTelemetry | null {
    return this.playbackTelemetry ? { ...this.playbackTelemetry } : null;
  }

  public getSoundEventLog(): { soundId: SystemSoundId; timestamp: number }[] {
    return [...this.soundEventLog];
  }

  public clearSoundEventLog(): void {
    this.soundEventLog = [];
  }

  public __setAuthenticProbeEnabledForTesting(enabled: boolean | null): void {
    this.authenticProbeOverrideForTesting = enabled;
  }

  private detachListeners(): void {
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    this.removeGestureUnlockListeners();
  }

  public dispose(): void {
    this.detachListeners();
    if (this.audioCtx && typeof this.audioCtx.close === 'function') {
      void this.audioCtx.close().catch(() => {});
    }
    this.audioCtx = null;
    this.masterGain = null;
  }

  public __resetForTesting(): void {
    this.detachListeners();
    this.audioCtx = null;
    this.masterGain = null;
    this.activePersona = null;
    this.settings = { ...DEFAULT_SETTINGS };
    this.listeners.clear();
    this.lastPlayedTime.clear();
    this.audioBuffers.clear();
    this.fileAvailability.clear();
    this.loadingPromises.clear();
    this.activeCompletionPromises.clear();
    this.playbackTelemetry = null;
    this.soundRequestCounts.clear();
    this.soundEventLog = [];
    this.isUnlocked = false;
    this.hasPreloadedCore = false;
    this.authenticProbeOverrideForTesting = null;
  }
}

export const soundManager = new SoundManager();

if (typeof window !== 'undefined') {
  (window as unknown as { __SOUND_MANAGER__?: SoundManager }).__SOUND_MANAGER__ = soundManager;
  soundManager.ensureGestureUnlockListeners();
}

export function playSystemSound(soundId: SystemSoundId): void {
  soundManager.playSystemSound(soundId);
}

export function playSystemSoundWithCompletion(soundId: SystemSoundId): Promise<void> {
  return soundManager.playSystemSoundWithCompletion(soundId);
}
