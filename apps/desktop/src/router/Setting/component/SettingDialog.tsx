import { useNotificationTarget } from '@/components/AppNotifications'
import { Dialog, type DialogContentProps } from '@/components/ui/dialog'
import { useTranslation } from '@/i18n'
import { useRef, useState, type PropsWithChildren } from 'react'
import { useNavigate } from 'react-router'
import './SettingDialog.css'

export type SettingDialogProps = PropsWithChildren<
  Pick<DialogContentProps, 'onEscapeKeyDown'> & { beforeClose?: () => Promise<boolean> }
>

export function SettingDialog({ children, onEscapeKeyDown, beforeClose }: SettingDialogProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(true)
  const contentRef = useRef<HTMLDivElement>(null)
  const closeRequested = useRef(false)
  const notificationTarget = useNotificationTarget()

  return (
    <Dialog.Root
      open={open}
      onOpenChange={async (nextOpen) => {
        if (!nextOpen && beforeClose && !(await beforeClose())) return
        closeRequested.current = !nextOpen
        setOpen(nextOpen)
      }}
    >
      <Dialog.Content
        aria-describedby={undefined}
        aria-modal='true'
        className='h-[92dvh] max-h-[100dvh] w-[96vw] max-w-none gap-0 rounded-lg p-0'
        closeLabel={t('common.close')}
        data-mf-settings-surface=''
        ref={contentRef}
        onCloseAutoFocus={(event) => {
          // Radix releases the focus scope before the workspace becomes active.
          // Then the route controller makes the workspace active and restores editor focus.
          event.preventDefault()
          if (closeRequested.current) navigate('/', { replace: true })
        }}
        onEscapeKeyDown={(event) => {
          if (event.isComposing || event.repeat) {
            event.preventDefault()
            return
          }
          onEscapeKeyDown?.(event)
        }}
        onPointerDownOutside={(event) => {
          // Radix checks the React tree. The notification portal is inside Settings in the DOM.
          const target = event.detail.originalEvent.target
          if (target instanceof Node && contentRef.current?.contains(target)) {
            event.preventDefault()
          }
        }}
      >
        <Dialog.Title className='sr-only'>{t('settings.label')}</Dialog.Title>
        {children}
        <div className='contents' ref={notificationTarget} />
      </Dialog.Content>
    </Dialog.Root>
  )
}
