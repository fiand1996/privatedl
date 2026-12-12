import React, { useMemo } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { FileCategory, type FileStorageStats } from "@repo/contracts";
import { Card } from "../../../common/components/ui/Card";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { formatBytes } from "./dashboard-utils";

interface StorageBreakdownChartProps {
  loading: boolean;
  storageStats: FileStorageStats;
}

const CATEGORY_META: Record<
  FileCategory,
  { label: string; colorVar: string; dotClass: string }
> = {
  [FileCategory.VIDEO]: {
    label: "Video",
    colorVar: "var(--accent-color)",
    dotClass: "bg-accent",
  },
  [FileCategory.IMAGE]: {
    label: "Images",
    colorVar: "var(--app-success)",
    dotClass: "bg-success",
  },
  [FileCategory.AUDIO]: {
    label: "Audio",
    colorVar: "var(--app-info)",
    dotClass: "bg-info",
  },
  [FileCategory.ARCHIVE]: {
    label: "Archives",
    colorVar: "var(--app-warning)",
    dotClass: "bg-warning",
  },
  [FileCategory.DOCUMENT]: {
    label: "Documents",
    colorVar: "var(--app-content-secondary)",
    dotClass: "bg-content-secondary",
  },
  [FileCategory.OTHER]: {
    label: "Other",
    colorVar: "var(--app-content-muted)",
    dotClass: "bg-content-muted",
  },
};

export const StorageBreakdownChart: React.FC<StorageBreakdownChartProps> = ({
  loading,
  storageStats,
}) => {
  const chartData = useMemo(
    () =>
      storageStats.byCategory
        .filter((item) => item.bytes > 0)
        .map((item) => {
          const meta = CATEGORY_META[item.category];
          const percent =
            storageStats.totalBytes > 0
              ? Math.round((item.bytes / storageStats.totalBytes) * 100)
              : 0;
          return {
            ...item,
            label: meta.label,
            colorVar: meta.colorVar,
            dotClass: meta.dotClass,
            percent,
          };
        }),
    [storageStats],
  );

  if (loading) {
    return <Skeleton className="h-72 rounded-2xl" />;
  }

  return (
    <Card className="p-5 flex flex-col justify-between space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-content-primary">
          Storage Breakdown
        </h2>
        <p className="text-xs text-content-muted">
          {formatBytes(storageStats.totalBytes)} across{" "}
          {storageStats.fileCount}{" "}
          {storageStats.fileCount === 1 ? "file" : "files"}
        </p>
      </div>

      {chartData.length === 0 ? (
        <div className="h-52 flex items-center justify-center rounded-xl border border-dashed border-border-default text-xs text-content-muted">
          No stored files yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="bytes"
                  nameKey="label"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={2}
                  stroke="none"
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.category} fill={entry.colorVar} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) => formatBytes(Number(value) || 0)}
                  contentStyle={{
                    backgroundColor: "var(--app-elevated)",
                    border: "1px solid var(--app-border-default)",
                    borderRadius: "12px",
                    color: "var(--app-content-primary)",
                    fontSize: "12px",
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-2.5">
            {chartData.map((entry) => (
              <div
                key={entry.category}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`h-2.5 w-2.5 rounded-full shrink-0 ${entry.dotClass}`}
                  />
                  <span className="text-content-primary font-medium truncate">
                    {entry.label}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono text-content-muted">
                  <span>{formatBytes(entry.bytes)}</span>
                  <span className="w-8 text-right">{entry.percent}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
};
