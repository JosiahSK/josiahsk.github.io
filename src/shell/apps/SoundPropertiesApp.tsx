/**
 * Windows XP Professional Luna — Sounds and Audio Devices Properties
 *
 * Provides authentic Windows XP sound scheme selection, program event audio assignment preview,
 * master volume control, sound mute, and persistent profile storage.
 */

import { useEffect, useState } from 'react';
import { useWindowStore } from '../../os/windowStore';
import { XpAppIcon } from '../icons/XpAppIcon';
import { soundManager } from '../../sound/soundManager';
import type { SoundSchemeId, SoundSettings } from '../../sound/soundManager';
import type { SystemSoundId } from '../../sound/soundSynthesis';
import './SoundPropertiesApp.css';

export interface ProgramEvent {
  id: string;
  name: string;
  soundId: SystemSoundId;
  authenticFile: string | null;
  synthFile: string;
}

export const PROGRAM_EVENTS: ProgramEvent[] = [
  { id: 'logon', name: 'Windows Logon', soundId: 'logon', authenticFile: 'Windows XP Logon Sound.wav', synthFile: 'logon.wav' },
  { id: 'logoff', name: 'Windows Logoff', soundId: 'logoff', authenticFile: 'Windows XP Logoff Sound.wav', synthFile: 'logoff.wav' },
  { id: 'startup', name: 'System Startup', soundId: 'startup', authenticFile: 'Windows XP Startup.wav', synthFile: 'logon.wav' },
  { id: 'shutdown', name: 'Exit Windows / Turn Off', soundId: 'shutdown', authenticFile: 'Windows XP Shutdown.wav', synthFile: 'shutdown.wav' },
  { id: 'chord', name: 'Critical Stop', soundId: 'chord', authenticFile: 'Windows XP Critical Stop.wav', synthFile: 'chord.wav' },
  { id: 'exclamation', name: 'Exclamation', soundId: 'exclamation', authenticFile: 'Windows XP Exclamation.wav', synthFile: 'ding.wav' },
  { id: 'error-dialog', name: 'Program Error', soundId: 'error-dialog', authenticFile: 'Windows XP Error.wav', synthFile: 'chord.wav' },
  { id: 'notify', name: 'System Notification', soundId: 'notify', authenticFile: 'Windows XP Notify.wav', synthFile: 'notify.wav' },
  { id: 'balloon', name: 'Balloon Notification', soundId: 'balloon', authenticFile: 'Windows XP Balloon.wav', synthFile: 'notify.wav' },
  { id: 'ding', name: 'Ding / Default Sound', soundId: 'ding', authenticFile: 'Windows XP Ding.wav', synthFile: 'ding.wav' },
  { id: 'recycle', name: 'Empty Recycle Bin', soundId: 'recycle', authenticFile: 'Windows XP Recycle.wav', synthFile: 'recycle.wav' },
  { id: 'menu-command', name: 'Menu Command', soundId: 'menu-command', authenticFile: 'Windows XP Menu Command.wav', synthFile: 'click.wav' },
  { id: 'window-minimize', name: 'Minimize', soundId: 'window-minimize', authenticFile: 'Windows XP Minimize.wav', synthFile: 'window-minimize.wav' },
  { id: 'window-restore', name: 'Restore Down / Up', soundId: 'window-restore', authenticFile: 'Windows XP Restore.wav', synthFile: 'window-restore.wav' },
  { id: 'menu-navigate', name: 'Start Navigation', soundId: 'menu-navigate', authenticFile: 'Windows XP Start.wav', synthFile: 'menu-navigate.wav' },
  { id: 'beep', name: 'Default Beep', soundId: 'beep', authenticFile: 'Windows XP Default.wav', synthFile: 'beep.wav' },
  { id: 'window-open', name: 'Open Program', soundId: 'window-open', authenticFile: null, synthFile: 'window-open.wav' },
  { id: 'window-close', name: 'Close Program', soundId: 'window-close', authenticFile: null, synthFile: 'window-close.wav' },
  { id: 'menu-open', name: 'Menu Popup', soundId: 'menu-open', authenticFile: null, synthFile: 'menu-open.wav' },
];

export function SoundPropertiesApp() {
  const [activeTab, setActiveTab] = useState<'sounds' | 'volume'>('sounds');
  const [settings, setSettings] = useState<SoundSettings>(() => soundManager.getSettings());
  const [selectedEventIndex, setSelectedEventIndex] = useState<number>(0);
  const [isChanged, setIsChanged] = useState<boolean>(false);
  const [, setRefreshKey] = useState<number>(0);

  const closeWindow = useWindowStore((state) => state.closeWindow);
  const windows = useWindowStore((state) => state.windows);
  const currentWindow = windows.find((w) => w.appId === 'sound-properties');

  useEffect(() => {
    let mounted = true;
    if (!soundManager.hasAuthenticAudioBundled()) {
      const unsubscribe = soundManager.subscribe((newSettings) => {
        setSettings(newSettings);
      });
      return () => {
        mounted = false;
        unsubscribe();
      };
    }
    // Check file availability on mount and pre-verify files only when authentic bundle is present
    Promise.all(
      PROGRAM_EVENTS.map(async (ev) => {
        if (ev.authenticFile) {
          await soundManager.loadAuthenticSound(ev.authenticFile);
        }
      })
    ).then(() => {
      if (mounted) setRefreshKey((k) => k + 1);
    }).catch(() => {
      if (mounted) setRefreshKey((k) => k + 1);
    });

    const unsubscribe = soundManager.subscribe((newSettings) => {
      setSettings(newSettings);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const handleSchemeChange = (scheme: SoundSchemeId) => {
    setSettings((prev) => ({ ...prev, scheme }));
    setIsChanged(true);
  };

  const handleVolumeChange = (volume: number) => {
    setSettings((prev) => ({ ...prev, volume }));
    setIsChanged(true);
  };

  const handleMuteChange = (isMuted: boolean) => {
    setSettings((prev) => ({ ...prev, isMuted }));
    setIsChanged(true);
  };

  const handleSoundEnabledChange = (soundEnabled: boolean) => {
    setSettings((prev) => ({ ...prev, soundEnabled }));
    setIsChanged(true);
  };

  const handlePlayPreview = () => {
    const event = PROGRAM_EVENTS[selectedEventIndex];
    if (event) {
      soundManager.playSystemSound(event.soundId);
    }
  };

  const handleApply = () => {
    soundManager.setMasterVolume(settings.volume);
    soundManager.setMuted(settings.isMuted);
    soundManager.setSoundEnabled(settings.soundEnabled);
    soundManager.setSoundScheme(settings.scheme);
    setIsChanged(false);
  };

  const handleOk = () => {
    handleApply();
    if (currentWindow) {
      closeWindow(currentWindow.id);
    }
  };

  const handleCancel = () => {
    if (currentWindow) {
      closeWindow(currentWindow.id);
    }
  };

  const selectedEvent: ProgramEvent = PROGRAM_EVENTS[selectedEventIndex] ?? PROGRAM_EVENTS[0]!;

  const isAuthenticUnavailable =
    (!import.meta.env.DEV && import.meta.env.MODE !== 'test') ||
    PROGRAM_EVENTS.some(
      (ev) => ev.authenticFile && soundManager.isSoundFileAvailable(ev.authenticFile) === false
    );

  const getEventSoundDisplay = (event: ProgramEvent, scheme: SoundSchemeId): string => {
    if (scheme === 'no-sounds') {
      return '(None)';
    }
    if (scheme === 'xp-synthesized') {
      return `${event.synthFile} (Synthesized Approximation)`;
    }
    // Authentic Windows XP scheme
    if (!event.authenticFile) {
      return '(None)';
    }
    const available = soundManager.isSoundFileAvailable(event.authenticFile);
    if (available === false || (!import.meta.env.DEV && import.meta.env.MODE !== 'test')) {
      return `${event.authenticFile} (Unavailable in Public Build)`;
    }
    return event.authenticFile;
  };

  const isPreviewAvailable = (): boolean => {
    if (settings.scheme === 'no-sounds' || settings.isMuted || !settings.soundEnabled) {
      return false;
    }
    if (settings.scheme === 'xp-synthesized') {
      return true;
    }
    if (!selectedEvent.authenticFile) {
      return false;
    }
    const available = soundManager.isSoundFileAvailable(selectedEvent.authenticFile);
    return available !== false;
  };

  const soundDisplayString = getEventSoundDisplay(selectedEvent, settings.scheme);

  return (
    <div className="xp-sound-properties" role="region" aria-label="Sounds and Audio Devices Properties">
      {/* Tabs */}
      <div className="xp-sound-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sounds'}
          className={`xp-sound-tab${activeTab === 'sounds' ? ' active' : ''}`}
          onClick={() => setActiveTab('sounds')}
        >
          Sounds
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'volume'}
          className={`xp-sound-tab${activeTab === 'volume' ? ' active' : ''}`}
          onClick={() => setActiveTab('volume')}
        >
          Volume
        </button>
      </div>

      {/* Tab Content */}
      <div className="xp-sound-tab-content">
        {activeTab === 'sounds' ? (
          <>
            {/* Sound Scheme Box */}
            <div className="xp-groupbox">
              <span className="xp-groupbox-legend">Sound scheme</span>
              <p style={{ margin: '2px 0 4px 0', color: '#444' }}>
                A sound scheme is a set of sounds applied to events in Windows and programs.
              </p>
              <div className="xp-scheme-row">
                <select
                  className="xp-scheme-select"
                  value={settings.scheme === 'windows-default' ? 'windows-original' : settings.scheme}
                  onChange={(e) => handleSchemeChange(e.target.value as SoundSchemeId)}
                  aria-label="Sound scheme"
                >
                  <option value="windows-original">
                    Windows Default (Authentic XP{isAuthenticUnavailable ? ' — Unavailable in Public Build' : ''})
                  </option>
                  <option value="xp-synthesized">Windows XP (Synthesized Approximation)</option>
                  <option value="no-sounds">No Sounds</option>
                </select>
                <button type="button" className="xp-dialog-btn" disabled title="Save current scheme as new preset">
                  Save As...
                </button>
                <button type="button" className="xp-dialog-btn" disabled title="Delete selected scheme">
                  Delete
                </button>
              </div>
              {isAuthenticUnavailable && (settings.scheme === 'windows-original' || settings.scheme === 'windows-default') && (
                <div
                  className="xp-sound-notice"
                  role="status"
                  style={{
                    marginTop: 6,
                    padding: '4px 6px',
                    backgroundColor: '#ffffe1',
                    border: '1px solid #c0c0c0',
                    fontSize: '11px',
                    color: '#333',
                    lineHeight: '1.3',
                  }}
                >
                  <strong>Notice:</strong> Authentic Windows XP audio assets are local-only proprietary assets and unavailable in public builds. Events in this scheme remain silent. Select <strong>Windows XP (Synthesized Approximation)</strong> to enable audible effects.
                </div>
              )}
            </div>

            {/* Program Events Box */}
            <div className="xp-groupbox" style={{ flex: 1, minHeight: 140 }}>
              <span className="xp-groupbox-legend">Program events</span>
              <p style={{ margin: '2px 0 4px 0', color: '#444' }}>
                To change sounds, click a program event in the following list and then select a sound.
              </p>
              <div className="xp-events-container" role="listbox" aria-label="Program events list">
                {PROGRAM_EVENTS.map((item, idx) => {
                  const isSelected = selectedEventIndex === idx;
                  const currentDisplay = getEventSoundDisplay(item, settings.scheme);
                  return (
                    <div
                      key={item.id}
                      role="option"
                      aria-selected={isSelected}
                      className={`xp-event-item${isSelected ? ' selected' : ''}`}
                      onClick={() => setSelectedEventIndex(idx)}
                    >
                      <span className="xp-event-icon" aria-hidden="true">
                        <XpAppIcon id="sound-properties" size={14} />
                      </span>
                      <span className="xp-event-name">{item.name}</span>
                      <span className="xp-event-sound-name">
                        {currentDisplay}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Sound Preview Row */}
              <div style={{ marginTop: 6 }}>
                <label htmlFor="sound-file-display" style={{ display: 'block', marginBottom: 2 }}>
                  Sounds:
                </label>
                <div className="xp-preview-row">
                  <input
                    id="sound-file-display"
                    type="text"
                    readOnly
                    className="xp-preview-input"
                    value={soundDisplayString}
                    aria-label="Current sound file for selected event"
                  />
                  <button
                    type="button"
                    className="xp-dialog-btn xp-play-btn"
                    onClick={handlePlayPreview}
                    disabled={!isPreviewAvailable()}
                    title="Play preview sound"
                    aria-label={`Preview ${selectedEvent.name} sound`}
                  >
                    <XpAppIcon id="sound-play" size={14} />
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : (
          /* Volume Tab */
          <div className="xp-groupbox" style={{ flex: 1 }}>
            <span className="xp-groupbox-legend">Device volume</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '8px 0' }}>
              <XpAppIcon id={settings.isMuted ? 'volume-mute' : 'speaker'} size={32} />
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                  <span>Low</span>
                  <span style={{ fontWeight: 'bold' }}>{Math.round(settings.volume * 100)}%</span>
                  <span>High</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  className="xp-volume-slider"
                  value={settings.volume}
                  onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                  aria-label="Master Device Volume"
                />
              </div>
            </div>

            <label className="xp-checkbox-row" style={{ marginTop: 8 }}>
              <input
                type="checkbox"
                checked={settings.isMuted}
                onChange={(e) => handleMuteChange(e.target.checked)}
              />
              <span>Mute</span>
            </label>

            <label className="xp-checkbox-row">
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => handleSoundEnabledChange(e.target.checked)}
              />
              <span>Enable system sounds</span>
            </label>

            <label className="xp-checkbox-row">
              <input type="checkbox" defaultChecked disabled />
              <span>Place volume icon in the taskbar (System Tray)</span>
            </label>
          </div>
        )}
      </div>

      {/* Bottom Action Buttons */}
      <div className="xp-dialog-actions">
        <button type="button" className="xp-dialog-btn" onClick={handleOk}>
          OK
        </button>
        <button type="button" className="xp-dialog-btn" onClick={handleCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="xp-dialog-btn"
          disabled={!isChanged}
          onClick={handleApply}
        >
          Apply
        </button>
      </div>
    </div>
  );
}
