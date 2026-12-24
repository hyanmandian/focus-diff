import { ArrowDown, ArrowDownToLine, ArrowLeft, Check, Copy, Loader2, Pencil, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AiAnswer } from "@/components/ai-answer/ai-answer";
import { ArtifactsSection } from "@/components/artifacts/artifacts";
import { AskAi } from "@/components/ask-ai/ask-ai";
import { Face } from "@/components/avatar/avatar";
import { Button } from "@/components/button/button";
import { Checks } from "@/components/checks/checks";
import { CommitsSection } from "@/components/commits/commits";
import { Hidden } from "@/components/hidden/hidden";
import { MergeBox } from "@/components/merge-box/merge-box";
import { Prose } from "@/components/prose/prose";
import { PullState } from "@/components/pull-state/pull-state";
import { ACTIONS, CommentMenu, ReactionList, ReactionPicker, useReactions } from "@/components/said/said";
import { Sidebar } from "@/components/sidebar/sidebar";
import { StackCard } from "@/components/stack-card/stack-card";
import { Composer, ThreadView } from "@/components/thread/thread";
import { TimelineRow } from "@/components/timeline/timeline";
import { ToggleGroup, ToggleGroupItem } from "@/components/toggle-group/toggle-group";
import { Windowed } from "@/components/windowed/windowed";
import { copyText, useConversationApi } from "@/hooks/use-conversation/use-conversation";
import type { Pull } from "@/hooks/use-pull/use-pull";
import type { Stack } from "@/hooks/use-stack/use-stack";
import { PROVIDERS, type AiReview } from "@/utils/ai/ai";
import { cn } from "@/utils/cn/cn";
import type { Range } from "@/utils/commits/commits";
import type { Config } from "@/utils/config/config";
import type { Conversation, ConversationEntry } from "@/utils/conversation/conversation";
import { firstName } from "@/utils/copy/copy";
import type { Details, Entry } from "@/utils/details/details";
import { errorText } from "@/utils/error/error";
import { holdCentered } from "@/utils/hold-centered/hold-centered";
import { useT } from "@/utils/i18n/i18n";
import type { Thread } from "@/utils/review/review";
import type { StackPull } from "@/utils/stack/stack";
import { inOrder } from "@/utils/timeline/timeline";
import { typed } from "@/utils/typing/typing";
import { quote } from "@/utils/writing/writing";

const REVIEW_STATE = {
  APPROVED: "text-success",
  CHANGES_REQUESTED: "text-destructive",
  COMMENTED: "text-muted-foreground",
  PENDING: "text-muted-foreground",
  DISMISSED: "text-muted-foreground",
} as const;
type ReviewState = keyof typeof REVIEW_STATE;
const isReviewState = (state: string): state is ReviewState => state in REVIEW_STATE;

function ReviewSummary({
  by,
  project,
  review,
  reviewing,
  error,
  onStop,
  onJump,
}: {
  by: string;
  project: boolean;
  review: AiReview | null;
  reviewing: boolean;
  error: string | null;
  onStop: () => void;
  onJump: (path: string, line: number | null) => void;
}) {
  const t = useT();
  if (!review && !reviewing && !error) return null;
  const elsewhere = review?.findings.filter((f) => !f.inDiff) ?? [];
  const onLines = (review?.findings.length ?? 0) - elsewhere.length;
  return (
    <section
      aria-labelledby="ai-review"
      className="flex flex-col gap-2 rounded-xl border bg-muted/40 p-3"
      aria-busy={reviewing}
    >
      <h3 id="ai-review" className="flex items-center gap-2 text-headline font-bold">
        {t("review.aiReviewHeading")}
        <span className="font-normal text-muted-foreground">{t("review.by", { name: by })}</span>
        {reviewing ? (
          <>
            <Loader2
              className="ml-auto size-3.5 animate-spin text-muted-foreground"
              aria-label={t("review.reviewing")}
            />
            <Button variant="outline" size="xs" onClick={onStop}>
              <Square className="size-2.5 fill-current" aria-hidden /> {t("review.stop")}
            </Button>
          </>
        ) : null}
      </h3>
      {error ? (
        <p className="text-callout text-destructive" role="alert">
          {error}
        </p>
      ) : !reviewing && review ? (
        <>
          {review.summary ? <AiAnswer text={review.summary} /> : null}
          <p className="text-callout text-muted-foreground">
            {review.findings.length > 0
              ? elsewhere.length > 0
                ? t("review.onDiffElsewhere", { count: onLines, elsewhere: elsewhere.length })
                : t("review.onDiff", { count: onLines })
              : t("review.nothingWorth")}
            {review.note
              ? ` ${review.note}${review.note.endsWith(".") ? "" : "."}`
              : review.project
                ? ` ${t("review.readProject")}`
                : ""}
          </p>
          {elsewhere.map((f) => (
            <div key={`${f.path}:${f.line}:${f.body}`} className="rounded-lg border bg-background p-2">
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 truncate font-mono text-subheadline text-muted-foreground">
                  {f.path}:{f.line}
                </p>
                <Button
                  variant="ghost"
                  size="xs"
                  className="shrink-0"
                  onClick={() => {
                    onJump(f.path, null);
                  }}
                  aria-label={t("review.showInDiff", { path: f.path })}
                >
                  <ArrowDownToLine /> {t("review.goToFile")}
                </Button>
              </div>
              <div className="mt-1">
                <AiAnswer text={f.body} />
              </div>
            </div>
          ))}
        </>
      ) : (
        <p className="text-callout text-muted-foreground">
          {project ? t("review.readingProject") : t("review.readingDiff")}
        </p>
      )}
    </section>
  );
}

type Props = {
  config: Config | null;
  details: Details;
  conversation?: Conversation | null;
  review: AiReview | null;
  reviewing: boolean;
  reviewError: string | null;
  onStopReview: () => void;
  onJump: (path: string, line: number | null) => void;
  threads: Thread[];
  onReply: (thread: Thread, body: string) => Promise<void>;
  onResolve: (thread: Thread, resolved: boolean) => Promise<void>;
  onComment: (body: string) => Promise<string | undefined>;
  pull: Pull;
  me: string | null;
  onOpenRange: (range: Range) => void;
  hasFile: (path: string) => boolean;
  say: (message: string) => void;
  stack?: Stack | null | undefined;
  onPickStack?: (pull: StackPull) => void;
};

function Where({ path, line, onJump }: { path: string; line: number | null; onJump: Props["onJump"] }) {
  const t = useT();
  return (
    <div className="mb-1.5 flex items-center gap-2">
      <p className="min-w-0 flex-1 truncate font-mono text-subheadline text-muted-foreground">
        {path}
        {line ? `:${line}` : ""}
      </p>
      <Button
        variant="ghost"
        size="xs"
        className="shrink-0"
        onClick={() => {
          onJump(path, line);
        }}
        aria-label={line ? t("review.showLineInDiff", { path, line: String(line) }) : t("review.showInDiff", { path })}
      >
        <ArrowDownToLine /> {line ? t("review.goToLine") : t("review.goToFile")}
      </Button>
    </div>
  );
}

const GIVE_UP = 15_000;

function AddComment({
  pull,
  onComment,
  quoted,
  onQuoted,
}: {
  pull: string;
  onComment: Props["onComment"];
  quoted: string | null;
  onQuoted: () => void;
}) {
  const t = useT();
  useEffect(() => {
    if (quoted !== null) onQuoted();
  }, [quoted, onQuoted]);
  return (
    <Composer
      placeholder={t("review.commentOnPull")}
      submitLabel={t("review.comment")}
      initial={quoted ?? ""}
      keep={`comment:${pull}`}
      autoFocus={quoted !== null}
      onSubmit={async (body) => {
        await onComment(body);
      }}
    />
  );
}

function Words({
  html,
  body,
  editing,
  keep,
  onSave,
  onDone,
  className,
}: {
  keep: string;
  html: string;
  body?: string | undefined;
  editing: boolean;
  onSave: (body: string) => Promise<void>;
  onDone: () => void;
  className?: string | undefined;
}) {
  const t = useT();
  if (editing && body !== undefined)
    return (
      <div className={cn("mt-1", className)}>
        <Composer
          placeholder={t("review.commentPlaceholder")}
          submitLabel={t("review.save")}
          initial={body}
          keep={keep}
          onSubmit={async (text) => {
            await onSave(text);
            onDone();
          }}
          onCancel={onDone}
        />
      </div>
    );
  return html.trim() ? <Prose html={html} className={className} /> : null;
}

type Said = Entry & Partial<ConversationEntry>;

function partsOf(entry: Said, byComment: Map<string, Thread>) {
  if (entry.kind !== "review") return [];
  return entry.comments.flatMap((c): Array<{ key: string; comment: typeof c; thread: Thread | null }> => {
    const thread = byComment.get(c.id);
    if (!thread) return [{ key: c.id, comment: c, thread: null }];
    return thread.comments[0]?.id === c.id ? [{ key: c.id, comment: c, thread }] : [];
  });
}

const ONLY = ["all", "unresolved", "mine"] as const;
type Only = (typeof ONLY)[number];

const wanted = (thread: Thread | null, only: Only, me: string | null) =>
  only === "all" ||
  (thread !== null && (only === "unresolved" ? !thread.resolved : thread.comments.some((c) => c.author?.login === me)));

const isMine = (entry: Said, me: string | null) => me !== null && entry.author?.login === me;

const inFilter = (entry: Said, byComment: Map<string, Thread>, only: Only, me: string | null) =>
  only === "all" ||
  (only === "mine" && isMine(entry, me)) ||
  partsOf(entry, byComment).some(({ thread }) => wanted(thread, only, me));

const saysNothing = (entry: Said, byComment: Map<string, Thread>) =>
  entry.kind === "review" &&
  entry.state === "COMMENTED" &&
  !entry.html.trim() &&
  partsOf(entry, byComment).length === 0;

function EntryView({
  entry,
  byComment,
  only,
  me,
  onJump,
  onReply,
  onResolve,
  onQuote,
}: {
  entry: Said;
  byComment: Map<string, Thread>;
  only: Only;
  me: string | null;
  onQuote: (text: string) => void;
} & Pick<Props, "onJump" | "onReply" | "onResolve">) {
  const t = useT();
  const api = useConversationApi();
  const [editing, setEditing] = useState(() => typed(`edit:${entry.id}`) !== null);
  const [reactions, toggle] = useReactions(entry.id, entry.reactions ?? []);
  const words = entry.body;
  const whole = only === "mine" && isMine(entry, me);
  const parts = partsOf(entry, byComment).filter(({ thread }) => whole || wanted(thread, only, me));
  const said = entry.kind === "comment" || entry.html.trim() || editing;
  return (
    <article className="group/said -m-2 flex scroll-mt-16 gap-2.5 rounded-[10px] p-2">
      <Face actor={entry.author} className="mt-0.5 size-6" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-0.5">
          <p className="min-w-0 flex-1 text-callout text-muted-foreground">
            <span className="font-medium text-foreground">{firstName(entry.author, t)}</span>
            {entry.kind === "review" && isReviewState(entry.state) ? (
              <span className={cn("ml-1", REVIEW_STATE[entry.state])}>{t(`review.did.${entry.state}`)}</span>
            ) : null}{" "}
            · {t.since(Date.parse(entry.at))}
            {entry.edited ? ` · ${t("review.edited")}` : ""}
          </p>
          {api ? (
            <span className={ACTIONS}>
              {said && entry.canReact ? <ReactionPicker reactions={reactions} onToggle={toggle} /> : null}
              <CommentMenu
                url={entry.url}
                onQuote={
                  words
                    ? () => {
                        onQuote(quote(words));
                      }
                    : undefined
                }
                onEdit={
                  entry.canEdit && entry.body !== undefined
                    ? () => {
                        setEditing(true);
                      }
                    : undefined
                }
                onDelete={
                  entry.kind === "comment" && entry.canDelete ? () => void api.deleteEntry(entry.id) : undefined
                }
              />
            </span>
          ) : null}
        </div>
        <Hidden id={entry.id} reason={said && !editing ? entry.hidden : null}>
          <Words
            html={entry.html}
            body={entry.body}
            editing={editing}
            keep={`edit:${entry.id}`}
            className="mt-1"
            onSave={async (body) => {
              await api?.editEntry(entry.kind, entry.id, body);
            }}
            onDone={() => {
              setEditing(false);
            }}
          />
          {said ? (
            <ReactionList reactions={reactions} canReact={Boolean(api && entry.canReact)} onToggle={toggle} />
          ) : null}
        </Hidden>
        {parts.map(({ key, comment: c, thread }) =>
          thread ? (
            <div key={key} className="mt-2">
              <Where path={thread.path} line={thread.line || null} onJump={onJump} />
              <ThreadView
                thread={thread}
                className="mx-0 my-0 max-w-none"
                onReply={(body) => onReply(thread, body)}
                onResolve={(resolved) => onResolve(thread, resolved)}
              />
            </div>
          ) : (
            <div key={key} className="mt-2 rounded-lg border p-2">
              <Where path={c.path} line={c.line} onJump={onJump} />
              <Hidden id={c.id} reason={c.hidden}>
                <Prose html={c.html} />
              </Hidden>
            </div>
          ),
        )}
      </div>
    </article>
  );
}

const MANY = 10;
const ESTIMATE = { entry: 120, event: 20 };

function Branch({ name }: { name: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const timer = copied
      ? setTimeout(() => {
          setCopied(false);
        }, 1500)
      : undefined;
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);
  const copy = async () => {
    await copyText(name);
    setCopied(true);
  };
  return (
    <span className="inline-flex max-w-full min-w-0 items-center rounded-[6px] bg-fill pl-1.5 text-foreground">
      <span className="selectable truncate font-mono text-subheadline" title={name}>
        {name}
      </span>
      <Button
        variant="ghost"
        size="icon-xs"
        className="shrink-0 text-muted-foreground"
        aria-label={copied ? t("review.branchCopied") : t("review.copyBranch", { name })}
        onClick={() => void copy()}
      >
        {copied ? <Check className="text-success" /> : <Copy />}
      </Button>
    </span>
  );
}

function Heading({ details }: { details: Details }) {
  const t = useT();
  const [beforeWho, afterWho] = t("review.openedBy", {
    who: "\u0000",
    ago: t.ago(Date.parse(details.createdAt)),
  }).split("\u0000");
  return (
    <header className="-mb-3 flex gap-3">
      <Face actor={details.author} className="mt-0.5 size-8" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="selectable text-title2 leading-tight font-bold text-balance [overflow-wrap:anywhere]">
          {details.title} <span className="font-normal text-muted-foreground tabular-nums">#{details.number}</span>
        </h1>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-callout text-muted-foreground">
          <PullState details={details} />
          <span>
            {beforeWho}
            <span className="font-medium text-foreground">{firstName(details.author, t)}</span>
            {afterWho}
          </span>
          <span aria-hidden>·</span>
          <span className="flex min-w-0 items-center gap-1.5">
            <Branch name={details.baseRefName} />
            <ArrowLeft className="size-3.5 shrink-0" aria-label={t("review.from")} />
            <Branch name={details.headRefName} />
          </span>
        </div>
      </div>
    </header>
  );
}

function Description({ details, conversation }: { details: Details; conversation: Conversation | null | undefined }) {
  const t = useT();
  const api = useConversationApi();
  const [editing, setEditing] = useState(() => typed(`edit:${details.id}`) !== null);
  const [reactions, toggle] = useReactions(details.id, conversation?.reactions ?? []);
  const html = conversation?.html ?? details.html;
  return (
    <section aria-labelledby="description" className="rounded-xl border bg-card p-5">
      <h2 id="description" className="sr-only">
        {t("review.description")}
      </h2>
      <div className="float-right -mt-2 -mr-2 ml-2 flex items-center">
        {api && conversation?.canReact ? <ReactionPicker reactions={reactions} onToggle={toggle} /> : null}
        {api && conversation?.canEdit && !editing ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={t("review.editDescription")}
            onClick={() => {
              setEditing(true);
            }}
          >
            <Pencil />
          </Button>
        ) : null}
      </div>
      {editing || html.trim() ? (
        <Words
          html={html}
          body={conversation?.body}
          editing={editing}
          keep={`edit:${details.id}`}
          onSave={async (body) => {
            await api?.editDescription(body);
          }}
          onDone={() => {
            setEditing(false);
          }}
        />
      ) : (
        <Prose html={html} />
      )}
      <ReactionList reactions={reactions} canReact={Boolean(api && conversation?.canReact)} onToggle={toggle} />
    </section>
  );
}

export function Overview({
  config,
  details,
  conversation,
  review,
  reviewing,
  reviewError,
  onStopReview,
  onJump,
  threads,
  onReply,
  onResolve,
  onComment,
  pull,
  me,
  onOpenRange,
  hasFile,
  say,
  stack,
  onPickStack,
}: Props) {
  const t = useT();
  const [quoted, setQuoted] = useState<string | null>(null);
  const clearQuote = useCallback(() => {
    setQuoted(null);
  }, []);
  const entries: Said[] = conversation?.entries ?? details.entries;
  const byComment = useMemo(
    () => new Map(threads.flatMap((thread) => thread.comments.map((c) => [c.id, thread] as const))),
    [threads],
  );
  const [only, setOnly] = useState<Only>("all");
  const items = useMemo(
    () =>
      inOrder(
        entries.filter((entry) => !saysNothing(entry, byComment) && inFilter(entry, byComment, only, me)),
        only === "all" ? pull.events : [],
      ).map((value) => ({
        key: value.kind === "entry" ? value.entry.id : value.event.id,
        value,
        estimate: ESTIMATE[value.kind],
      })),
    [entries, byComment, pull.events, only, me],
  );
  const unresolved = useMemo(() => threads.filter((thread) => !thread.resolved).length, [threads]);
  const [landed, setLanded] = useState<{ id: string } | null>(null);
  const lit = useRef<{ id: string } | null>(null);
  const letGo = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      letGo.current?.();
    },
    [],
  );
  const filter = useRef<HTMLDivElement>(null);
  const resolve: Props["onResolve"] = async (thread, resolved) => {
    await onResolve(thread, resolved);
    if (only !== "unresolved") return;
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        filter.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true });
    });
  };
  useEffect(() => {
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    if (landed !== null && landed !== lit.current) {
      const entry = items.some((item) => item.key === landed.id)
        ? document.querySelector<HTMLElement>(`[data-row="${CSS.escape(landed.id)}"]`)
        : null;
      if (entry) {
        const far = Math.abs(entry.getBoundingClientRect().top) > innerHeight * 2;
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const behavior = still || far ? "auto" : "smooth";
        lit.current = landed;
        entry.scrollIntoView({ behavior, block: "center" });
        letGo.current?.();
        letGo.current = behavior === "auto" ? holdCentered(entry) : null;
        (entry.firstElementChild ?? entry).animate(
          [
            { backgroundColor: "color-mix(in srgb, var(--primary) 16%, transparent)" },
            { backgroundColor: "transparent" },
          ],
          { duration: 1800, delay: still ? 0 : 300, easing: "ease-out" },
        );
      } else {
        giveUp = setTimeout(() => {
          setLanded(null);
        }, GIVE_UP);
      }
    }
    return () => {
      clearTimeout(giveUp);
    };
  }, [landed, items]);
  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 px-8 py-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-8">
        <Heading details={details} />
        {stack && onPickStack ? <StackCard stack={stack} onPick={onPickStack} /> : null}
        <Description details={details} conversation={conversation} />
        <ArtifactsSection details={details} />
        <MergeBox details={details} pull={pull} />
        <Checks pr={details} pull={pull} hasFile={hasFile} onJump={onJump} say={say} />
        <CommitsSection pull={pull} onOpen={onOpenRange} />
        <section aria-labelledby="conversation" className="flex flex-col gap-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="conversation" className="text-headline font-bold">
              {t("review.conversation")}{" "}
              <span className="font-normal text-muted-foreground tabular-nums">{entries.length}</span>
            </h2>
            {items.length > MANY ? (
              <Button
                variant="ghost"
                size="xs"
                className="text-link"
                onClick={() => {
                  setLanded({ id: items.at(-1)!.key });
                }}
              >
                <ArrowDown /> {t("review.jumpToLatest")}
              </Button>
            ) : null}
          </div>
          {entries.length > 1 ? (
            <ToggleGroup
              ref={filter}
              variant="outline"
              size="sm"
              value={[only]}
              onValueChange={(value: string[]) => {
                const next = ONLY.find((o) => o === value[0]);
                if (next) setOnly(next);
              }}
              aria-label={t("review.filterConversation")}
            >
              {ONLY.map((value) => (
                <ToggleGroupItem key={value} value={value}>
                  {t(`review.only.${value}`)}
                  {value === "unresolved" && unresolved > 0 ? <span className="tabular-nums">{unresolved}</span> : null}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
          {pull.older && only === "all" ? (
            <Button
              variant="ghost"
              className="self-start text-muted-foreground"
              onClick={() =>
                void pull.loadOlder().catch((e: unknown) => {
                  say(errorText(e));
                })
              }
            >
              {t("manage.olderEvents")}
            </Button>
          ) : null}
          {items.length > 0 ? (
            <Windowed items={items}>
              {(item) =>
                item.kind === "event" ? (
                  <TimelineRow event={item.event} />
                ) : (
                  <EntryView
                    entry={item.entry}
                    byComment={byComment}
                    only={only}
                    me={me}
                    onJump={onJump}
                    onReply={onReply}
                    onResolve={resolve}
                    onQuote={setQuoted}
                  />
                )
              }
            </Windowed>
          ) : (
            <p className="text-body text-muted-foreground">{t(`review.nothing.${only}`)}</p>
          )}
          <AddComment
            pull={details.id}
            onComment={async (body) => {
              const id = await onComment(body);
              setOnly("all");
              setLanded(id ? { id } : null);
              return id;
            }}
            quoted={quoted}
            onQuoted={clearQuote}
          />
        </section>
      </div>
      <aside className="flex min-w-0 flex-col gap-6" aria-label={t("review.atAGlance")}>
        {config?.ai.provider ? (
          <ReviewSummary
            by={PROVIDERS[config.ai.provider].name}
            project={config.ai.project}
            review={review}
            reviewing={reviewing}
            error={reviewError}
            onStop={onStopReview}
            onJump={onJump}
          />
        ) : null}
        {config ? <AskAi config={config} details={details} /> : null}
        <Sidebar details={details} pull={pull} me={me} onError={say} />
      </aside>
    </div>
  );
}
