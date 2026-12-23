import { renderToStaticMarkup } from 'react-dom/server';
import { it, vi, expect } from 'vitest';
import { loadEquity, type EquityView } from '@pokkisham/api-client';
import InvestmentsPage from './page';
vi.mock('@/lib/workspace', () => ({
  requireWorkspace: async () => ({ active: { familyId: 'synthetic' } }),
}));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({}) }));
vi.mock('@/components/ui/page-header', async () => import('../../../components/ui/page-header'));
vi.mock('./save', () => ({ save: vi.fn() }));
vi.mock('@pokkisham/api-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadEquity: vi.fn(),
}));

it('renders authorized holdings, incomplete values and history without showing an invented total', async () => {
  const account = {
    id: 'a',
    name: 'Synthetic demat',
    privacy: 'private' as const,
    managed_by_member_id: 'm',
    opened_on: '2021-01-01',
  };
  const view: EquityView = {
    family: 'synthetic',
    accounts: [account],
    members: [],
    history: [],
    instruments: [],
    detail: {
      account,
      owners: 'Owner 100%',
      manager: 'Owner',
      grants: [],
      metrics: {
        Cash: '₹500',
        'Gross dividends': '₹25',
        Withheld: '₹1',
        Deductions: '₹0',
        'Net income': '₹24',
        'Trade charges': '₹2',
      },
      holdings: [
        {
          id: 'h',
          label: 'Synthetic ETF',
          quantity: '5',
          quote: 'Missing price',
          owners: 'Owner 100%',
          values: {
            'Remaining cost': '₹100',
            'Market value': 'Incomplete',
            'Realized P/L': '₹10',
            'Unrealized P/L': 'Incomplete',
          },
          lots: ['2021-01-01 · 5 units'],
        },
      ],
      transactions: [
        {
          id: 'event',
          title: 'Dividend',
          description: 'Net receipt',
          type: 'dividend',
          reference: 'DIV',
          active: true,
        },
      ],
    },
  };
  vi.mocked(loadEquity).mockResolvedValueOnce(view);
  const render = async () =>
    renderToStaticMarkup(await InvestmentsPage({ searchParams: Promise.resolve({}) }));
  const markup = await render();
  for (const text of [
    'Synthetic ETF',
    'Missing price',
    'Incomplete',
    'Net receipt',
    'Reverse event',
    'Share access',
    'FIFO lots',
    'Trade charges',
  ])
    expect(markup).toContain(text);
  vi.mocked(loadEquity).mockResolvedValueOnce({ ...view, accounts: [], detail: null });
  const empty = await render();
  expect(empty).toContain('Open demat account');
  expect(empty).not.toMatch(/Synthetic ETF|Synthetic demat|Reverse event|Net receipt/);
});
