import { formatDate, type FamilyOverview } from '@pokkisham/business-logic';
import { Amount } from '@/components/ui/amount';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';

export function InsuranceCard({ data }: { data: FamilyOverview }) {
  const { coverage } = data;

  return (
    <Card className="flex flex-col">
      <CardHeader
        title="Insurance coverage"
        description={`${coverage.policyCount} active policies`}
        action={<Badge>Not counted in net worth</Badge>}
      />
      <CardBody className="flex-1">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-text-muted">
              <th className="pb-2 font-medium">Type</th>
              <th className="pb-2 text-right font-medium">Cover</th>
              <th className="pb-2 text-right font-medium whitespace-nowrap">Premium / yr</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {coverage.byType.map((row) => (
              <tr key={row.policyType}>
                <td className="py-2.5">
                  <span className="text-text">{row.label}</span>
                  {row.policyCount > 1 && (
                    <span className="ml-1.5 text-xs text-text-subtle">×{row.policyCount}</span>
                  )}
                </td>
                <td className="py-2.5 text-right font-medium">
                  <Amount value={row.sumAssured} compact />
                </td>
                <td className="py-2.5 text-right text-text-muted">
                  <Amount value={row.annualPremium} compact />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
      <CardFooter className="flex flex-wrap justify-between gap-2">
        <span>
          Total premiums{' '}
          <Amount value={coverage.totalAnnualPremium} className="font-medium text-text" /> / yr
        </span>
        {coverage.nextRenewal && (
          <span>
            Next renewal {formatDate(coverage.nextRenewal.date)} · in{' '}
            {coverage.nextRenewal.daysUntil} days
          </span>
        )}
      </CardFooter>
    </Card>
  );
}
