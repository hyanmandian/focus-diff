import { AppWindow, ChevronLeft, ChevronRight, ExternalLink, FileText, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Face } from "@/components/avatar/avatar";
import { Badge } from "@/components/badge/badge";
import { Button } from "@/components/button/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/dialog/dialog";
import { Prose } from "@/components/prose/prose";
import { Skeleton } from "@/components/skeleton/skeleton";
import { excerpt, safePage, useArtifacts, type Artifact } from "@/utils/artifacts/artifacts";
import { bridge } from "@/utils/bridge/bridge";
import { cn } from "@/utils/cn/cn";
import type { Details } from "@/utils/details/details";
import { errorText } from "@/utils/error/error";
import { useT } from "@/utils/i18n/i18n";
import { preview } from "@/utils/writer/writer";

const LIGHT = 300_000;

function Page({ artifact, className, still }: { artifact: Artifact; className: string; still?: boolean }) {
  const page = useMemo(() => safePage(artifact.body), [artifact.body]);
  return (
    <iframe
      title={artifact.name}
      sandbox={still ? "" : "allow-top-navigation-by-user-activation"}
      srcDoc={page}
      inert={still}
      loading={still ? "lazy" : "eager"}
      className={cn("border-0 bg-white", className)}
    />
  );
}

function Text({ artifact, repo }: { artifact: Artifact; repo: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const ask = async () => {
      try {
        const rendered = await preview(artifact.body, repo);
        if (live) setHtml(rendered);
      } catch (e) {
        if (live) setError(errorText(e));
      }
    };
    void ask();
    return () => {
      live = false;
    };
  }, [artifact.body, repo]);
  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto max-w-[75ch] px-8 py-6">
        {error ? (
          <p role="alert" className="text-body text-destructive">
            {error}
          </p>
        ) : html === null ? (
          <div aria-busy="true" className="flex flex-col gap-3">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
        ) : (
          <Prose html={html} />
        )}
      </div>
    </div>
  );
}

function Origin({ artifact }: { artifact: Artifact }) {
  const t = useT();
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-callout text-muted-foreground">
      <Face actor={artifact.by} className="size-4" />
      <span className="truncate">
        {artifact.by?.login ?? t("common.someone")} · {t.ago(Date.parse(artifact.at))}
      </span>
      {artifact.outdated ? <Badge variant="secondary">{t("review.artifactOutdated")}</Badge> : null}
    </span>
  );
}

function Card({ artifact, onOpen }: { artifact: Artifact; onOpen: () => void }) {
  const Icon = artifact.kind === "page" ? AppWindow : FileText;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group/artifact flex min-w-0 cursor-default flex-col overflow-hidden rounded-xl border bg-card text-left focus-ring outline-none"
    >
      <span aria-hidden className="relative block h-32 w-full overflow-hidden border-b bg-muted/40">
        {artifact.kind === "text" ? (
          <span className="block p-4 text-callout leading-(--type-reading-leading) whitespace-pre-line text-muted-foreground">
            {excerpt(artifact.body)}
          </span>
        ) : artifact.body.length <= LIGHT ? (
          <Page
            still
            artifact={artifact}
            className="pointer-events-none absolute top-0 left-0 h-[250%] w-[250%] origin-top-left scale-40"
          />
        ) : (
          <AppWindow className="absolute inset-0 m-auto size-8 text-(--label-tertiary)" />
        )}
      </span>
      <span className="flex flex-col gap-1 px-4 py-3 transition-colors duration-(--duration-fast) group-hover/artifact:bg-fill">
        <span className="flex items-center gap-1.5 text-body font-semibold">
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{artifact.name}</span>
        </span>
        <Origin artifact={artifact} />
      </span>
    </button>
  );
}

function Reader({
  artifacts,
  number,
  repo,
  onPick,
  onClose,
}: {
  artifacts: Artifact[];
  number: number | null;
  repo: string;
  onPick: (number: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const at = artifacts.findIndex((a) => a.number === number);
  const artifact = artifacts[at];
  const step = (by: number) => {
    onPick(artifacts[at + by]!.number);
  };
  return (
    <Dialog open={artifact !== undefined} onOpenChange={onClose}>
      <DialogContent className="h-[calc(100vh-1.5rem)] w-[min(1180px,calc(100%-2rem))] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0">
        {artifact ? (
          <>
            <header className="flex items-center gap-2 border-b py-2 pr-2 pl-5">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <DialogTitle className="truncate">{artifact.name}</DialogTitle>
                <Origin artifact={artifact} />
              </div>
              {artifacts.length > 1 ? (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("review.artifactPrevious")}
                    disabled={at === 0}
                    onClick={() => {
                      step(-1);
                    }}
                  >
                    <ChevronLeft />
                  </Button>
                  <span className="text-callout text-muted-foreground tabular-nums">
                    {at + 1}/{artifacts.length}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("review.artifactNext")}
                    disabled={at === artifacts.length - 1}
                    onClick={() => {
                      step(1);
                    }}
                  >
                    <ChevronRight />
                  </Button>
                </>
              ) : null}
              <Button variant="secondary" onClick={() => void bridge.openUrl(artifact.url)}>
                <ExternalLink /> {t("review.openOnGitHub")}
              </Button>
              <Button variant="ghost" size="icon" aria-label={t("shared.close")} onClick={onClose}>
                <X />
              </Button>
            </header>
            {artifact.kind === "page" ? (
              <Page key={artifact.number} artifact={artifact} className="size-full" />
            ) : (
              <Text key={artifact.number} artifact={artifact} repo={repo} />
            )}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function ArtifactsSection({ details }: { details: Details }) {
  const t = useT();
  const artifacts = useArtifacts(details);
  const [open, setOpen] = useState<number | null>(null);
  if (artifacts.length === 0) return null;
  return (
    <section aria-labelledby="artifacts" className="flex flex-col gap-3">
      <h2 id="artifacts" className="text-headline font-bold">
        {t("review.artifacts")}{" "}
        <span className="font-normal text-muted-foreground tabular-nums">{artifacts.length}</span>
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
        {artifacts.map((artifact) => (
          <Card
            key={artifact.number}
            artifact={artifact}
            onOpen={() => {
              setOpen(artifact.number);
            }}
          />
        ))}
      </div>
      <Reader
        artifacts={artifacts}
        number={open}
        repo={`${details.owner}/${details.repo}`}
        onPick={setOpen}
        onClose={() => {
          setOpen(null);
        }}
      />
    </section>
  );
}
