import { createContext, useCallback, useContext, useState } from 'react'
import type { PropsWithChildren, RefCallback } from 'react'
import { createPortal } from 'react-dom'
import { Notifications } from 'zens'

const NotificationTargetContext = createContext<RefCallback<HTMLDivElement> | null>(null)

export function AppNotifications({ children }: PropsWithChildren) {
  // Moving the portal container keeps the toaster and its active notifications mounted.
  const [container] = useState(() => document.createElement('div'))
  const setTarget = useCallback<RefCallback<HTMLDivElement>>((target) => {
    if (!target) return

    const previousTarget = container.parentElement
    target.append(container)

    return () => {
      if (container.parentElement === target) previousTarget?.append(container)
    }
  }, [container])

  return (
    <NotificationTargetContext value={setTarget}>
      <div className='contents' ref={setTarget} />
      {createPortal(<Notifications />, container)}
      {children}
    </NotificationTargetContext>
  )
}

export function useNotificationTarget() {
  return useContext(NotificationTargetContext)
}
