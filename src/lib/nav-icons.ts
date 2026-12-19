import type { ComponentType } from 'react';
import { Icon } from '../components/Icons';

/**
 * Icons the user can put on a sidebar entry. The sidebar keeps its own default icon; a saved
 * choice in Settings replaces it for that page only.
 */
export interface NavIconChoice {
  id: string;
  label: string;
  icon: ComponentType<{ size?: number }>;
}

export const NAV_ICON_CHOICES: NavIconChoice[] = [
  { id: 'home', label: 'Home', icon: Icon.Home },
  { id: 'layers', label: 'Layers', icon: Icon.Layers },
  { id: 'compass', label: 'Compass', icon: Icon.Compass },
  { id: 'server', label: 'Server', icon: Icon.Server },
  { id: 'gamepad', label: 'Gamepad', icon: Icon.Gamepad },
  { id: 'cube', label: 'Cube', icon: Icon.Cube },
  { id: 'eye', label: 'Eye', icon: Icon.Eye },
  { id: 'bolt', label: 'Bolt', icon: Icon.Bolt },
  { id: 'sparkles', label: 'Sparkles', icon: Icon.Sparkles },
  { id: 'palette', label: 'Palette', icon: Icon.Palette },
  { id: 'cape', label: 'Cape', icon: Icon.Cape },
  { id: 'gear', label: 'Gear', icon: Icon.Gear },
  { id: 'book', label: 'Book', icon: Icon.Book },
  { id: 'search', label: 'Search', icon: Icon.Search },
  { id: 'activity', label: 'Activity', icon: Icon.Activity },
  { id: 'radar', label: 'Radar', icon: Icon.Radar },
  { id: 'chip', label: 'Chip', icon: Icon.Chip },
  { id: 'studio', label: 'Studio', icon: Icon.Studio },
  { id: 'block', label: 'Block', icon: Icon.Block },
  { id: 'puzzle', label: 'Puzzle', icon: Icon.Puzzle },
  { id: 'wand', label: 'Wand', icon: Icon.Wand },
  { id: 'shirt', label: 'Shirt', icon: Icon.Shirt }
];

/** Pages offered in Appearance Studio, with the label the sidebar shows. */
export const CUSTOMISABLE_NAV: { page: string; label: string }[] = [
  { page: 'home', label: 'Home' },
  { page: 'instances', label: 'Instances' },
  { page: 'browse', label: 'Browse' },
  { page: 'servers', label: 'Servers' },
  { page: 'clienthub', label: 'Client Hub' },
  { page: 'settings', label: 'Settings' }
];

export function navIcon(id?: string): ComponentType<{ size?: number }> | undefined {
  if (!id) return undefined;
  return NAV_ICON_CHOICES.find((choice) => choice.id === id)?.icon;
}
