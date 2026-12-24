import type { StackPlace } from "@focus-diff/core/stacks";
import { Ellipsis, GitPullRequest, Layers, MessageSquare } from "lucide-react";
import { memo, useEffect, useRef, type ReactNode } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/dropdown-menu/dropdown-menu";
import { LabelChip } from "@/components/label-chip/label-chip";
import { copyText } from "@/hooks/use-conversation/use-conversation";
import { useNear } from "@/hooks/use-near/use-near";
import { avatar } from "@/utils/avatar/avatar";
import { bridge } from "@/utils/bridge/bridge";
import { cn } from "@/utils/cn/cn";
import type { Queue } from "@/utils/config/config";
import { EVENT_TONES, firstName, STATUS_TONES } from "@/utils/copy/copy";
import type { Actor, Item, PullRequest } from "@/utils/engine/engine";
import { pullMinutes, useLearned } from "@/utils/estimate/estimate";
import { useT } from "@/utils/i18n/i18n";
import { prefetch } from "@/utils/prefetch/prefetch";

const TONE: Record<string, string> = {
  blue: "text-(--panel-link)",
  green: "text-success",
  red: "text-destructive",
  amber: "text-warning",
  purple: "text-violet",
  gray: "",
};

function Part({
  tone = "gray",
  title,
  className,
  children,
}: {
  tone?: string;
  title?: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <span title={title} className={cn("flex min-w-0 shrink-0 items-center whitespace-nowrap", TONE[tone], className)}>
      <span className="px-1.5 text-muted-foreground" aria-hidden>
        ·
      </span>
      {children}
    </span>
  );
}

function Avatar({ actor }: { actor: Actor }) {
  return (
    <span
      className="relative grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-foreground/8 text-footnote font-bold text-muted-foreground"
      aria-hidden
    >
      {(actor?.login ?? "?").charAt(0).toUpperCase()}
      {actor?.avatarUrl ? (
        <img
          src={avatar(actor.avatarUrl)}
          alt=""
          width={24}
          height={24}
          decoding="async"
          className="absolute inset-0 size-full"
          referrerPolicy="no-referrer"
        />
      ) : null}
    </span>
  );
}

const ORDER = [
  "rerequest",
  "reply",
  "mention",
  "changes",
  "approved",
  "commits",
  "ci-failed",
  "conflict",
  "comment",
] as const;
const rank = (kind: string) => ORDER.findIndex((k) => k === kind);

const age = (since: number) => Date.now() - since;

const LABELS = 3;

function Labels({ labels, near }: { labels: PullRequest["labels"]["nodes"]; near: boolean }) {
  const t = useT();
  const shown = near ? labels.slice(0, LABELS) : [];
  const more = labels.length - LABELS;
  return (
    <span className="flex h-[18px] min-w-0 gap-1 overflow-hidden" title={t.list(labels.map((l) => l.name))}>
      <span className="sr-only">{t("manage.labels")}: </span>
      {shown.map((label) => (
        <LabelChip key={label.name} label={label} className="h-[18px] px-1.5" />
      ))}
      {more > 0 ? (
        <span className="shrink-0 px-0.5 text-subheadline leading-[18px] text-muted-foreground tabular-nums">
          +{more}
        </span>
      ) : null}
    </span>
  );
}

type Props = {
  item: Item;
  queue: Queue;
  unread: boolean;
  arriving: boolean;
  onOpen: (item: Item, from?: DOMRect) => void;
  onDismiss: (item: Item) => void;
  onArrived: (prId: string) => void;
  picked: boolean;
  selecting: boolean;
  onPick: (item: Item, on: boolean, range?: boolean) => void;
  pending?: boolean;
  onHover?: (id: string | null) => void;
  stack?: StackPlace | undefined;
  first?: boolean;
};

export const PullRow = memo(function PullRow({
  item,
  queue,
  unread,
  arriving,
  onOpen,
  onDismiss,
  onArrived,
  picked,
  selecting,
  onPick,
  pending = false,
  onHover,
  stack,
  first = true,
}: Props) {
  const { pr } = item;
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const near = useNear(ref, first || arriving);
  const intent = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ahead = () => void prefetch(pr.id, pr.repository.nameWithOwner, pr.number, pr.updatedAt);

  useEffect(() => {
    if (!arriving) return;
    const el = ref.current!;
    el.classList.remove("arrive");
    el.getBoundingClientRect();
    el.classList.add("arrive");
    const done = () => {
      el.classList.remove("arrive");
      onArrived(pr.id);
    };
    el.addEventListener("animationend", done, { once: true });
    return () => {
      el.removeEventListener("animationend", done);
    };
  }, [arriving, onArrived, pr.id]);

  const news = item.events.filter((e) => e.kind !== "new");
  const latest = item.events.reduce<Item["events"][number] | null>((a, e) => (!a || e.at > a.at ? e : a), null);
  const kinds = [...new Set(news.map((e) => e.kind))].toSorted((a, b) => rank(a) - rank(b));
  const waiting = item.waitingSince ? age(item.waitingSince) : 0;
  const late = queue.kind === "review" && queue.staleHours > 0 && waiting > queue.staleHours * 3_600_000;
  const mine = queue.kind === "authored";
  const when =
    queue.kind === "merged" && pr.mergedAt ? Date.parse(pr.mergedAt) : (latest?.at ?? Date.parse(pr.updatedAt));

  const teams = item.viaTeams?.length && kinds.length === 0 ? item.viaTeams : [];
  const ci = (item.ci === "FAILURE" || item.ci === "ERROR") && !kinds.includes("ci-failed");
  const status = item.status && item.status !== "MENTIONED" && kinds.length === 0 ? item.status : null;
  const waited = t.since(0, Math.max(waiting, 3_600_000));
  const learned = useLearned();
  const above = Boolean(stack && stack.index > 0);
  const last = stack?.index === (stack?.size ?? 0) - 1;
  const minutes = queue.kind === "review" && pr.changedFiles ? pullMinutes(pr, learned) : null;

  return (
    <div
      ref={ref}
      data-picked={picked || undefined}
      data-pending={pending || undefined}
      data-selecting={selecting || undefined}
      onPointerEnter={() => onHover?.(pr.id)}
      onPointerLeave={() => onHover?.(null)}
      className={cn(
        "group relative isolate rounded-[8px]",
        above && "ml-5 rounded-none bg-violet/8",
        stack?.index === 1 && "rounded-t-[8px]",
        above && last && "rounded-b-[8px]",
      )}
    >
      {near ? (
        <>
          {" "}
          <div
            aria-hidden
            onClick={(e) => {
              onPick(item, !picked, e.shiftKey);
            }}
            onMouseDown={(e) => {
              if (e.shiftKey) e.preventDefault();
            }}
            className="absolute inset-y-0 left-0 z-10 w-11 cursor-default"
          />
          <input
            type="checkbox"
            tabIndex={-1}
            checked={picked}
            onChange={(e) => {
              onPick(item, e.target.checked);
            }}
            aria-label={t("panel.select", { title: pr.title })}
            className="pointer-events-none absolute top-3 left-[18px] z-10 m-0 size-4 cursor-default accent-(--primary) opacity-0 group-hover:opacity-100 group-has-[[data-row]:focus-visible]:opacity-100 group-data-pending:opacity-100 group-data-picked:opacity-100 group-data-selecting:opacity-100"
          />
        </>
      ) : null}
      <button
        type="button"
        data-row
        aria-keyshortcuts="x"
        onClick={(e) => {
          onOpen(item, e.currentTarget.getBoundingClientRect());
        }}
        onPointerEnter={() => {
          intent.current = setTimeout(ahead, 120);
        }}
        onPointerLeave={() => {
          clearTimeout(intent.current);
        }}
        onFocus={ahead}
        className={cn(
          "relative flex w-full cursor-default items-start gap-2.5 rounded-[8px] py-2 pr-2.5 pl-3.5 text-left transition-colors duration-100 outline-none group-hover:bg-foreground/6 group-data-pending:bg-primary/8! group-data-picked:bg-primary/15! focus-visible:bg-foreground/8 active:bg-foreground/9",
        )}
      >
        {stack?.index === 1 ? (
          <span
            data-rail
            className="absolute top-0 left-[5px] h-5 w-2.5 rounded-bl-[8px] border-b-2 border-l-2 border-violet/40"
            aria-hidden
          />
        ) : above ? (
          <span data-rail className="absolute top-0 left-[25px] h-2 w-0.5 bg-violet/40" aria-hidden />
        ) : null}
        {stack && !last ? (
          <span data-rail className="absolute top-8 bottom-0 left-[25px] w-0.5 bg-violet/40" aria-hidden />
        ) : null}
        {unread ? (
          <span
            data-dot
            className={cn(
              "absolute rounded-full bg-primary",
              above ? "top-1.5 left-3 z-10 size-2 ring-2 ring-(--panel-raised)" : "top-4 left-1 size-1.5",
            )}
            aria-hidden
          />
        ) : null}
        {unread ? <span className="sr-only">{t("panel.unread")}</span> : null}
        <span className="contents group-hover:[&>*]:invisible group-has-[[data-row]:focus-visible]:[&>*]:invisible group-data-pending:[&>*]:invisible group-data-picked:[&>*]:invisible group-data-selecting:[&>*]:invisible">
          {near ? (
            mine ? (
              <span
                className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground/8 text-muted-foreground"
                aria-hidden
              >
                <GitPullRequest className="size-3.5" />
              </span>
            ) : (
              <Avatar actor={pr.author} />
            )
          ) : (
            <span className="size-6 shrink-0" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className={cn(
              "line-clamp-2 text-body leading-[1.35] [overflow-wrap:anywhere]",
              unread ? "font-semibold" : "font-medium",
              pr.isDraft && "text-muted-foreground",
            )}
          >
            {pr.title}
          </span>
          <span
            className="flex h-[18px] min-w-0 flex-wrap items-center overflow-hidden text-callout leading-[18px] text-muted-foreground"
            title={teams.length > 0 ? t("panel.askedOf", { teams: t.list(teams) }) : undefined}
          >
            {near ? (
              <>
                {" "}
                <span className="shrink-0 tabular-nums">#{pr.number}</span>
                {stack ? (
                  <Part
                    tone="purple"
                    className="gap-1 tabular-nums"
                    title={t("panel.stackPlaceTip", { index: stack.index + 1, total: stack.size })}
                  >
                    <Layers className="size-3.5" aria-hidden />
                    <span className="sr-only">
                      {t("panel.stackPlaceTip", { index: stack.index + 1, total: stack.size })}
                    </span>
                    <span aria-hidden>{t("panel.stackPlace", { index: stack.index + 1, total: stack.size })}</span>
                  </Part>
                ) : null}
                {!mine && pr.author ? (
                  <Part className="max-w-[16ch]">
                    <span className="truncate">{pr.author.login}</span>
                  </Part>
                ) : null}
                {minutes === null ? null : (
                  <Part
                    className="text-foreground tabular-nums"
                    title={t("panel.aboutToReview", { time: t.duration(minutes).replace(/^~/u, "") })}
                  >
                    {t.duration(minutes)}
                  </Part>
                )}
                {queue.kind === "merged" && pr.mergedBy ? (
                  <Part>{t("panel.mergedBy", { name: firstName(pr.mergedBy, t) })}</Part>
                ) : null}
                {late ? (
                  <Part tone="amber" title={t("panel.waitingTip", { time: waited })}>
                    {t("panel.waiting", { time: waited })}
                  </Part>
                ) : null}
                {kinds.slice(0, 2).map((k) => (
                  <Part key={k} tone={EVENT_TONES[k]} title={t(`events.long.${k}`)}>
                    {t(`events.tag.${k}`)}
                  </Part>
                ))}
                {status ? (
                  <Part tone={STATUS_TONES[status]} title={t(`events.statusLong.${status}`)}>
                    {t(`events.status.${status}`)}
                  </Part>
                ) : null}
                {ci ? <Part tone="red">{t("panel.ciFailed")}</Part> : null}
                {teams.length > 0 ? (
                  <Part className="max-w-[24ch]">
                    <span className="truncate">
                      {t("panel.via", { team: teams[0]!.split("/")[1]! })}
                      {teams.length > 1 ? ` +${teams.length - 1}` : ""}
                    </span>
                  </Part>
                ) : null}
              </>
            ) : null}
          </span>
          {pr.labels.nodes.length > 0 ? <Labels labels={pr.labels.nodes} near={near} /> : null}
        </span>
        <span className="flex min-w-10 shrink-0 flex-col items-end gap-1 text-callout leading-[18px] whitespace-nowrap text-muted-foreground tabular-nums">
          {near ? (
            <>
              {" "}
              <span>{t.since(when)}</span>
              {pr.comments ? (
                <span
                  className="inline-flex items-center gap-1 group-focus-within:invisible group-hover:invisible"
                  aria-label={t("common.comments", { count: pr.comments })}
                >
                  <MessageSquare className="size-3.5" aria-hidden />
                  {pr.comments}
                </span>
              ) : null}
            </>
          ) : null}
        </span>
      </button>
      {near ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="absolute right-2 bottom-1.5 grid size-6 cursor-default place-items-center rounded-[6px] text-muted-foreground opacity-0 focus-ring outline-none group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-foreground/8 data-[popup-open]:bg-foreground/8 data-[popup-open]:opacity-100"
            aria-label={t("panel.more", { title: pr.title })}
          >
            <Ellipsis className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => void bridge.openUrl(pr.url)}>{t("panel.openOnGitHub")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void copyText(pr.url)}>{t("panel.copyLink")}</DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                onDismiss(item);
              }}
            >
              {queue.kind === "merged" ? t("panel.markSeen") : t("panel.ignore")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
});
