import type { Metadata } from 'next';
import { connection } from 'next/server';
import { buildFamilyOverview, formatDate, todayIn } from '@pokkisham/business-logic';
import { createDemoDataset } from '@pokkisham/demo-data';
import { ActivityCard } from '@/components/dashboard/activity-card';
import { AllocationCard } from '@/components/dashboard/allocation-card';
import { FamilyBreakdownCard } from '@/components/dashboard/family-breakdown-card';
import { InsuranceCard } from '@/components/dashboard/insurance-card';
import { KpiGrid } from '@/components/dashboard/kpi-grid';
import { RemindersCard } from '@/components/dashboard/reminders-card';
import { DemoBanner } from '@/components/ui/demo-banner';
import { PageHeader } from '@/components/ui/page-header';
import { loadOverviewReminders } from '@/lib/reminder-data';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Overview' };

export default async function OverviewPage() {
  // Render per request: sample dates are relative to today (India time).
  await connection();
  const { active } = await requireWorkspace();
  const today = todayIn();
  const snapshot = createDemoDataset(today);
  const data = buildFamilyOverview(snapshot, today);
  const live = await loadOverviewReminders(active.familyId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Family overview"
        description={
          <>
            Values as of {formatDate(data.fx.asOf)} · USD converted at ₹{data.fx.rates.USD}
          </>
        }
      />
      {snapshot.isDemo && (
        <DemoBanner
          notice={`${snapshot.notice} Reminder dates below are live authorized records.`}
        />
      )}

      <KpiGrid data={data} />

      <div className="grid gap-6 xl:grid-cols-5">
        <AllocationCard data={data} className="xl:col-span-3" />
        <FamilyBreakdownCard data={data} className="xl:col-span-2" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <InsuranceCard data={data} />
        <RemindersCard reminders={live.reminders} today={live.today} />
      </div>

      <ActivityCard data={data} />
    </div>
  );
}
