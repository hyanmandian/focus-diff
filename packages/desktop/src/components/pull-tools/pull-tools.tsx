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
  label,
  className,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  className: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon" className={className} aria-label={label} onClick={onClick} />}
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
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
      <Tool
        icon={ExternalLink}
        label={t("review.openOnGitHub")}
        className={className}
        onClick={() => void bridge.openUrl(details.url)}
      />
      <Tool
        icon={Link}
        label={t("review.copyLink")}
        className={cn(className, "@max-[1000px]:hidden")}
        onClick={() => void copy()}
      />
      {allowed.draft ? (
        <Tool
          icon={GitPullRequestDraft}
          label={t("manage.convertToDraft")}
          className={className}
          onClick={() => void actions.draft()}
        />
      ) : null}
      {allowed.close ? (
        <Tool
          icon={GitPullRequestClosed}
          label={`${t("manage.close")}…`}
          className={className}
          onClick={() => void actions.close()}
        />
      ) : null}
      {allowed.reopen ? (
        <Tool
          icon={GitPullRequestArrow}
          label={t("manage.reopen")}
          className={className}
          onClick={() => void actions.reopen()}
        />
      ) : null}
      {allowed["delete-branch"] ? (
        <Tool
          icon={GitBranch}
          label={`${t("manage.deleteBranch")}…`}
          className={className}
          onClick={() => void actions.deleteBranch()}
        />
      ) : null}
      {onLeave ? <Tool icon={LogOut} label={t("review.leaveMenu")} className={className} onClick={onLeave} /> : null}
    </div>
  );
}
