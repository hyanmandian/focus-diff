import {
  ExternalLink,
  GitBranch,
  GitPullRequestClosed,
  GitPullRequestDraft,
  GitPullRequestArrow,
  Link,
  LogOut,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/button/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/tooltip/tooltip";
import { copyText } from "@/hooks/use-conversation/use-conversation";
import type { Pull } from "@/hooks/use-pull/use-pull";
import { bridge } from "@/utils/bridge/bridge";
import { cn } from "@/utils/cn/cn";
import type { Details } from "@/utils/details/details";
import { useT } from "@/utils/i18n/i18n";

function Tool({
  icon: Icon,
  word,
  label,
  className,
  onClick,
}: {
  icon: LucideIcon;
  word: string;
  label: string;
  className: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" className={className} aria-label={label} onClick={onClick} />}>
        <Icon />
        {word}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function ToolSection({ className, children }: { className?: string | undefined; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-center not-first:before:mx-0.5 not-first:before:h-3.5 not-first:before:w-px not-first:before:bg-foreground/15",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PullTools({
  pull,
  details,
  className,
  onCopied,
  onLeave,
}: {
  pull: Pull;
  details: Details;
  className: string;
  onCopied: () => void;
  onLeave: (() => void) | null;
}) {
  const t = useT();
  const { allowed, actions } = pull;
  const copy = async () => {
    await copyText(details.url);
    onCopied();
  };
  return (
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a capsule of toolbar buttons, not a form's fieldset (with its legend and min-inline-size)
      role="group"
      aria-label={t("review.pullTools")}
      className="flex h-(--toolbar-item-h) shrink-0 items-center rounded-full bg-fill"
    >
      <ToolSection>
        <Tool
          icon={ExternalLink}
          word={t("review.gitHub")}
          label={t("review.openOnGitHub")}
          className={className}
          onClick={() => void bridge.openUrl(details.url)}
        />
        <Tool
          icon={Link}
          word={t("review.copyLink")}
          label={t("review.copyLink")}
          className={className}
          onClick={() => void copy()}
        />
      </ToolSection>
      {allowed.draft || allowed.close || allowed.reopen || allowed["delete-branch"] ? (
        <ToolSection>
          {allowed.draft ? (
            <Tool
              icon={GitPullRequestDraft}
              word={t("manage.draftWord")}
              label={t("manage.convertToDraft")}
              className={className}
              onClick={() => void actions.draft()}
            />
          ) : null}
          {allowed.close ? (
            <Tool
              icon={GitPullRequestClosed}
              word={t("manage.closeWord")}
              label={`${t("manage.close")}…`}
              className={className}
              onClick={() => void actions.close()}
            />
          ) : null}
          {allowed.reopen ? (
            <Tool
              icon={GitPullRequestArrow}
              word={t("manage.reopenWord")}
              label={t("manage.reopen")}
              className={className}
              onClick={() => void actions.reopen()}
            />
          ) : null}
          {allowed["delete-branch"] ? (
            <Tool
              icon={GitBranch}
              word={t("manage.deleteBranch")}
              label={`${t("manage.deleteBranch")}…`}
              className={className}
              onClick={() => void actions.deleteBranch()}
            />
          ) : null}
        </ToolSection>
      ) : null}
      {onLeave ? (
        <ToolSection>
          <Tool
            icon={LogOut}
            word={t("review.leaveWord")}
            label={t("review.leaveMenu")}
            className={className}
            onClick={onLeave}
          />
        </ToolSection>
      ) : null}
    </div>
  );
}
