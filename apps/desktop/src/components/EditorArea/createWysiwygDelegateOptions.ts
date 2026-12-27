import { getPreferredAIModelKey } from '@/extensions/ai/aiModelPreference'
import {
  aiProviderRegistry,
  aiProviders,
  getAIConnections,
  isAIProviderConfigured,
  parseAIModelKey,
  parseConfiguredModels,
} from '@/extensions/ai/aiProvidersService'
import { resolveSelectedAIModelConfig } from '@/extensions/ai/copilotModelConfig'
import { aiGenerateTextRequest } from '@/extensions/ai/api'
import { getModelRequestOptions } from '@/extensions/ai/providerCredentials'
import { sleep } from '@/helper'
import { clipboardRead } from '@/helper/clipboard'
import { getFileObject } from '@/helper/files'
import { getFolderPathFromPath } from '@/helper/filesys'
import { getImageUrlInTauri } from '@/helper/image'
import { logger } from '@/helper/logger'
import type { RemoteImageResources } from '@/helper/remoteImageResources'
import { useEditorKeybindingStore } from '@/hooks/useKeyboard'
import { streamCompletion } from '@/extensions/ai/copilot'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import type { CreateWysiwygDelegateOptions } from 'rme'
import { handleImagePaste, handleUploadImage } from './imageHandlers'
import { openEditorLink } from './openEditorLink'
import { requestImageInsert } from './requestImageInsert'
import { resolveCodeEditorPreferences } from './codeEditorSettings'

type AIOptions = NonNullable<CreateWysiwygDelegateOptions['ai']>
type LivePreviewBlockBehavior = 'auto' | 'always-split'
// rme/dist is generated and ignored, so Desktop can type-check this source option
// before the local rme declaration bundle is refreshed.
type WysiwygDelegateOptions = CreateWysiwygDelegateOptions & {
  imageInsertHandler?: () => ReturnType<typeof requestImageInsert>
  livePreviewBlock?: {
    behavior?: LivePreviewBlockBehavior
  }
}

export const normalizeLivePreviewBlockBehavior = (
  value: unknown,
): LivePreviewBlockBehavior => (value === 'always-split' ? 'always-split' : 'auto')

export const getCurrentEditorInsertDateFormat = () => {
  return useAppSettingStore.getState().settingData.editor_insert_date_format as string | undefined
}

export const createWysiwygDelegateOptions = (
  fileId?: string,
  remoteImages?: RemoteImageResources,
): WysiwygDelegateOptions => {
  const settingData = useAppSettingStore.getState().settingData
  const supportProviderInfosMap: AIOptions['supportProviderInfosMap'] = {}

  aiProviders.forEach((providerId) => {
    if (!isAIProviderConfigured(providerId, settingData)) return

    supportProviderInfosMap[providerId] = {
      models: parseConfiguredModels(settingData[aiProviderRegistry[providerId].settingKeys.models]),
    }
  })

  for (const [id, item] of Object.entries(getAIConnections(settingData))) {
    supportProviderInfosMap[id] = { models: parseConfiguredModels(item.models) }
  }
  const preferred = parseAIModelKey(getPreferredAIModelKey())
  const preferredProvider = preferred?.connectionId ?? preferred?.providerId
  const firstConfiguredProvider = Object.keys(supportProviderInfosMap).find(
    (providerId) => supportProviderInfosMap[providerId]?.models.length,
  )
  const defaultSelectProvider =
    (preferredProvider && supportProviderInfosMap[preferredProvider]
      ? preferredProvider
      : firstConfiguredProvider) ?? 'openai'

  return {
    disableAllBuildInShortcuts: true,
    overrideShortcutMap: useEditorKeybindingStore.getState().editorKeybingMap,
    // The package declarations are generated separately; source integration tests
    // verify the expanded options without rebuilding rme/dist in this task.
    codemirrorOptions: resolveCodeEditorPreferences(settingData).rmeEmbedded as
      CreateWysiwygDelegateOptions['codemirrorOptions'],
    livePreviewBlock: {
      behavior: normalizeLivePreviewBlockBehavior(
        settingData.wysiwyg_editor_live_preview_block_behavior,
      ),
    },
    typewriterScroll: {
      enabled: settingData.editor_typewriter_scroll,
    },
    currentDateFormat: getCurrentEditorInsertDateFormat,
    placeholder: {
      enabled: settingData.editor_placeholder,
    },
    clipboardReadFunction: clipboardRead,
    imageInsertHandler: () => requestImageInsert(fileId),
    uploadImageHandler: (files) => handleUploadImage(files, fileId),
    imagePasteHandler: (src) => handleImagePaste(src, fileId),
    handleViewImgSrcUrl: async (url) => {
      await sleep(1)

      try {
        const file = fileId ? getFileObject(fileId) : null
        const fileFolderPath = getFolderPathFromPath(file?.path)

        const src = await getImageUrlInTauri(url, fileFolderPath, remoteImages)
        return src
      } catch (error) {
        logger.error('Failed to get image URL:', error)
      }
      return url
    },
    ai: {
      defaultSelectProvider,
      supportProviderInfosMap,
      copilot: settingData.copilot_enabled
        ? {
            generateText: async ({
              context,
            }: {
              context: {
                prevParagraph: string | null
                nextParagraph: string | null
                textBefore: string
                textAfter: string
                nodeType: string
              }
            }) => {
              let text = ''
              for await (const chunk of streamCompletion({
                currentBlockAfter: context.textAfter,
                currentBlockBefore: context.textBefore,
                nextBlock: context.nextParagraph ?? '',
                previousBlock: context.prevParagraph ?? '',
              }))
                text += chunk
              if (!text) return null
              return text
            },
          }
        : undefined,
      generateText: async (params) => {
        const currentSettingData = useAppSettingStore.getState().settingData
        const modelConfig = resolveSelectedAIModelConfig(
          params.provider,
          params.model,
          currentSettingData,
        )
        const text = await aiGenerateTextRequest({
          ...(await getModelRequestOptions(modelConfig, currentSettingData)),
          messages: [
            {
              role: 'system',
              content:
                'You are a helpful Markdown editor assistant, Please refer to the user information to generate the Markdown content.',
            },
            {
              role: 'user',
              content: params.prompt,
            },
          ],
        })

        return text
      },
    },
    customCopyFunction: async (text) => {
      try {
        await writeText(text)
        return true
      } catch (error) {
        return false
      }
    },
    handleLinkClick: (href) => {
      void openEditorLink(href, fileId)
      return true
    },
  }
}
