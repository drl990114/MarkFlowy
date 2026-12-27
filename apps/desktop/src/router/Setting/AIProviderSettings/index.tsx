import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  aiProviderRegistry,
  connectionSettings,
  getAIConnections,
  getCredentialInfo,
  isConnectionId,
  type AIConnectionId,
} from '@/extensions/ai/aiProvidersService'
import { useTranslation } from '@/i18n'
import { saveAIProvider } from '@/services/app-setting'
import { dialog } from '@/services/dialog'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { isEqual } from 'lodash'
import { LockKeyhole, Plus, X } from 'lucide-react'
import { nanoid } from 'nanoid'
import { useEffect, useRef, useState } from 'react'
import { SettingItemContainer } from '../component/SettingItems/Container'
import { SettingLabel } from '../component/SettingItems/Label'
import type { SettingData } from '../settingMap'
import type { RegisterSettingLeaveGuard } from '../types'
import {
  failureKey,
  initialDraft,
  normalizeBase,
  providerUpdate,
  type ProviderDraft,
} from './draft'
import { EndpointPresets } from './EndpointPresets'
import { ModelProbe } from './ModelProbe'
import { ModelPicker } from './ModelPicker'

const messages = 'settings.ai.provider'
interface Props {
  group: SettingData['ai']['model']['children'][number]
  registerLeaveGuard: RegisterSettingLeaveGuard
}

export function AIProviderSettings(props: Props) {
  return <ProviderConnections key={props.group.providerId} {...props} />
}

function ProviderConnections(props: Props) {
  const [id, setId] = useState<AIConnectionId>()
  return <ProviderForm {...props} key={id ?? 'default'} id={id} select={setId} />
}

function ProviderForm({
  group,
  registerLeaveGuard,
  id,
  select,
}: Props & {
  id?: AIConnectionId
  select: (id?: AIConnectionId) => void
}) {
  const { t } = useTranslation()
  const allSettings = useAppSettingStore((state) => state.settingData)
  const connections = getAIConnections(allSettings)
  const settings = id ? connectionSettings(allSettings, id, true) : allSettings
  const provider = group.providerId
  const info = getCredentialInfo(provider, settings)
  const initial = initialDraft(provider, settings)
  // The initial draft has only public metadata. Never use user-entered values as keys.
  const identity = JSON.stringify([info?.revision, initial])
  const [edit, setEdit] = useState<{ draft: ProviderDraft; identity: string }>()
  const draft = edit?.draft ?? initial
  const stale = !!edit && edit.identity !== identity
  const [connectionRevision, setConnectionRevision] = useState(0)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const pendingGuard = useRef<Promise<boolean> | null>(null)
  const dirty = !!edit
  const disabled = busy || stale
  const changedBase = normalizeBase(draft.apiBase) !== normalizeBase(initial.apiBase)
  const pendingMigration = info?.revision === 'legacy'
  const canSave =
    (dirty || pendingMigration) && (!id || (!!draft.name?.trim() && !!draft.apiBase.trim()))

  function updateDraft(next: ProviderDraft) {
    setEdit(isEqual(next, initial) ? undefined : { draft: next, identity })
  }

  function changeConnection(patch: Partial<ProviderDraft>) {
    updateDraft({ ...draft, ...patch })
    setConnectionRevision((v) => v + 1)
    setError(undefined)
  }

  function changeBase(apiBase: string, apiStyle = draft.apiStyle) {
    if (normalizeBase(apiBase) === normalizeBase(draft.apiBase)) {
      changeConnection({ apiBase, apiStyle })
      return
    }
    const reuse = normalizeBase(apiBase) === normalizeBase(initial.apiBase)
    changeConnection({
      apiBase,
      apiStyle,
      models: reuse ? initial.models : [],
      apiKey: reuse ? initial.apiKey : '',
      headers: reuse ? initial.headers : [],
    })
  }

  async function save(remove = false) {
    if (disabled || (!remove && !canSave)) return false
    if (
      remove &&
      (!id ||
        (await dialog.confirm({
          title: t('ai.remove_connection'),
          content: initial.name,
          actions: [
            { id: 'cancel', label: t('common.cancel'), autoFocus: true },
            { id: 'remove', label: t('ai.delete'), danger: true },
          ],
        })) !== 'remove')
    )
      return false
    setBusy(true)
    setError(undefined)
    try {
      const data = providerUpdate(provider, settings, draft)
      await saveAIProvider(remove ? { ...data, remove: true } : data)
      if (remove) select()
      setEdit(undefined)
      setConnectionRevision((v) => v + 1)
      return true
    } catch (reason) {
      const key = failureKey(reason)
      setError(key === 'unavailable' ? 'saveFailed' : key)
      return false
    } finally {
      setBusy(false)
    }
  }

  useEffect(() =>
    registerLeaveGuard(() => {
      if (pendingGuard.current) return pendingGuard.current
      if (busy || !dirty) return Promise.resolve(!busy)
      pendingGuard.current = dialog
        .confirm({
          title: t('confirm.continue.description'),
          actions: [
            { id: 'cancel', label: t('common.cancel') },
            { id: 'discard', label: t('action.continue_without_save') },
            { id: 'save', label: t(`${messages}.save`), primary: true },
          ],
        })
        .then((action) => {
          if (action === 'save') return save()
          if (action === 'discard') changeConnection(initial)
          return action === 'discard'
        })
        .finally(() => {
          pendingGuard.current = null
        })
      return pendingGuard.current
    }),
  )

  const baseId = `setting-${group.ApiBase.key}`
  const keyId = `setting-${group.ApiKey?.key}`
  const savedPlaceholder = pendingMigration ? t(`${messages}.keep`) : t(`${messages}.encrypted`)
  const removing = info?.hasKey && draft.apiKey === '' && !changedBase
  const hiddenValue = { type: 'password', autoComplete: 'new-password', spellCheck: false } as const

  return (
    <div className='setting-group__items'>
      {provider === 'openai' && (
        <div className='flex flex-col gap-2 py-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <Select
              value={id ?? 'openai'}
              disabled={busy || dirty}
              onValueChange={(value) => select(isConnectionId(value) ? value : undefined)}
            >
              <SelectTrigger size='sm' className='min-w-0 flex-1' aria-label={t('ai.connection')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='openai'>{t('ai.default_connection')}</SelectItem>
                {Object.entries(connections).map(([key, item]) => (
                  <SelectItem key={key} value={key}>
                    {item.name} · {item.apiBase}
                  </SelectItem>
                ))}
                {id && !connections[id] && (
                  <SelectItem value={id}>{t('ai.new_connection')}</SelectItem>
                )}
              </SelectContent>
            </Select>
            <Button
              variant='outline'
              size='sm'
              disabled={busy || dirty}
              onClick={() => select(('openai@' + nanoid()) as AIConnectionId)}
            >
              <Plus aria-hidden className='size-3.5' />
              {t('ai.new_connection')}
            </Button>
            {id && connections[id] && (
              <Button
                size='sm'
                variant='destructive'
                disabled={busy || dirty}
                aria-label={t('ai.remove_connection')}
                onClick={() => void save(true)}
              >
                {t('ai.delete')}
              </Button>
            )}
          </div>
          {id && (
            <Input
              inputSize='sm'
              disabled={disabled}
              maxLength={80}
              aria-label={t('ai.connection_name')}
              placeholder={t('ai.connection_name')}
              value={draft.name ?? ''}
              onChange={(event) => updateDraft({ ...draft, name: event.target.value })}
            />
          )}
        </div>
      )}
      <SettingItemContainer $settingKey={group.ApiBase.key} $direction='column'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <SettingLabel item={group.ApiBase} htmlFor={baseId} />
          {provider === 'openai' && (
            <EndpointPresets apiBase={draft.apiBase} disabled={disabled} onSelect={changeBase} />
          )}
        </div>
        <Input
          inputSize='sm'
          id={baseId}
          value={draft.apiBase}
          disabled={disabled}
          spellCheck={false}
          autoComplete='off'
          placeholder={aiProviderRegistry[provider].defaultBaseUrl}
          onChange={(event) => changeBase(event.target.value)}
        />
        {changedBase && info && (
          <span role='status' className='text-ui-caption text-muted-foreground'>
            {t(`${messages}.changed`)}
          </span>
        )}
      </SettingItemContainer>
      {group.apiStyle && (
        <SettingItemContainer $settingKey={group.apiStyle.key}>
          <SettingLabel item={group.apiStyle} />
          <Select
            value={draft.apiStyle}
            disabled={disabled}
            onValueChange={(value) =>
              changeConnection({ apiStyle: value === 'chat' ? 'chat' : 'responses' })
            }
          >
            <SelectTrigger
              size='sm'
              className='setting-item__control'
              aria-label={t(`${messages}.protocol`)}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='responses'>Responses</SelectItem>
              <SelectItem value='chat'>Chat Completions</SelectItem>
            </SelectContent>
          </Select>
        </SettingItemContainer>
      )}
      {group.ApiKey && (
        <SettingItemContainer $settingKey={group.ApiKey.key} $direction='column'>
          <SettingLabel
            item={{ key: group.ApiKey.key, title: group.ApiKey.title }}
            htmlFor={keyId}
          />
          <div className='flex items-center gap-2'>
            <Input
              {...hiddenValue}
              inputSize='sm'
              className='min-w-0 flex-1'
              id={keyId}
              disabled={disabled}
              value={draft.apiKey ?? ''}
              placeholder={
                draft.apiKey === null
                  ? savedPlaceholder
                  : removing
                    ? t(`${messages}.remove`)
                    : 'API Key'
              }
              onChange={(event) =>
                changeConnection({
                  apiKey: event.target.value || (!changedBase && info?.hasKey ? null : ''),
                })
              }
            />
            {draft.apiKey === null && (
              <Button
                size='sm'
                variant='outline'
                disabled={disabled}
                onClick={() => changeConnection({ apiKey: '' })}
              >
                {t('common.delete')}
              </Button>
            )}
          </div>
        </SettingItemContainer>
      )}
      <SettingItemContainer $settingKey={group.requestHeaders.key} $direction='column'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <SettingLabel
            item={{ key: group.requestHeaders.key, title: group.requestHeaders.title }}
          />
          <Button
            variant='ghost'
            size='sm'
            disabled={disabled}
            onClick={() =>
              changeConnection({
                headers: [...draft.headers, { id: nanoid(), name: '', value: '' }],
              })
            }
          >
            <Plus aria-hidden className='size-3.5' />
            {t('common.addHeader')}
          </Button>
        </div>
        {draft.headers.map((row, index) => {
          const editHeader = (patch: Partial<typeof row>) =>
            changeConnection({
              headers: draft.headers.map((item) =>
                item.id === row.id ? { ...item, ...patch } : item,
              ),
            })
          return (
            <div
              key={row.id}
              className='grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2'
            >
              <Input
                inputSize='sm'
                aria-label={`${t('common.key')} ${index + 1}`}
                placeholder={t('common.key')}
                value={row.name}
                disabled={disabled}
                onChange={(event) =>
                  editHeader({ name: event.target.value, value: row.value ?? '' })
                }
              />
              <Input
                {...hiddenValue}
                inputSize='sm'
                aria-label={`${t('common.value')} ${index + 1}`}
                placeholder={row.value === null ? savedPlaceholder : t('common.value')}
                value={row.value ?? ''}
                disabled={disabled}
                onChange={(event) => editHeader({ value: event.target.value })}
              />
              <Button
                variant='ghost'
                size='icon-sm'
                aria-label={`${t('settings.delete_item')} ${row.name || index + 1}`}
                disabled={disabled}
                onClick={() =>
                  changeConnection({ headers: draft.headers.filter((item) => item.id !== row.id) })
                }
              >
                <X aria-hidden className='size-3.5' />
              </Button>
            </div>
          )
        })}
      </SettingItemContainer>
      <ModelPicker
        key={`${identity}:${connectionRevision}`}
        provider={provider}
        item={group.models}
        disabled={disabled}
        settings={settings}
        draft={draft}
        onChange={(models) => updateDraft({ ...draft, models })}
      />
      {draft.models.length > 0 && (
        <ModelProbe
          key={JSON.stringify([identity, connectionRevision, draft.models])}
          draft={draft}
          provider={provider}
          settings={settings}
          disabled={disabled}
        />
      )}
      <div className='flex flex-wrap items-center justify-between gap-2 py-3'>
        <div className='flex min-w-0 flex-1 items-start gap-1.5 text-ui-caption text-muted-foreground'>
          <LockKeyhole aria-hidden className='size-3.5 shrink-0' />
          {pendingMigration ? (
            <span role='alert'>{t(`${messages}.migration`)}</span>
          ) : (
            t(`${messages}.security`)
          )}
        </div>
        {dirty && (
          <Button
            size='sm'
            variant='ghost'
            disabled={busy}
            onClick={() => changeConnection(initial)}
          >
            {t('common.cancel')}
          </Button>
        )}
        <Button size='sm' disabled={disabled || !canSave} onClick={() => void save()}>
          {t(`${messages}.save`)}
        </Button>
      </div>
      {(error || stale) && (
        <div role='alert' className='pb-3 text-ui-caption text-destructive'>
          {t(`${messages}.${stale ? 'stale' : error}`)}
        </div>
      )}
    </div>
  )
}
