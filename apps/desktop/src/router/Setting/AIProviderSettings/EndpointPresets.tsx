import { Button } from '@/components/ui/button'
import {
  DropdownMenuContent,
  DropdownMenuItemPrimitive,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslation } from '@/i18n'
import { Check, ChevronDown } from 'lucide-react'
import { normalizeBase, type ProviderDraft } from './draft'

// These only fill the OpenAI form. Never attach a key or preselect an account model.
const presets = [
  { name: 'OpenAI', base: '', style: 'responses' },
  { name: 'LM Studio', base: 'http://localhost:1234/v1', style: 'chat' },
  { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', style: 'chat' },
  { name: 'SiliconFlow', base: 'https://api.siliconflow.cn/v1', style: 'chat' },
  { name: 'Qwen (CN)', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', style: 'chat' },
  { name: 'GLM (CN)', base: 'https://open.bigmodel.cn/api/paas/v4', style: 'chat' },
] as const

export function EndpointPresets({
  apiBase,
  disabled,
  onSelect,
}: {
  apiBase: string
  disabled: boolean
  onSelect: (apiBase: string, apiStyle: ProviderDraft['apiStyle']) => void
}) {
  const { t } = useTranslation()
  return (
    <DropdownMenuRoot>
      <DropdownMenuTrigger asChild>
        <Button size='sm' variant='outline' disabled={disabled}>
          {t('settings.ai.provider.presets')}
          <ChevronDown aria-hidden className='size-3.5' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {presets.map((preset) => (
          <DropdownMenuItemPrimitive
            key={preset.name}
            onSelect={() => onSelect(preset.base, preset.style)}
          >
            {preset.name}
            {normalizeBase(apiBase) === preset.base && (
              <Check aria-hidden className='ml-auto size-3.5' />
            )}
          </DropdownMenuItemPrimitive>
        ))}
      </DropdownMenuContent>
    </DropdownMenuRoot>
  )
}
