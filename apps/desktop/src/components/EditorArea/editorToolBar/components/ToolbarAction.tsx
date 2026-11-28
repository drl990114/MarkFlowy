import type { LucideIcon } from 'lucide-react'
import type { DesktopMenuItemData } from '@/stores/useContextMenuStore'
import { EditorAreaActionButton } from '../../EditorAreaAction'

export type ToolbarAction = {
  id: string
  group: string
  priority: number
  label: string
  icon: LucideIcon
  pressed?: boolean
  disabled?: boolean
  run: () => void
}

type ToolbarActionButtonProps = {
  action: ToolbarAction
}

export function ToolbarActionButton({ action }: ToolbarActionButtonProps) {
  return (
    <EditorAreaActionButton
      aria-pressed={action.pressed}
      data-toolbar-action={action.id}
      disabled={action.disabled}
      icon={action.icon}
      label={action.label}
      onClick={action.run}
      tooltipSide='bottom'
    />
  )
}

export function getOverflowToolbarActions(
  actions: ToolbarAction[],
  hiddenGroupIds: ReadonlySet<string>,
): ToolbarAction[] {
  return actions.filter((action) => hiddenGroupIds.has(action.group))
}

export function toOverflowMenuItems(actions: ToolbarAction[]): DesktopMenuItemData[] {
  return actions.map((action) => ({
    checked: action.pressed,
    disabled: action.disabled,
    handler: action.run,
    label: action.label,
    value: `toolbar-${action.id}`,
  }))
}
