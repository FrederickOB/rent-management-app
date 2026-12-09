'use client';

import { useCallback, useState } from 'react';
import { Empty, LoadFailed, Loading } from '@/components/load-state';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { SelectField } from '@/components/ui/field';
import { ScrollFrame } from '@/components/ui/scroll-frame';
import { cn } from '@/lib/cn';
import { cardTable } from '@/components/ui/table';
import { api } from '@/lib/api';
import { todayIn } from '@/lib/business-dates';
import { GATE1_LABELS, gate1Rows } from '@/lib/reporting';
import { monthLabel } from '@/lib/rent-tax';
import { draftableMonths } from '@/lib/statements';
import { useLoad } from '@/lib/use-load';
import { Gate1Card } from '../../dashboard-view';
import { Gate1Trend } from './gate1-trend';

/** Months to choose from: this one, then the twelve before it (platform admins work in UTC dates). */
/** The by-company table's columns, named for its rows as cards on a narrow screen (M16 plan 4.1). */
const companyCards = cardTable(['Company', ...GATE1_LABELS.map((r) => r.label)]);

function months(): string[] {
  const today = todayIn('UTC');
  return [today.slice(0, 7), ...draftableMonths(today)];
}

export function PlatformGate1() {
  const choices = months();
  const [month, setMonth] = useState(choices[0]!);
  const load = useCallback(() => api().platformMetrics.gate1({ month }), [month]);
  const { state, reload } = useLoad(load);

  return (
    <>
      <SelectField
        label="Month"
        value={month}
        options={choices.map((m) => ({ value: m, label: monthLabel(m) }))}
        onChange={(event) => setMonth(event.target.value)}
        className="max-w-xs"
      />
      {state.status === 'loading' ? <Loading what="the metrics" /> : null}
      {state.status === 'error' ? (
        <LoadFailed message={state.problem.message} onRetry={reload} />
      ) : null}
      {state.status === 'ready' ? (
        <>
          {state.data.total ? (
            <Gate1Card
              gate1={state.data.total}
              title={`Every company, ${monthLabel(state.data.month)}`}
            />
          ) : (
            <Empty>
              No figures for {monthLabel(state.data.month)} yet; they are worked out each night.
            </Empty>
          )}
          <Card>
            <CardHeader title="By company" />
            <CardBody>
              {state.data.companies.length === 0 ? <Empty>No companies yet.</Empty> : null}
              <ScrollFrame name="Gate 1 measures by company" cards>
                <table
                  {...companyCards}
                  className={cn('w-full text-left text-sm', companyCards.className)}
                >
                  <caption className="sr-only">Gate 1 measures by company</caption>
                  <thead role="rowgroup">
                    <tr role="row" className="text-muted-foreground">
                      <th role="columnheader" scope="col" className="py-1 pr-3 font-medium">
                        Company
                      </th>
                      {GATE1_LABELS.map((r) => (
                        <th
                          key={r.key}
                          role="columnheader"
                          scope="col"
                          className="py-1 pr-3 text-right font-medium"
                        >
                          {r.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="divide-y divide-border">
                    {state.data.companies.map((c) => (
                      <tr role="row" key={c.company.id} data-testid="gate1-company">
                        <th role="rowheader" scope="row" className="py-2 pr-3 font-medium">
                          {c.company.name}
                        </th>
                        {c.gate1 ? (
                          gate1Rows(c.gate1).map((r) => (
                            <td
                              role="cell"
                              key={r.key}
                              className="py-2 pr-3 text-right tabular-nums"
                              title={r.detail}
                            >
                              {r.value}
                            </td>
                          ))
                        ) : (
                          <td
                            role="cell"
                            className="py-2 text-muted-foreground"
                            colSpan={GATE1_LABELS.length}
                          >
                            No figures yet
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollFrame>
            </CardBody>
          </Card>
        </>
      ) : null}
      <Gate1Trend months={choices} />
    </>
  );
}
