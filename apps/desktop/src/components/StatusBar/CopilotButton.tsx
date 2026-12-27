import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItemPrimitive,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu'
import { useCopilotPause } from '@/extensions/ai/copilot'
import { useTranslation } from '@/i18n'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { CircleAlert, PauseCircle, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { getActiveEditor } from '../EditorArea/focusActiveEditor'
import { StatusBarButton } from './StatusBarButton'

export function CopilotButton() {
  const { t } = useTranslation()
  const enabled = useAppSettingStore((s) => s.settingData.copilot_enabled)
  const model = useAppSettingStore((s) => s.settingData.copilot_model)
  const failed = useCopilotPause((s) => s.failed)
  const paused = useCopilotPause((s) => s.paused)
  const [available, setAvailable] = useState(false)
  if (!enabled || !model) return null
  const Icon = failed ? CircleAlert : paused ? PauseCircle : Sparkles
  const title = 'Copilot · ' + (paused ? t('ai.manual_only') : model)
  return (
    <DropdownMenuRoot
      onOpenChange={(open) => {
        if (open) {
          const { rich } = getActiveEditor()
          setAvailable(!!rich?.copilotCommand && !rich.getUiState().readOnly)
        }
      }}
    >
      <DropdownMenuTrigger asChild>
        <StatusBarButton format='icon' title={title} aria-label={title}>
          <Icon aria-hidden />
        </StatusBarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        <DropdownMenuLabel>Copilot · {model}</DropdownMenuLabel>
        {failed && (
          <DropdownMenuLabel className='text-destructive'>
            {t('ai.request_failed')}
          </DropdownMenuLabel>
        )}
        <DropdownMenuItemPrimitive
          disabled={!available}
          onSelect={() => {
            const { rich } = getActiveEditor()
            requestAnimationFrame(() => {
              if (!rich || getActiveEditor().rich !== rich) return
              rich.focus()
              rich.copilotCommand?.('request')
            })
          }}
        >
          {t('ai.complete_now')}
        </DropdownMenuItemPrimitive>
        <DropdownMenuItemPrimitive
          onSelect={() => {
            useCopilotPause.setState({ paused: !paused })
            if (!paused) getActiveEditor().rich?.copilotCommand?.('dismiss')
          }}
        >
          {t(paused ? 'ai.resume_auto' : 'ai.pause_auto')}
        </DropdownMenuItemPrimitive>
      </DropdownMenuContent>
    </DropdownMenuRoot>
  )
}
