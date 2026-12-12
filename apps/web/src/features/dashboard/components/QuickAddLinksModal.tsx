import React, { useMemo, useState } from "react";
import { Plus, SlidersHorizontal } from "lucide-react";
import { DownloadEngine, type SiteProfileRecord } from "@repo/contracts";
import { api } from "../../../common/lib/api-client";
import { useToast } from "../../../common/context/ToastContext";
import { Badge } from "../../../common/components/ui/Badge";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { Textarea } from "../../../common/components/ui/Textarea";
import {
  matchSiteProfilesForUrls,
  summarizeSiteProfileTags,
} from "../../site-profiles/site-profile-utils";

interface QuickAddLinksModalProps {
  isOpen: boolean;
  onClose: () => void;
  onQueued: () => void;
  siteProfiles?: SiteProfileRecord[];
}

export const QuickAddLinksModal: React.FC<QuickAddLinksModalProps> = ({
  isOpen,
  onClose,
  onQueued,
  siteProfiles = [],
}) => {
  const toast = useToast();
  const [urlsText, setUrlsText] = useState("");
  const [engine, setEngine] = useState<DownloadEngine>(DownloadEngine.AUTO);
  const [targetSubPath, setTargetSubPath] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const matchedProfiles = useMemo(
    () => matchSiteProfilesForUrls(siteProfiles, urlsText),
    [siteProfiles, urlsText],
  );

  const handleEnqueue = async (e: React.FormEvent) => {
    e.preventDefault();
    const urls = urlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (urls.length === 0) {
      toast.error("Paste at least one URL");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.downloads.enqueue({
        urls,
        engine,
        targetSubPath: targetSubPath.trim(),
      });
      setUrlsText("");
      onClose();
      toast.success(
        `Queued ${res.queuedCount} download job${res.queuedCount > 1 ? "s" : ""}`,
      );
      onQueued();
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to queue downloads",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add Download Links"
      description="Queue URLs for native yt-dlp & gallery-dl background downloads into your personal directory."
      maxWidth="xl"
    >
      <form onSubmit={handleEnqueue} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
            URLs (one per line)
          </label>
          <Textarea
            rows={4}
            value={urlsText}
            onChange={(e) => setUrlsText(e.target.value)}
            placeholder={
              "https://www.youtube.com/watch?v=...\nhttps://example.com/gallery/..."
            }
            autoFocus
          />
        </div>

        {matchedProfiles.length > 0 && (
          <div className="rounded-xl border border-border-default bg-surface p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-content-primary">
              <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
              <span>
                Matched Site{" "}
                {matchedProfiles.length === 1 ? "Profile" : "Profiles"}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {matchedProfiles.map((p) => {
                const tags = summarizeSiteProfileTags(p);
                return (
                  <Badge key={p.id} variant="info">
                    {p.name}
                    {tags.length > 0 ? ` · ${tags.join(" · ")}` : ""}
                  </Badge>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
              Engine
            </label>
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value as DownloadEngine)}
              className="w-full bg-surface border border-border-default rounded-[14px] px-3.5 py-2.5 text-sm text-content-primary transition-colors duration-150 focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/50"
            >
              <option value={DownloadEngine.AUTO}>
                Auto (Site Profile / Detect)
              </option>
              <option value={DownloadEngine.YTDLP}>
                yt-dlp (Video / Audio)
              </option>
              <option value={DownloadEngine.GALLERYDL}>
                gallery-dl (Images / Manga)
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
              Target Subfolder (Optional)
            </label>
            <Input
              value={targetSubPath}
              onChange={(e) => setTargetSubPath(e.target.value)}
              placeholder="Blank uses Site Profile default or root"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={submitting}>
            <Plus className="h-4 w-4" />
            <span>{submitting ? "Queueing..." : "Queue Downloads"}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
};
