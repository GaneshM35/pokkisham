import {
  CalendarDays,
  ChartColumn,
  FileLock2,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { APP_MODULES, type AppModule, type AppModuleId } from '@pokkisham/shared-types';

/** Highest milestone delivered so far; later modules render as placeholders. */
export const CURRENT_MILESTONE = 2;

const ICONS: Record<AppModuleId, LucideIcon> = {
  overview: LayoutDashboard,
  investments: TrendingUp,
  insurance: ShieldCheck,
  documents: FileLock2,
  calendar: CalendarDays,
  family: Users,
  reports: ChartColumn,
  settings: Settings,
};

export type NavItem = AppModule & { icon: LucideIcon; available: boolean };

export const NAV_ITEMS: NavItem[] = APP_MODULES.map((m) => ({
  ...m,
  icon: ICONS[m.id],
  available:
    m.id === 'documents' ||
    m.id === 'calendar' ||
    m.id === 'investments' ||
    m.milestone <= CURRENT_MILESTONE,
}));

/** Shown in the mobile bottom bar; the rest live under "More". */
export const PRIMARY_MOBILE_IDS: AppModuleId[] = [
  'overview',
  'investments',
  'insurance',
  'documents',
];

export function isActive(path: string, pathname: string): boolean {
  return path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`);
}
