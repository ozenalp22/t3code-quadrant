import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { useNavigate } from "@tanstack/react-router";

import { useComposerDraftStore } from "./composerDraftStore";
import { readThreadShell } from "./state/entities";
import { buildThreadRouteParams } from "./threadRoutes";

/** Opens a split's thread, which is still a draft until its first message is sent. */
export function openSplitThread(
  navigate: ReturnType<typeof useNavigate>,
  ref: ScopedThreadRef,
  options: { readonly replace?: boolean } = {},
) {
  const drafts = useComposerDraftStore.getState();
  const draftId = readThreadShell(ref) === null ? drafts.getDraftIdByRef(ref) : null;
  if (draftId !== null && drafts.getDraftSession(draftId)?.promotedTo == null) {
    return navigate({ to: "/draft/$draftId", params: { draftId }, ...options });
  }
  return navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(ref),
    ...options,
  });
}
