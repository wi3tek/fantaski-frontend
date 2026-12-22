import { ref } from 'vue'

export interface ConfirmDialogOptions {
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

export type FeedbackToastType = 'success' | 'error' | 'info'

export interface FeedbackToast {
  id: number
  message: string
  type: FeedbackToastType
}

const confirmState = ref<{
  isOpen: boolean
  title: string
  message: string
  confirmText: string
  cancelText: string
  danger: boolean
}>({
  isOpen: false,
  title: '',
  message: '',
  confirmText: '',
  cancelText: '',
  danger: false,
})

let pendingResolve: ((value: boolean) => void) | null = null
let toastSeq = 0
const toasts = ref<FeedbackToast[]>([])
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>()

export function useFeedback() {
  const confirmDialog = (options: ConfirmDialogOptions): Promise<boolean> => {
    if (pendingResolve) {
      pendingResolve(false)
      pendingResolve = null
    }
    confirmState.value = {
      isOpen: true,
      title: options.title,
      message: options.message,
      confirmText: options.confirmText || '',
      cancelText: options.cancelText || '',
      danger: Boolean(options.danger),
    }
    return new Promise<boolean>((resolve) => {
      pendingResolve = resolve
    })
  }

  const resolveConfirm = (value: boolean) => {
    confirmState.value.isOpen = false
    if (pendingResolve) {
      const fn = pendingResolve
      pendingResolve = null
      fn(value)
    }
  }

  const dismissToast = (id: number) => {
    const timer = toastTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      toastTimers.delete(id)
    }
    toasts.value = toasts.value.filter((item) => item.id !== id)
  }

  const showToast = (
    message: string,
    type: FeedbackToastType = 'info',
    durationMs = 4000,
  ) => {
    const id = ++toastSeq
    toasts.value = [...toasts.value.slice(-3), { id, message, type }]
    const timer = setTimeout(() => {
      dismissToast(id)
    }, durationMs)
    toastTimers.set(id, timer)
  }

  return {
    confirmState,
    confirmDialog,
    resolveConfirm,
    toasts,
    showToast,
    dismissToast,
  }
}
