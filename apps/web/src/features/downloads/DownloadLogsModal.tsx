import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Terminal, X } from "lucide-react";
import { DownloadStatus, type DownloadJobRecord } from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";

interface DownloadLogEntry {
  seq: number;
  ts: string;
  stream: "stdout" | "stderr" | "system";
  text: string;
}

interface DownloadLogsModalProps {
  job: DownloadJobRecord | null;
  onClose: () => void;
}

export const DownloadLogsModal: React.FC<DownloadLogsModalProps> = ({
  job,
  onClose,
}) => {
  const [entries, setEntries] = useState<DownloadLogEntry[]>([]);
  const [streamState, setStreamState] = useState<
    "connecting" | "live" | "ended" | "error"
  >("connecting");
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!job) return;

    setEntries([]);
    setStreamState("connecting");

    const url = api.downloads.getLogStreamUrl(job.id);
    const es = new EventSource(url);
    let closedByServer = false;

    const handleSnapshot = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as {
          status?: DownloadStatus;
          entries?: DownloadLogEntry[];
        };
        setEntries(parsed.entries ?? []);
        const isActive =
          parsed.status === DownloadStatus.QUEUED ||
          parsed.status === DownloadStatus.RUNNING;
        setStreamState(isActive ? "live" : "ended");
      } catch {
        // ignore malformed payload
      }
    };

    const handleLog = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as { entries?: DownloadLogEntry[] };
        if (!parsed.entries || parsed.entries.length === 0) return;
        setStreamState("live");
        setEntries((prev) => {
          const next = [...prev, ...parsed.entries!];
          return next.length > 500 ? next.slice(next.length - 500) : next;
        });
      } catch {
        // ignore malformed payload
      }
    };

    const handleEnd = () => {
      closedByServer = true;
      setStreamState("ended");
      es.close();
    };

    es.addEventListener("snapshot", handleSnapshot);
    es.addEventListener("log", handleLog);
    es.addEventListener("end", handleEnd);
    es.onerror = () => {
      if (!closedByServer) {
        setStreamState("error");
      }
    };

    return () => {
      es.removeEventListener("snapshot", handleSnapshot);
      es.removeEventListener("log", handleLog);
      es.removeEventListener("end", handleEnd);
      es.close();
    };
  }, [job]);

  useEffect(() => {
    if (!autoScroll || !containerRef.current) return;
    containerRef.current.scrollTop = containerRef.current.scrollHeight;
  }, [entries, autoScroll]);

  useEffect(() => {
    if (!job) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [job, onClose]);

  if (!job) return null;

  const handleCopy = async () => {
    const text = entries.map((e) => e.text).join("\n");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-2xl border border-border-default bg-surface shadow-xl flex flex-col max-h-[82vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border-default px-5 py-3.5">
          <div className="min-w-0 flex items-center gap-2.5">
            <Terminal className="h-4.5 w-4.5 text-accent shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-content-primary truncate">
                  CLI Output — {job.engine}
                </h3>
                <Badge
                  variant={
                    streamState === "live"
                      ? "success"
                      : streamState === "error"
                        ? "danger"
                        : "default"
                  }
                >
                  {streamState === "live"
                    ? "Live"
                    : streamState === "connecting"
                      ? "Connecting"
                      : streamState === "error"
                        ? "Disconnected"
                        : "Snapshot"}
                </Badge>
              </div>
              <p className="text-xs text-content-muted truncate">
                {job.title || job.url}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="hidden sm:flex items-center gap-1.5 text-xs text-content-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                className="h-3.5 w-3.5 accent-accent cursor-pointer"
              />
              <span>Auto-scroll</span>
            </label>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleCopy()}
              disabled={entries.length === 0}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-success" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? "Copied" : "Copy"}</span>
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose} title="Close">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Log Body */}
        <div
          ref={containerRef}
          className="flex-1 overflow-y-auto bg-canvas p-4 font-mono text-xs leading-relaxed space-y-0.5"
        >
          {entries.length === 0 ? (
            <div className="py-10 text-center text-content-muted space-y-2">
              <p>
                {streamState === "live" || streamState === "connecting"
                  ? "Waiting for CLI output..."
                  : "No buffered CLI logs available for this job."}
              </p>
              <p className="text-[11px]">
                Logs are kept in memory for active and recently finished jobs.
              </p>
              {job.errorMessage && (
                <p className="mt-3 text-danger max-w-2xl mx-auto break-words">
                  Last error: {job.errorMessage}
                </p>
              )}
            </div>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.seq}
                className={`whitespace-pre-wrap break-all ${
                  entry.stream === "stderr"
                    ? "text-danger"
                    : entry.stream === "system"
                      ? "text-accent"
                      : "text-content-primary"
                }`}
              >
                {entry.text}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
