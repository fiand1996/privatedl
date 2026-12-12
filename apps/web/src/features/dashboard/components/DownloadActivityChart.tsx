import React, { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DownloadActivityDay } from "@repo/contracts";
import { Card } from "../../../common/components/ui/Card";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { formatShortDate } from "./dashboard-utils";

interface DownloadActivityChartProps {
  loading: boolean;
  days: number;
  series: DownloadActivityDay[];
}

export const DownloadActivityChart: React.FC<DownloadActivityChartProps> = ({
  loading,
  days,
  series,
}) => {
  const chartData = useMemo(
    () =>
      series.map((item) => ({
        ...item,
        label: formatShortDate(item.date),
      })),
    [series],
  );

  const totalInRange = useMemo(
    () => series.reduce((acc, item) => acc + item.total, 0),
    [series],
  );

  if (loading) {
    return <Skeleton className="h-72 rounded-2xl" />;
  }

  return (
    <Card className="p-5 flex flex-col justify-between space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-content-primary">
            Download Activity
          </h2>
          <p className="text-xs text-content-muted">
            Last {days} days · {totalInRange} total{" "}
            {totalInRange === 1 ? "job" : "jobs"}
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-content-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-success" />
            Completed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-danger" />
            Failed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-accent" />
            Other
          </span>
        </div>
      </div>

      {totalInRange === 0 ? (
        <div className="h-52 flex items-center justify-center rounded-xl border border-dashed border-border-default text-xs text-content-muted">
          No download activity in the last {days} days.
        </div>
      ) : (
        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 6, right: 6, left: -24, bottom: 0 }}
            >
              <CartesianGrid
                stroke="var(--app-border-subtle)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="label"
                tick={{ fill: "var(--app-content-muted)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: "var(--app-content-muted)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "var(--app-surface-hover)" }}
                contentStyle={{
                  backgroundColor: "var(--app-elevated)",
                  border: "1px solid var(--app-border-default)",
                  borderRadius: "12px",
                  color: "var(--app-content-primary)",
                  fontSize: "12px",
                }}
              />
              <Bar
                dataKey="completed"
                name="Completed"
                stackId="downloads"
                fill="var(--app-success)"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="failed"
                name="Failed"
                stackId="downloads"
                fill="var(--app-danger)"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="other"
                name="Active / Cancelled"
                stackId="downloads"
                fill="var(--accent-color)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
};
