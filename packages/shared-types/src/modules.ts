/** Product modules, shared by web and mobile navigation. */
export const APP_MODULES = [
  {
    id: 'overview',
    label: 'Overview',
    path: '/',
    milestone: 1,
    description: 'Family net worth, allocation, coverage and what needs attention.',
  },
  {
    id: 'investments',
    label: 'Investments',
    path: '/investments',
    milestone: 6,
    description:
      'Indian and US stocks, mutual funds, PPF, NPS, gold, fixed deposits and bonds — with transactions, dividends and returns.',
  },
  {
    id: 'insurance',
    label: 'Insurance',
    path: '/insurance',
    milestone: 7,
    description:
      'Policies, insured members, nominees, premiums, renewals and claims. Coverage is tracked separately from wealth.',
  },
  {
    id: 'documents',
    label: 'Documents',
    path: '/documents',
    milestone: 5,
    description:
      'A private vault for identity, financial, tax, insurance, property and medical documents, linked to the records they support.',
  },
  {
    id: 'calendar',
    label: 'Calendar',
    path: '/calendar',
    milestone: 5,
    description:
      'Premium payments, renewals, maturities, document expiry and tax deadlines, with configurable reminders.',
  },
  {
    id: 'family',
    label: 'Family',
    path: '/family',
    milestone: 2,
    description: 'Family workspace, member invitations, roles and per-record access permissions.',
  },
  {
    id: 'reports',
    label: 'Reports',
    path: '/reports',
    milestone: 8,
    description: 'Net worth history, XIRR, capital gains views and exports.',
  },
  {
    id: 'settings',
    label: 'Settings',
    path: '/settings',
    milestone: 1,
    description: 'Profile, workspace preferences and environment status.',
  },
] as const;

export type AppModule = (typeof APP_MODULES)[number];
export type AppModuleId = AppModule['id'];
