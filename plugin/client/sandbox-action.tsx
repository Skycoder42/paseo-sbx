import { type PluginNewWorkspaceItemProps, useNewWorkspace } from "@getpaseo/plugin/client";
import { Action, Modal } from "@getpaseo/plugin/client/ui";
import { useCallback, useState } from "react";
import { SANDBOX_ICON } from "../shared/icon";
import { SandboxModalContent } from "./sandbox-modal-content";

const ACTION_TITLE = "SBX";
const MODAL_TITLE = "Create in SBX sandbox";

export function SandboxAction({ theme }: PluginNewWorkspaceItemProps) {
  const { project } = useNewWorkspace();
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <Action title={ACTION_TITLE} icon={SANDBOX_ICON} disabled={project === null} onPress={show} />
      <Modal title={MODAL_TITLE} open={open} onOpenChange={setOpen}>
        <Modal.Content>
          {open ? <SandboxModalContent theme={theme} onClose={close} /> : null}
        </Modal.Content>
      </Modal>
    </>
  );
}
