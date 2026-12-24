import { Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Face } from "@/components/avatar/avatar";
import { Button } from "@/components/button/button";
import { blameLine, type Blamed } from "@/utils/blame/blame";
import { bridge } from "@/utils/bridge/bridge";
import type { Source } from "@/utils/contents/contents";
import { firstName } from "@/utils/copy/copy";
import { errorText } from "@/utils/error/error";
import { useT } from "@/utils/i18n/i18n";

type Answer = { state: "asking" } | { state: "told"; blamed: Blamed | null } | { state: "failed"; message: string };

const link = (url: string, text: string, className?: string) => (
  <Button variant="link" className={className} onClick={() => void bridge.openUrl(url)}>
    {text}
  </Button>
);

export function BlameView({
  source,
  path,
  line,
  before,
  onClose,
}: {
  source: Source;
  path: string;
  line: number;
  before: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [answer, setAnswer] = useState<Answer>({ state: "asking" });
  useEffect(() => {
    let gone = false;
    const ask = async () => {
      try {
        const sha = before ? await source.base() : source.head;
        const blamed = await blameLine(source.repo, sha, path, line);
        if (!gone) setAnswer({ state: "told", blamed });
      } catch (e) {
        if (!gone) setAnswer({ state: "failed", message: errorText(e) });
      }
    };
    void ask();
    return () => {
      gone = true;
    };
  }, [source, path, line, before]);
  const blamed = answer.state === "told" ? answer.blamed : null;
  return (
    <section
      aria-label={t("diff.blameOf", { line: String(line) })}
      aria-busy={answer.state === "asking"}
      className="mx-3 my-2 flex max-w-3xl items-start gap-2 rounded-xl border bg-card p-3 font-sans text-body text-card-foreground shadow-sm select-none"
    >
      <output className="flex min-w-0 flex-1 gap-2">
        {answer.state === "asking" ? (
          <span className="flex items-center gap-2 text-callout text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden /> {t("diff.blameAsking")}
          </span>
        ) : answer.state === "failed" ? (
          <span className="text-callout text-destructive">{answer.message}</span>
        ) : blamed ? (
          <>
            <Face actor={blamed.author} className="mt-0.5" />
            <span className="flex min-w-0 flex-col">
              <span className="selectable [overflow-wrap:anywhere]">{blamed.headline}</span>
              <span className="flex flex-wrap items-center gap-x-1.5 text-callout text-muted-foreground">
                <span className="font-medium text-foreground">{firstName(blamed.author, t)}</span>
                <span aria-hidden>·</span> {t.since(Date.parse(blamed.at))}
                <span aria-hidden>·</span>
                {link(blamed.url, blamed.oid.slice(0, 7), "h-auto px-0 font-mono text-subheadline")}
                {blamed.pull ? (
                  <>
                    <span aria-hidden>·</span>
                    {link(blamed.pull.url, `#${blamed.pull.number}`, "h-auto px-0 text-callout")}
                  </>
                ) : null}
              </span>
            </span>
          </>
        ) : (
          <span className="text-callout text-muted-foreground">{t("diff.blameNobody")}</span>
        )}
      </output>
      <Button
        variant="ghost"
        size="icon-xs"
        className="-mt-0.5 -mr-1 shrink-0 text-muted-foreground"
        aria-label={t("diff.blameClose")}
        onClick={onClose}
      >
        <X />
      </Button>
    </section>
  );
}
