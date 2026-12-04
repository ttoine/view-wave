import type { BroadcastMessage } from '../types/viewwave';

export const SYNC_CHANNEL_NAME = 'view-wave:sync:v1';

export interface ScreenInfo {
  index: number;
  label: string;
  isPrimary: boolean;
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  rawScreen?: Screen;
}

interface ScreenDetailedLike extends Screen {
  label?: string;
  isPrimary?: boolean;
  availLeft?: number;
  availTop?: number;
}

interface WindowWithScreenDetails extends Window {
  getScreenDetails?: () => Promise<{ screens: ScreenDetailedLike[] }>;
}

export function isWindowManagementSupported(): boolean {
  return typeof (window as WindowWithScreenDetails).getScreenDetails === 'function';
}

export async function getAvailableScreens(): Promise<ScreenInfo[]> {
  const win = window as WindowWithScreenDetails;
  if (typeof win.getScreenDetails === 'function') {
    try {
      const details = await win.getScreenDetails();
      if (details.screens.length > 0) {
        return details.screens.map((s, idx) => ({
          index: idx,
          label: s.label || `Display ${idx + 1}${s.isPrimary ? ' (Primary)' : ''}`,
          isPrimary: Boolean(s.isPrimary),
          availLeft: s.availLeft ?? 0,
          availTop: s.availTop ?? 0,
          availWidth: s.availWidth || window.screen.availWidth,
          availHeight: s.availHeight || window.screen.availHeight,
          rawScreen: s,
        }));
      }
    } catch {
      // Permission denied or unsupported; fall back to basic screen
    }
  }

  return [
    {
      index: 0,
      label: 'Primary Display',
      isPrimary: true,
      availLeft: 0,
      availTop: 0,
      availWidth: window.screen.availWidth,
      availHeight: window.screen.availHeight,
    },
  ];
}

export async function openDisplayPopup(preferredScreenIndex?: number): Promise<{
  popup: Window | null;
  screens: ScreenInfo[];
  targetScreen: ScreenInfo;
}> {
  const screens = await getAvailableScreens();
  const secondary =
    preferredScreenIndex !== undefined && screens[preferredScreenIndex]
      ? screens[preferredScreenIndex]
      : screens.find((s) => !s.isPrimary) ?? screens[0];

  const width = Math.min(1280, Math.max(800, Math.round(secondary.availWidth * 0.85)));
  const height = Math.min(800, Math.max(500, Math.round(secondary.availHeight * 0.85)));
  const left = secondary.availLeft + Math.round((secondary.availWidth - width) / 2);
  const top = secondary.availTop + Math.round((secondary.availHeight - height) / 2);

  const features = [
    `left=${left}`,
    `top=${top}`,
    `width=${width}`,
    `height=${height}`,
    'menubar=no',
    'toolbar=no',
    'location=no',
    'status=no',
    'resizable=yes',
  ].join(',');

  const url = `${window.location.origin}${window.location.pathname}?mode=display&screen=${secondary.index}`;
  const popup = window.open(url, 'ViewWaveDisplay', features);

  return { popup, screens, targetScreen: secondary };
}

export async function enterFullscreenOnScreen(
  element: HTMLElement,
  screenIndex?: number
): Promise<void> {
  const screens = await getAvailableScreens();
  const target =
    screenIndex !== undefined && screens[screenIndex]
      ? screens[screenIndex]
      : screens.find((s) => !s.isPrimary) ?? screens[0];

  const reqFs = element.requestFullscreen as (options?: { screen?: Screen }) => Promise<void>;
  if (target?.rawScreen) {
    try {
      await reqFs.call(element, { screen: target.rawScreen });
      return;
    } catch {
      // Fallback to standard fullscreen
    }
  }
  await element.requestFullscreen();
}

export function createSyncChannel(
  onMessage?: (msg: BroadcastMessage) => void
): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
  if (onMessage) {
    channel.onmessage = (event: MessageEvent<BroadcastMessage>) => {
      onMessage(event.data);
    };
  }
  return channel;
}
