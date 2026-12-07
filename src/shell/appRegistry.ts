import { Component, Suspense, createElement, lazy, useState, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import type { Persona } from '../app/appState';
import type { AppDefinition, WindowBounds, WindowId } from '../os/types';
import { useWindowStore } from '../os/windowStore';
import { PlaceholderApp } from './PlaceholderApp';
import { AboutApp } from './apps/AboutApp';
import { ContactApp } from './apps/ContactApp';
import { GitHubApp } from './apps/GitHubApp';
import { InternetExplorerApp } from './apps/InternetExplorerApp';
import { ResumeApp } from './apps/ResumeApp';
import { PinballContainer } from './apps/PinballContainer';
import { RobotGameContainer } from './apps/RobotGameContainer';
import { TerminalApp } from './apps/TerminalApp';
import { SoundPropertiesApp } from './apps/SoundPropertiesApp';
import { ControlPanelApp } from './apps/ControlPanelApp';
import { MyComputerApp } from './apps/MyComputerApp';
import { RecycleBinApp } from './apps/RecycleBinApp';
import { ImageViewerApp } from './apps/ImageViewerApp';
import { ServicesApp } from './apps/ServicesApp';
import { ProductsApp } from './apps/ProductsApp';
import { CaseStudiesApp } from './apps/CaseStudiesApp';
import { ProjectsContainer } from './apps/projects/ProjectsContainer';
import { RecruiterModeApp } from './apps/RecruiterModeApp';
import { SystemInfoApp } from './apps/SystemInfoApp';
import type { XpIconId } from './icons/XpAppIcon';

export type { Persona };

export interface RegisteredApp extends AppDefinition {
  personas: Persona[];
  onDesktop: boolean;
  inStartMenu: boolean;
  iconId: XpIconId;
  glyph?: string;
  defaultBounds?: Partial<WindowBounds>;
  desktopLabel?: string;
}


interface LazyErrorBoundaryProps {
  appTitle: string;
  onRetry: () => void;
  children?: ReactNode;
}

interface LazyErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Isolates lazy-loaded XP application import/render failures inside the window frame
 * so a failed chunk fetch renders a retryable fallback instead of crashing the shell.
 */
class LazyWindowErrorBoundary extends Component<LazyErrorBoundaryProps, LazyErrorBoundaryState> {
  public override state: LazyErrorBoundaryState = { hasError: false, errorMessage: '' };

  public static getDerivedStateFromError(error: Error): LazyErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Unable to load application chunk.',
    };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error(`[${this.props.appTitle}] lazy chunk error boundary caught:`, error, errorInfo);
  }

  public override render(): ReactNode {
    if (this.state.hasError) {
      return createElement(
        'div',
        {
          role: 'alert',
          style: {
            padding: 16,
            color: '#991b1b',
            textAlign: 'center',
            fontFamily: 'Tahoma, Geneva, sans-serif',
          },
        },
        createElement(
          'p',
          { style: { margin: '0 0 6px' } },
          createElement('strong', null, `Failed to load ${this.props.appTitle}.`),
        ),
        createElement(
          'p',
          { style: { margin: '0 0 10px', fontSize: 11, color: '#4b5563' } },
          this.state.errorMessage,
        ),
        createElement(
          'button',
          {
            type: 'button',
            onClick: () => {
              this.setState({ hasError: false, errorMessage: '' });
              this.props.onRetry();
            },
            style: { padding: '3px 12px', fontSize: 11, cursor: 'pointer' },
          },
          'Retry',
        ),
      );
    }
    return this.props.children;
  }
}

export function createLazyWindowApp(
  loader: () => Promise<{ default: ComponentType }>,
  loadingLabel: string,
  appTitle = 'application',
): ComponentType {
  let cachedLazy: ComponentType | null = null;

  return function LazyWindowApp() {
    const [, setRetryAttempt] = useState(0);
    // Reuse one lazy() wrapper across normal open/close/reopen; recreated only after a failed load clears cachedLazy.
    if (!cachedLazy) {
      cachedLazy = lazy(() =>
        loader().catch((err) => {
          cachedLazy = null;
          throw err;
        }),
      );
    }

    return createElement(
      LazyWindowErrorBoundary,
      {
        appTitle,
        onRetry: () => setRetryAttempt((attempt) => attempt + 1),
      },
      createElement(
        Suspense,
        {
          fallback: createElement(
            'div',
            { style: { padding: 16, fontSize: 12, color: '#1f2937' } },
            loadingLabel,
          ),
        },
        createElement(cachedLazy),
      ),
    );
  };
}

const LazyMediaPlayerApp = createLazyWindowApp(
  () => import('./apps/MediaPlayerApp').then((m) => ({ default: m.MediaPlayerApp })),
  'Loading Windows Media Player...',
  'Windows Media Player',
);

const LazyPaintApp = createLazyWindowApp(
  () => import('./apps/PaintApp').then((m) => ({ default: m.PaintApp })),
  'Loading Paint...',
  'Paint',
);

function createPlaceholderComponent(title: string) {
  return function PlaceholderAppComponent() {
    return createElement(PlaceholderApp, { title });
  };
}

export const APP_REGISTRY: RegisteredApp[] = [
  // Core Windows XP Desktop Shell Folders and Applications
  {
    id: 'my-documents',
    title: 'My Documents',
    component: ResumeApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'my-documents',
    glyph: 'my-documents',
    defaultBounds: { width: 680, height: 520 },
  },
  {
    id: 'my-computer',
    title: 'My Computer',
    component: MyComputerApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'my-computer',
    glyph: 'my-computer',
    defaultBounds: { width: 780, height: 520 },
  },
  {
    id: 'recycle-bin',
    title: 'Recycle Bin',
    component: RecycleBinApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: true,
    inStartMenu: false,
    iconId: 'recycle-bin',
    glyph: 'recycle-bin',
    defaultBounds: { width: 640, height: 440 },
  },
  {
    id: 'internet-explorer',
    title: 'Internet Explorer',
    component: InternetExplorerApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'internet-explorer',
    glyph: 'internet-explorer',
    defaultBounds: { width: 800, height: 560 },
  },
  {
    id: 'control-panel',
    title: 'Control Panel',
    component: ControlPanelApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: false,
    inStartMenu: true,
    iconId: 'control-panel',
    glyph: 'control-panel',
    defaultBounds: { width: 780, height: 540 },
  },
  {
    id: 'media-player',
    title: 'Windows Media Player',
    component: LazyMediaPlayerApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: false,
    inStartMenu: true,
    iconId: 'media-player',
    glyph: 'media-player',
    defaultBounds: { width: 720, height: 500 },
  },

  // Personal Apps
  {
    id: 'projects',
    title: 'Projects',
    component: ProjectsContainer,
    singleton: true,
    personas: ['personal'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'projects',
    glyph: 'projects',
    defaultBounds: { width: 800, height: 560 },
  },
  {
    id: 'resume',
    title: 'Resume',
    component: ResumeApp,
    singleton: true,
    personas: ['personal'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'resume',
    glyph: 'resume',
    defaultBounds: { width: 680, height: 520 },
  },
  {
    id: 'about',
    title: 'About',
    component: AboutApp,
    singleton: true,
    personas: ['personal'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'about',
    glyph: 'about',
    defaultBounds: { width: 560, height: 420 },
  },
  {
    id: 'contact',
    title: 'Contact',
    component: ContactApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'contact',
    glyph: 'contact',
    defaultBounds: { width: 520, height: 440 },
  },
  {
    id: 'terminal',
    title: 'Terminal',
    component: TerminalApp,
    singleton: true,
    personas: ['personal'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'terminal',
    glyph: 'terminal',
    defaultBounds: { width: 640, height: 400 },
  },
  {
    id: 'github',
    title: 'GitHub',
    component: GitHubApp,
    singleton: true,
    personas: ['personal'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'github',
    glyph: 'github',
    defaultBounds: { width: 660, height: 460 },
  },
  {
    id: 'game',
    title: 'Robot Game',
    component: RobotGameContainer,
    singleton: true,
    personas: ['personal'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'game',
    glyph: 'game',
    defaultBounds: { width: 640, height: 480 },
  },
  {
    id: 'pinball',
    title: 'Windows XP Pinball',
    desktopLabel: 'Pinball',
    component: PinballContainer,
    singleton: true,
    personas: ['personal'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'pinball',
    glyph: 'pinball',
    defaultBounds: { width: 650, height: 530 },
  },

  // Company Apps
  {
    id: 'services',
    title: 'Services',
    component: ServicesApp,
    singleton: true,
    personas: ['company'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'services',
    glyph: 'services',
    defaultBounds: { width: 720, height: 480 },
  },
  {
    id: 'products',
    title: 'Products',
    component: ProductsApp,
    singleton: true,
    personas: ['company'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'products',
    glyph: 'products',
    defaultBounds: { width: 720, height: 480 },
  },
  {
    id: 'case-studies',
    title: 'Case Studies',
    component: CaseStudiesApp,
    singleton: true,
    personas: ['company'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'case-studies',
    glyph: 'case-studies',
    defaultBounds: { width: 720, height: 480 },
  },

  // Shared Apps
  {
    id: 'paint',
    title: 'untitled - Paint',
    desktopLabel: 'Paint',
    component: LazyPaintApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: true,
    inStartMenu: false,
    iconId: 'paint',
    glyph: 'paint',
    defaultBounds: { width: 720, height: 520 },
  },
  {
    id: 'image-viewer',
    title: 'Image Viewer',
    component: ImageViewerApp,
    singleton: false,
    personas: ['personal', 'company'],
    onDesktop: false,
    inStartMenu: false,
    iconId: 'image-viewer',
    glyph: 'image-viewer',
    defaultBounds: { width: 680, height: 500 },
  },
  {
    id: 'sound-properties',
    title: 'Sounds and Audio Devices Properties',
    component: SoundPropertiesApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: false,
    inStartMenu: false,
    iconId: 'sound-properties',
    glyph: 'sound-properties',
    defaultBounds: { width: 440, height: 460 },
  },
  {
    id: 'recruiter-mode',
    title: 'Recruiter Mode & Engineering Dossier',
    desktopLabel: 'Recruiter Mode',
    component: RecruiterModeApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: true,
    inStartMenu: true,
    iconId: 'recruiter-mode',
    glyph: 'recruiter-mode',
    defaultBounds: { width: 880, height: 600 },
  },
  {
    id: 'system-info',
    title: 'System Properties',
    desktopLabel: 'System Properties',
    component: SystemInfoApp,
    singleton: true,
    personas: ['personal', 'company'],
    onDesktop: false,
    inStartMenu: true,
    iconId: 'system-info',
    glyph: 'system-info',
    defaultBounds: { width: 480, height: 480 },
  },
];

export function getAppsForPersona(persona: Persona): RegisteredApp[] {
  const norm = persona === 'josiah' ? 'personal' : (persona === 'guest' ? 'personal' : persona);
  // Note: if persona is explicitly 'company', filter for company as tested in shell.test.ts
  if (persona === 'company') {
    return APP_REGISTRY.filter((app) => app.personas.includes('company'));
  }
  return APP_REGISTRY.filter((app) => app.personas.includes(norm));
}

export function getRegisteredApp(appId: string): RegisteredApp | undefined {
  return APP_REGISTRY.find((app) => app.id === appId);
}

export function launchApp(
  appId: string,
  persona: Persona,
  store: typeof useWindowStore = useWindowStore,
): WindowId | null {
  const app = getRegisteredApp(appId);
  const allowed = app && (
    app.personas.includes(persona) ||
    (persona === 'guest' && app.personas.includes('personal')) ||
    (persona === 'josiah' && app.personas.includes('personal'))
  );
  if (!app || !allowed) {
    return null;
  }
  return store.getState().openWindow(app.id, app.title, {
    singleton: app.singleton ?? true,
    bounds: app.defaultBounds,
  });
}
