import { addDays } from '@pokkisham/business-logic';
import type {
  ActivityItem,
  AssetHolding,
  FamilyMember,
  FamilySnapshot,
  ISODate,
  InsurancePolicySummary,
  Liability,
  Money,
  Ownership,
  Reminder,
} from '@pokkisham/shared-types';

/**
 * SAMPLE DATA ONLY. Fictional people, institutions and amounts used to
 * preview the interface before real data exists. Nothing here comes from,
 * or is connected to, any real account. Delete this package once real data
 * flows through Supabase.
 */
export const DEMO_NOTICE = 'Fictional family and amounts. Not connected to any real account.';
export const DEMO_FAMILY_NAME = 'Sample Family';

export interface DemoDataset extends FamilySnapshot {
  readonly isDemo: true;
  readonly notice: string;
}

const FAMILY_ID = '00000000-0000-4000-8000-0000000000f1';
const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

const M = {
  arjun: id(1),
  priya: id(2),
  lakshmi: id(3),
  kavin: id(4),
} as const;

const inr = (amount: string): Money => ({ amount, currency: 'INR' });
const usd = (amount: string): Money => ({ amount, currency: 'USD' });
const sole = (memberId: string): Ownership[] => [{ memberId, sharePercent: '100' }];
const jointArjunPriya: Ownership[] = [
  { memberId: M.arjun, sharePercent: '50' },
  { memberId: M.priya, sharePercent: '50' },
];

/**
 * Builds the sample family relative to `today` so reminders and renewals
 * always look current.
 */
export function createDemoDataset(today: ISODate): DemoDataset {
  const valuationDate = addDays(today, -1);
  const at = (daysAgo: number, time: string) => `${addDays(today, -daysAgo)}T${time}:00+05:30`;

  let seq = 100;
  const nextId = () => id((seq += 1));

  const asset = (
    name: string,
    assetClass: AssetHolding['assetClass'],
    owners: Ownership[],
    managedBy: string,
    invested: Money,
    current: Money,
  ): AssetHolding => ({
    id: nextId(),
    familyId: FAMILY_ID,
    owners,
    managedByMemberId: managedBy,
    privacy: 'family',
    name,
    assetClass,
    investedAmount: invested,
    currentValue: current,
    valuationDate,
  });

  const members: FamilyMember[] = [
    {
      id: M.arjun,
      familyId: FAMILY_ID,
      displayName: 'Arjun',
      relationship: 'Self',
      linkedUserId: id(901),
      role: 'admin',
    },
    {
      id: M.priya,
      familyId: FAMILY_ID,
      displayName: 'Priya',
      relationship: 'Spouse',
      linkedUserId: id(902),
      role: 'member',
    },
    {
      id: M.lakshmi,
      familyId: FAMILY_ID,
      displayName: 'Lakshmi',
      relationship: 'Mother',
      linkedUserId: null,
      role: null,
    },
    {
      id: M.kavin,
      familyId: FAMILY_ID,
      displayName: 'Kavin',
      relationship: 'Son',
      linkedUserId: null,
      role: null,
    },
  ];

  const assets: AssetHolding[] = [
    asset(
      'Large-cap stocks & Nifty ETF',
      'indian_equity',
      sole(M.arjun),
      M.arjun,
      inr('845000'),
      inr('1126400'),
    ),
    asset(
      'Flexi-cap & index funds',
      'mutual_fund',
      sole(M.priya),
      M.priya,
      inr('1200000'),
      inr('1538250'),
    ),
    asset(
      'Kavin education SIP',
      'mutual_fund',
      sole(M.kavin),
      M.priya,
      inr('240000'),
      inr('271800'),
    ),
    asset('US total-market ETF', 'us_equity', sole(M.arjun), M.arjun, usd('9800'), usd('12460')),
    asset('Public Provident Fund', 'ppf', sole(M.arjun), M.arjun, inr('1050000'), inr('1384600')),
    asset('NPS Tier I', 'nps', sole(M.priya), M.priya, inr('640000'), inr('812300')),
    asset(
      'Floating rate savings bonds',
      'bond',
      sole(M.lakshmi),
      M.arjun,
      inr('500000'),
      inr('500000'),
    ),
    asset(
      'Bank fixed deposit',
      'fixed_deposit',
      sole(M.lakshmi),
      M.arjun,
      inr('800000'),
      inr('846720'),
    ),
    asset('Digital gold', 'digital_gold', sole(M.priya), M.priya, inr('95000'), inr('128400')),
    asset(
      'Gold jewellery',
      'physical_gold',
      sole(M.lakshmi),
      M.arjun,
      inr('600000'),
      inr('1450000'),
    ),
    asset('Family home', 'real_estate', jointArjunPriya, M.arjun, inr('7200000'), inr('9500000')),
    asset('Savings accounts', 'cash', jointArjunPriya, M.arjun, inr('385000'), inr('385000')),
  ];

  const liabilities: Liability[] = [
    {
      id: nextId(),
      familyId: FAMILY_ID,
      owners: jointArjunPriya,
      managedByMemberId: M.arjun,
      privacy: 'family',
      name: 'Home loan',
      kind: 'home_loan',
      outstanding: inr('4120000'),
      asOf: valuationDate,
    },
    {
      id: nextId(),
      familyId: FAMILY_ID,
      owners: sole(M.arjun),
      managedByMemberId: M.arjun,
      privacy: 'family',
      name: 'Car loan',
      kind: 'vehicle_loan',
      outstanding: inr('465000'),
      asOf: valuationDate,
    },
  ];

  const policy = (
    p: Omit<InsurancePolicySummary, 'id' | 'familyId' | 'owners' | 'managedByMemberId' | 'privacy'>,
  ): InsurancePolicySummary => ({
    id: nextId(),
    familyId: FAMILY_ID,
    owners: sole(p.policyholderMemberId),
    managedByMemberId: M.arjun,
    privacy: 'family',
    ...p,
  });

  const healthFloater = policy({
    policyType: 'health',
    insurer: 'Sample Health Insurance',
    planName: 'Family Floater',
    policyholderMemberId: M.arjun,
    insuredMemberIds: [M.arjun, M.priya, M.kavin],
    sumAssured: inr('1500000'),
    premium: inr('32400'),
    premiumFrequency: 'yearly',
    renewalDate: addDays(today, 21),
  });
  const arjunTerm = policy({
    policyType: 'term',
    insurer: 'Sample Life Assurance',
    planName: 'Term Protect',
    policyholderMemberId: M.arjun,
    insuredMemberIds: [M.arjun],
    sumAssured: inr('15000000'),
    premium: inr('21600'),
    premiumFrequency: 'yearly',
    renewalDate: addDays(today, 38),
  });

  const policies: InsurancePolicySummary[] = [
    healthFloater,
    arjunTerm,
    policy({
      policyType: 'term',
      insurer: 'Sample Life Assurance',
      planName: 'Term Protect',
      policyholderMemberId: M.priya,
      insuredMemberIds: [M.priya],
      sumAssured: inr('10000000'),
      premium: inr('1150'),
      premiumFrequency: 'monthly',
      renewalDate: addDays(today, 142),
    }),
    policy({
      policyType: 'health',
      insurer: 'Sample Health Insurance',
      planName: 'Senior Care',
      policyholderMemberId: M.lakshmi,
      insuredMemberIds: [M.lakshmi],
      sumAssured: inr('1000000'),
      premium: inr('48500'),
      premiumFrequency: 'yearly',
      renewalDate: addDays(today, 97),
    }),
    policy({
      policyType: 'vehicle',
      insurer: 'Sample General Insurance',
      planName: 'Comprehensive Car Cover',
      policyholderMemberId: M.arjun,
      insuredMemberIds: [M.arjun],
      sumAssured: inr('720000'),
      premium: inr('18900'),
      premiumFrequency: 'yearly',
      renewalDate: addDays(today, 64),
    }),
  ];

  const reminder = (r: Omit<Reminder, 'id' | 'familyId'>): Reminder => ({
    id: nextId(),
    familyId: FAMILY_ID,
    ...r,
  });

  const reminders: Reminder[] = [
    reminder({
      kind: 'document_expiry',
      title: 'Car pollution (PUC) certificate',
      dueDate: addDays(today, -3),
      amount: null,
      ownerMemberId: M.arjun,
      confirmedAt: null,
    }),
    reminder({
      kind: 'premium_due',
      title: 'Priya term plan — monthly premium',
      dueDate: addDays(today, 4),
      amount: inr('1150'),
      ownerMemberId: M.priya,
      confirmedAt: null,
    }),
    reminder({
      kind: 'fd_maturity',
      title: 'Bank fixed deposit matures',
      dueDate: addDays(today, 12),
      amount: inr('846720'),
      ownerMemberId: M.lakshmi,
      confirmedAt: null,
    }),
    reminder({
      kind: 'policy_renewal',
      title: 'Family floater health renewal',
      dueDate: healthFloater.renewalDate ?? today,
      amount: inr('32400'),
      ownerMemberId: M.arjun,
      confirmedAt: null,
    }),
    reminder({
      kind: 'tax_deadline',
      title: 'Submit tax-saving investment proofs',
      dueDate: addDays(today, 30),
      amount: null,
      ownerMemberId: M.arjun,
      confirmedAt: null,
    }),
    reminder({
      kind: 'premium_due',
      title: 'Arjun term plan — annual premium',
      dueDate: arjunTerm.renewalDate ?? today,
      amount: inr('21600'),
      ownerMemberId: M.arjun,
      confirmedAt: null,
    }),
    reminder({
      kind: 'premium_due',
      title: 'Priya term plan — last month',
      dueDate: addDays(today, -26),
      amount: inr('1150'),
      ownerMemberId: M.priya,
      confirmedAt: at(26, '09:12'),
    }),
  ];

  const activity: ActivityItem[] = [
    {
      id: nextId(),
      familyId: FAMILY_ID,
      occurredAt: at(0, '09:40'),
      actorMemberId: M.arjun,
      summary: 'Updated PPF balance from passbook',
    },
    {
      id: nextId(),
      familyId: FAMILY_ID,
      occurredAt: at(1, '20:15'),
      actorMemberId: M.priya,
      summary: 'Recorded monthly SIP for Kavin education fund',
    },
    {
      id: nextId(),
      familyId: FAMILY_ID,
      occurredAt: at(3, '11:02'),
      actorMemberId: M.arjun,
      summary: 'Added Senior Care health policy for Lakshmi',
    },
    {
      id: nextId(),
      familyId: FAMILY_ID,
      occurredAt: at(6, '18:30'),
      actorMemberId: M.priya,
      summary: 'Updated digital gold holdings',
    },
    {
      id: nextId(),
      familyId: FAMILY_ID,
      occurredAt: at(9, '08:05'),
      actorMemberId: M.arjun,
      summary: 'Invited Priya to the family workspace',
    },
  ];

  return {
    isDemo: true,
    notice: DEMO_NOTICE,
    family: { id: FAMILY_ID, name: DEMO_FAMILY_NAME },
    baseCurrency: 'INR',
    fx: { base: 'INR', asOf: valuationDate, rates: { USD: '84.50' } },
    members,
    assets,
    liabilities,
    policies,
    reminders,
    activity,
  };
}
