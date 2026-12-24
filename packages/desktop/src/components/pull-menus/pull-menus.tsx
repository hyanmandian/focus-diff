import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/dropdown-menu/dropdown-menu";
import type { Pull } from "@/hooks/use-pull/use-pull";
import type { Details } from "@/utils/details/details";
import { useT } from "@/utils/i18n/i18n";

export function MergeMenuItems({ details, pull, onDetails }: { details: Details; pull: Pull; onDetails: () => void }) {
  const t = useT();
  const view = pull.view;
  if (!view) return null;
  const methods = details.mergeMethods;
  return (
    <>
      {view.canMerge ? (
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("review.mergeTitle")}</DropdownMenuLabel>
          {methods.map((method) => (
            <DropdownMenuItem key={method} onClick={() => void pull.actions.merge(method)}>
              {t(`review.mergeMethod.${method}`)}…
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ) : null}
      {view.canAutoMerge ? (
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("manage.mergeWhenReady")}</DropdownMenuLabel>
          {methods.map((method) => (
            <DropdownMenuItem key={method} onClick={() => void pull.actions.autoMerge(method)}>
              {t(`review.mergeMethod.${method}`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ) : null}
      {view.canDisableAutoMerge ? (
        <DropdownMenuItem onClick={() => void pull.actions.disableAutoMerge()}>
          {t("manage.disableAutoMerge")}
        </DropdownMenuItem>
      ) : null}
      {view.canEnqueue ? (
        <DropdownMenuItem onClick={() => void pull.actions.enqueue()}>{t("manage.enqueue")}</DropdownMenuItem>
      ) : null}
      {view.canDequeue ? (
        <DropdownMenuItem onClick={() => void pull.actions.dequeue()}>{t("manage.dequeue")}</DropdownMenuItem>
      ) : null}
      {view.canBypass && !view.canMerge ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("manage.bypassTitle")}</DropdownMenuLabel>
            {methods.map((method) => (
              <DropdownMenuItem
                key={method}
                variant="destructive"
                onClick={() => void pull.actions.merge(method, undefined, { bypass: true })}
              >
                {t(`review.mergeMethod.${method}`)}…
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </>
      ) : null}
      {view.canUpdateBranch ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void pull.actions.updateBranch("MERGE")}>
            {t("manage.updateMerge")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void pull.actions.updateBranch("REBASE")}>
            {t("manage.updateRebase")}
          </DropdownMenuItem>
        </>
      ) : null}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={onDetails}>{t("manage.mergeOptions")}</DropdownMenuItem>
    </>
  );
}
