export const dynamic = "force-dynamic";

import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { requirePageSession } from "@/lib/auth";
import { getDict } from "@/i18n/request";
import { formatInAppTZ } from "@/lib/date";
import { listProfileVersions } from "@/db/queries/profile";
import { Badge } from "@/components/ui/badge";
import { QaReflections } from "@/components/journal/QaReflections";

export default async function ProfileHistoryPage() {
  await requirePageSession();
  const d = await getDict();
  const versions = listProfileVersions();
  const t = d.profile.history;
  const when = (ms: number) => formatInAppTZ(ms, d.dates.editedAt, d.dates.locale);

  return (
    <>
      <div className="flex items-center gap-3">
        <Link
          href="/settings/profile"
          className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3" />
          {t.backToProfile}
        </Link>
      </div>

      <div>
        <h1 className="text-lg font-semibold tracking-tight">{t.title}</h1>
        <p className="text-sm text-muted-foreground">{t.versionCount(versions.length)}</p>
      </div>

      {versions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.empty}</p>
      ) : (
        <div className="space-y-3">
          {versions.map((version, index) => (
            <div key={version.id} className="rounded-xl border bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{d.common.versionLabel(version.version_number)}</span>
                {index === 0 && (
                  <Badge className="h-4 px-1.5 py-0 text-[10px]">{d.history.version.currentBadge}</Badge>
                )}
                {version.locked_at !== null && (
                  <Badge variant="secondary" className="h-4 px-1.5 py-0 text-[10px]">
                    {t.sentToAi}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {t.startedAt(when(version.created_at))} · {t.modifiedAt(when(version.updated_at))}
              </p>

              {version.bio && (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/80">
                  {version.bio}
                </p>
              )}

              {version.facts.length > 0 && (
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">{t.factCount(version.facts.length)}</p>
                  <ul className="list-disc space-y-0.5 pl-5 text-sm text-foreground/80">
                    {version.facts.map((fact) => (
                      <li key={fact.position}>{fact.text}</li>
                    ))}
                  </ul>
                </div>
              )}

              <QaReflections
                pairs={version.qa}
                label={t.qaCount(version.qa.length)}
                unansweredLabel={t.unanswered}
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
