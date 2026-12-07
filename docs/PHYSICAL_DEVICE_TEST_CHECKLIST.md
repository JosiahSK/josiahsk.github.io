# Physical Device Validation Checklist — Windows XP Portfolio & Space Cadet Pinball

**Target URL:** `https://josiahsk.github.io/` (or staging preview built from branch `chore/sound-fallback-cleanup`)  
**Scope:** Real hardware verification across Desktop Chrome, Android Chrome, and iOS Safari.  
**Notice:** Automated headless Edge Chromium verification **does not** substitute for real device testing. All items below start **`NOT TESTED`** until verified physically by a human tester.

---

## Tester Sign-Off Header

- **Tester Name:** `________________________`
- **Test Date:** `________________________`
- **Target Build / Commit SHA:** `________________________`

| Environment | Device Model / Hardware | OS Version | Browser & Version |
|---|---|---|---|
| **A. Desktop Chrome** | `________________________` | `____________` | Chrome `____________` |
| **B. Android Chrome** | `________________________` | Android `_____` | Chrome `____________` |
| **C. iOS Safari** | `________________________` | iOS `________` | Safari `____________` |

---

## A. Desktop Chrome

| ID | Test Area | Exact Steps | Expected Result | Status (`NOT TESTED` until executed) | Notes |
|---|---|---|---|---|---|
| **DC-01** | Boot & Logon Chime + Zero 404s | 1. Open DevTools (`F12`) -> **Network** (check *Preserve log*) and **Console**.<br>2. Navigate to target URL.<br>3. Click the **Josiah** user tile. | Bundled `/sounds/logon.wav` plays audibly on click. `0` console errors and `0` failed (`404`) requests under `/sounds/authentic/`. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **DC-02** | Start Menu, Navigation & Window Sounds | 1. Click **Start**.<br>2. Hover across **All Programs**.<br>3. Open, minimize, restore, and close **My Computer** and **About**. | Audible menu open/close, submenu navigation, click, window open/minimize/restore/close WAVs play promptly without distortion or lag. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **DC-03** | Sound Properties Volume, Mute & Scheme Preview | 1. Open **Start -> Control Panel -> Sounds and Audio Devices**.<br>2. Preview multiple events.<br>3. Adjust **Volume** slider (`25%`, `100%`) and toggle **Mute**. | Previews play at adjusted volume when unmuted and remain silent when muted. `0` `/sounds/authentic/*` probes appear in Network tab. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **DC-04** | Lazy-Loading: Paint & WMP Initial Deferral | 1. Check Network tab immediately after desktop loads (before opening apps).<br>2. Open **Paint**, click Pencil/Brush/Fill tools.<br>3. Open **Start -> Windows Media Player** and press **Play**.<br>4. Close both windows and reopen each once. | `PaintApp-*.js/.css` and `MediaPlayerApp-*.js/.css` download only on first open. Paint tool clicks play audio; WMP plays `logon.wav` cleanly. Reopening triggers `0` duplicate chunk fetches. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **DC-05** | Pinball Audio & Gameplay | 1. Launch **Pinball**.<br>2. Click **Start Game**, hold **Space** to launch, use **Z**/**/** or mouse clicks for flippers.<br>3. Switch to another browser tab for 10s, switch back, continue playing. | Ball launches cleanly; bumpers/slingshots/flippers play audio; returning from another tab resumes `AudioContext` without silent lockup. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **DC-06** | Failed Lazy Import Recovery (`Reload Page`) | 1. In DevTools Network -> **Request blocking**, block `*PaintApp-*.js`.<br>2. Keep **About** open, then click **Paint** on Desktop.<br>3. Remove block rule and click **Reload Page**. | Desktop & **About** stay intact inside XP shell. Paint window displays `"Failed to load Paint."` and **Reload Page** (no infinite Retry). Clicking **Reload Page** reloads the page cleanly. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |

---

## B. Android Chrome (Mobile WebAudio & Viewport Priority)

| ID | Test Area | Exact Steps | Expected Result | Status (`NOT TESTED` until executed) | Notes |
|---|---|---|---|---|---|
| **AC-01** | First-Tap WebAudio Unlock & Logon | 1. Ensure phone media volume is raised.<br>2. Open a fresh tab in Android Chrome.<br>3. Tap **Josiah** login tile once (no prior taps). | `AudioContext` unlocks on that very first tap; logon sound (`/sounds/logon.wav`) plays cleanly without requiring a second tap. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **AC-02** | Background App / Tab Resume Recovery | 1. Launch **Start Menu**, confirm menu sound plays.<br>2. Switch to Home screen or another Android app for 10s (keep Chrome alive).<br>3. Return to Chrome and tap **Start** or open a window. | Audio resumes automatically or cleanly on the very first post-return tap without staying permanently muted/suspended. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **AC-03** | Pinball Touch Controls & Mobile Audio | 1. Open **Pinball**.<br>2. Press **Start Game**, tap/hold **Launch**, hold left/right touch flipper controls. | Ball launches, flippers respond without ghost stickiness or pinch-zoom interference, and Pinball WebAudio SFX play crisply. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **AC-04** | Portrait <-> Landscape & Taskbar Clearance | 1. Rotate phone Portrait (`~390x844`) -> Landscape (`~844x390`) -> Portrait with Pinball/Projects open.<br>2. Check bottom edge vs taskbar & Bliss wallpaper framing. | Windows clamp strictly above the XP taskbar (no taskbar overlap); portrait & desktop Bliss wallpapers swap cleanly with zero layout break. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **AC-05** | Paint & Media Player Touch / Lazy Load | 1. Open **Paint** on desktop.<br>2. Open **Start -> Windows Media Player** and press **Play**.<br>3. Verify mute switch / Volume slider via **Sounds and Audio Devices**. | Lazy chunks download and render cleanly; Media Player sample track plays through Android media output; mute silences both system SFX and Pinball audio. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |

---

## C. iOS Safari (Strict Gesture Unlock & Interrupted State Priority)

| ID | Test Area | Exact Steps | Expected Result | Status (`NOT TESTED` until executed) | Notes |
|---|---|---|---|---|---|
| **IS-01** | Hardware Ring Switch + First-Tap Unlock | 1. Ensure iPhone/iPad Silent switch is OFF (or test with Bluetooth/AirPods) and media volume up.<br>2. Open a fresh Safari tab.<br>3. Tap **Josiah** user tile once (`touchend`/`pointerdown`). | `AudioContext` transitions out of `suspended` on the first tap and logon sound plays audibly without silence or Safari audio stall. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **IS-02** | Screen Lock / App-Switch (`interrupted`) Recovery | 1. While on desktop (or mid-Pinball), lock the iPhone screen or background Safari to Home screen for 10s (forcing WebKit `'interrupted'` state).<br>2. Unlock/return to Safari.<br>3. Tap desktop, Start Menu, or Pinball flipper. | `visibilitychange` + gesture recovery re-unlock `AudioContext` cleanly on foreground return / next tap; SFX resume immediately without reloading tab. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **IS-03** | Windows Media Player `<audio>` Playback | 1. Open **Start -> Windows Media Player**.<br>2. Tap **Play** on default track (`Windows XP Logon Sound`).<br>3. Test Pause, Stop, Seek, and Volume. | HTML5 `<audio>` element plays `/sounds/logon.wav` cleanly on iOS Safari alongside active visualizer without Safari media errors. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **IS-04** | Pinball Touch Flippers, Viewport & Sound | 1. Open **Pinball**, tap **Start Game**, hold **Launch**, tap/hold Left & Right flippers repeatedly. | Flippers fire cleanly with zero unintended page bounce/text selection; Pinball WebAudio synth SFX play reliably and follow Volume/Mute settings. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
| **IS-05** | Paint Chunk & Portrait/Landscape Check | 1. Tap **Paint**, switch tools (sound clicks play) & draw strokes.<br>2. Rotate iPhone Portrait <-> Landscape with an unmaximized window open. | Paint lazy chunk loads cleanly without stalling; Bliss wallpapers render correctly; unmaximized windows stay completely above taskbar in landscape. | **NOT TESTED** — `[ ] PASS  [ ] FAIL` | |
