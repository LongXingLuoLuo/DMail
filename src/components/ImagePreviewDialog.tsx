import * as React from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  ImageOff,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { extractErrorMessage, getAttachmentPreview } from '@/lib/backend'
import { formatFileSize } from '@/lib/dmail-utils'
import { maskFileName, usePrivacy } from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type {
  AttachmentPreviewPayload,
  AttachmentThumbnailSource,
} from '@/types/dmail'

export interface ImagePreviewItem {
  id: string
  fileName: string
  mimeType: string
  sizeBytes: number
  originalSizeBytes?: number
  compressed?: boolean
  source: AttachmentThumbnailSource
}

export interface ImagePreviewDialogProps {
  open: boolean
  items: ImagePreviewItem[]
  initialIndex: number
  onOpenChange: (open: boolean) => void
  onOpenWithDefaultApp: (item: ImagePreviewItem) => void
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 5
const ZOOM_STEP_FACTOR = 1.25
const STAGE_PADDING = 0
const MAX_CANVAS_SIDE = 4096
const MAX_CANVAS_AREA = 16_777_216

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function getEffectiveDimensions(
  width: number,
  height: number,
  rotation: number
): { width: number; height: number } {
  const normalized = ((rotation % 180) + 180) % 180
  if (normalized === 90) {
    return { width: height, height: width }
  }
  return { width, height }
}

function clampPanOffset(
  nextOffset: { x: number; y: number },
  effectiveSize: { width: number; height: number } | null,
  scale: number,
  stageSize: { width: number; height: number }
): { x: number; y: number } {
  if (!effectiveSize || stageSize.width <= 0 || stageSize.height <= 0) {
    return { x: 0, y: 0 }
  }
  const renderedWidth = effectiveSize.width * scale
  const renderedHeight = effectiveSize.height * scale
  const maxX = Math.max(0, (renderedWidth - stageSize.width) / 2)
  const maxY = Math.max(0, (renderedHeight - stageSize.height) / 2)
  return {
    x: clamp(nextOffset.x, -maxX, maxX),
    y: clamp(nextOffset.y, -maxY, maxY),
  }
}

function renderRotatedImageToPngBlob(
  img: HTMLImageElement,
  rotation: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const naturalWidth = img.naturalWidth
    const naturalHeight = img.naturalHeight
    if (naturalWidth <= 0 || naturalHeight <= 0) {
      reject(new Error('图片尚未加载完成'))
      return
    }

    let scale = 1
    if (naturalWidth > MAX_CANVAS_SIDE || naturalHeight > MAX_CANVAS_SIDE) {
      scale = Math.min(
        scale,
        MAX_CANVAS_SIDE / naturalWidth,
        MAX_CANVAS_SIDE / naturalHeight
      )
    }
    const pixelArea = naturalWidth * naturalHeight
    if (pixelArea > MAX_CANVAS_AREA) {
      scale = Math.min(scale, Math.sqrt(MAX_CANVAS_AREA / pixelArea))
    }

    const drawWidth = Math.max(1, Math.floor(naturalWidth * scale))
    const drawHeight = Math.max(1, Math.floor(naturalHeight * scale))

    const normalizedRot = ((rotation % 360) + 360) % 360
    const swap = normalizedRot === 90 || normalizedRot === 270
    const canvas = document.createElement('canvas')
    canvas.width = swap ? drawHeight : drawWidth
    canvas.height = swap ? drawWidth : drawHeight

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      canvas.width = 0
      canvas.height = 0
      reject(new Error('无法创建离屏画布上下文'))
      return
    }

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate((normalizedRot * Math.PI) / 180)
    ctx.drawImage(img, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)

    canvas.toBlob((blob) => {
      canvas.width = 0
      canvas.height = 0
      if (!blob) {
        reject(new Error('无法编码 PNG 图片数据'))
        return
      }
      resolve(blob)
    }, 'image/png')
  })
}

export function ImagePreviewDialog({
  open,
  items,
  initialIndex,
  onOpenChange,
  onOpenWithDefaultApp,
}: ImagePreviewDialogProps) {
  const { privacyMode } = usePrivacy()

  const clampedInitialIndex =
    items.length > 0 ? clamp(initialIndex, 0, items.length - 1) : 0

  const [openSessionId, setOpenSessionId] = React.useState(0)
  const [prevOpen, setPrevOpen] = React.useState(open)
  const [prevInitialIndex, setPrevInitialIndex] = React.useState(initialIndex)
  const [prevItems, setPrevItems] = React.useState(items)
  const [currentIndex, setCurrentIndex] = React.useState(clampedInitialIndex)

  const [loadedState, setLoadedState] = React.useState<{
    key: string
    payload: AttachmentPreviewPayload | null
    error: string | null
    naturalSize: { width: number; height: number } | null
    imageReady: boolean
  } | null>(null)

  const [viewMode, setViewMode] = React.useState<'fit' | 'custom'>('fit')
  const [customScale, setCustomScale] = React.useState(1)
  const [rotation, setRotation] = React.useState(0)
  const [offset, setOffset] = React.useState({ x: 0, y: 0 })
  const [dragging, setDragging] = React.useState(false)
  const [copyingKey, setCopyingKey] = React.useState<string | null>(null)
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null)

  // Synchronously align target index and open session before effects fire
  // so opening on a non-first image never triggers a stale request for index 0.
  if (open !== prevOpen) {
    setPrevOpen(open)
    setPrevInitialIndex(initialIndex)
    setPrevItems(items)
    if (open) {
      setOpenSessionId((id) => id + 1)
      setCurrentIndex(clampedInitialIndex)
    }
  } else if (open && (initialIndex !== prevInitialIndex || items !== prevItems)) {
    setPrevInitialIndex(initialIndex)
    setPrevItems(items)
    setCurrentIndex(clampedInitialIndex)
  }

  const dialogContentRef = React.useRef<HTMLDivElement | null>(null)
  const stageRef = React.useRef<HTMLDivElement | null>(null)
  const [stageEl, setStageEl] = React.useState<HTMLDivElement | null>(null)
  const imgRef = React.useRef<HTMLImageElement | null>(null)
  const [stageSize, setStageSize] = React.useState({ width: 0, height: 0 })

  const handleStageRef = React.useCallback((node: HTMLDivElement | null) => {
    stageRef.current = node
    setStageEl(node)
  }, [])

  const dragStateRef = React.useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
  } | null>(null)
  const copiedTimerRef = React.useRef<number | null>(null)
  const previouslyFocusedRef = React.useRef<HTMLElement | null>(null)
  const prevOpenForFocusRef = React.useRef(false)

  const safeIndex =
    items.length > 0 ? clamp(currentIndex, 0, items.length - 1) : 0
  const currentItem = items[safeIndex] ?? null
  const hasMultiple = items.length > 1
  const activeKey =
    open && currentItem ? `${openSessionId}:${safeIndex}:${currentItem.id}` : null

  const activeKeyRef = React.useRef<string | null>(activeKey)
  activeKeyRef.current = activeKey

  const currentLoaded =
    activeKey !== null && loadedState?.key === activeKey ? loadedState : null
  const loading = activeKey !== null && currentLoaded === null
  const payload = currentLoaded?.payload ?? null
  const loadError = currentLoaded?.error ?? null
  const naturalSize = currentLoaded?.naturalSize ?? null
  const imageReady = Boolean(currentLoaded?.imageReady)
  const copying = activeKey !== null && copyingKey === activeKey
  const copied = activeKey !== null && copiedKey === activeKey
  const pixelWidth = naturalSize?.width ?? payload?.width ?? null
  const pixelHeight = naturalSize?.height ?? payload?.height ?? null

  const resetTransform = React.useCallback(() => {
    setViewMode('fit')
    setCustomScale(1)
    setRotation(0)
    setOffset({ x: 0, y: 0 })
    setDragging(false)
    dragStateRef.current = null
  }, [])

  const restoreFocus = React.useCallback(() => {
    const target = previouslyFocusedRef.current
    previouslyFocusedRef.current = null
    if (target && target.isConnected) {
      target.focus({ preventScroll: true })
    }
  }, [])

  // Record the focused element right as the dialog opens (before focus moves inside)
  React.useLayoutEffect(() => {
    if (open && !prevOpenForFocusRef.current) {
      const active = document.activeElement
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        !dialogContentRef.current?.contains(active)
      ) {
        previouslyFocusedRef.current = active
      } else {
        previouslyFocusedRef.current = null
      }
    }
    prevOpenForFocusRef.current = open
  }, [open])

  // Clear state and restore focus fallback when dialog closes
  React.useEffect(() => {
    if (open) return

    setLoadedState(null)
    setCopyingKey(null)
    setCopiedKey(null)
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current)
      copiedTimerRef.current = null
    }
    resetTransform()

    if (previouslyFocusedRef.current) {
      const frameId = window.requestAnimationFrame(() => {
        restoreFocus()
      })
      return () => window.cancelAnimationFrame(frameId)
    }
  }, [open, resetTransform, restoreFocus])

  // Cleanup copied timer on unmount
  React.useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
      }
    }
  }, [])

  // Track stage container size for accurate fit scaling (callback ref handles Radix Portal mount timing)
  React.useLayoutEffect(() => {
    if (!open || !stageEl) {
      setStageSize((prev) =>
        prev.width === 0 && prev.height === 0 ? prev : { width: 0, height: 0 }
      )
      return
    }

    const updateSize = () => {
      const nextWidth = stageEl.clientWidth
      const nextHeight = stageEl.clientHeight
      setStageSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      )
    }

    updateSize()
    const rafId = window.requestAnimationFrame(updateSize)

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize)
      return () => {
        window.cancelAnimationFrame(rafId)
        window.removeEventListener('resize', updateSize)
      }
    }

    const observer = new ResizeObserver(updateSize)
    observer.observe(stageEl)
    return () => {
      window.cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [open, stageEl])

  // Load preview payload for current item (single active image, bound to activeKey)
  React.useEffect(() => {
    if (!open || !currentItem || !activeKey) return

    let cancelled = false
    const requestKey = activeKey
    resetTransform()

    getAttachmentPreview(currentItem.source)
      .then((result) => {
        if (cancelled) return
        if (!result || !result.dataUrl) {
          setLoadedState({
            key: requestKey,
            payload: null,
            error: '无法读取该图片附件的预览数据',
            naturalSize: null,
            imageReady: false,
          })
        } else {
          const initialNaturalSize =
            typeof result.width === 'number' &&
            result.width > 0 &&
            typeof result.height === 'number' &&
            result.height > 0
              ? { width: result.width, height: result.height }
              : null
          setLoadedState({
            key: requestKey,
            payload: result,
            error: null,
            naturalSize: initialNaturalSize,
            imageReady: false,
          })
        }
      })
      .catch((err) => {
        if (cancelled) return
        setLoadedState({
          key: requestKey,
          payload: null,
          error: extractErrorMessage(err, '加载图片预览失败'),
          naturalSize: null,
          imageReady: false,
        })
      })

    return () => {
      cancelled = true
    }
  }, [open, currentItem, activeKey, resetTransform])

  const stageReady = stageSize.width > 0 && stageSize.height > 0
  const canDisplayImage = imageReady && stageReady

  const effectiveSize = React.useMemo(() => {
    if (!naturalSize) return null
    return getEffectiveDimensions(naturalSize.width, naturalSize.height, rotation)
  }, [naturalSize, rotation])

  const fitScale = React.useMemo(() => {
    if (!effectiveSize || !stageReady) {
      return 1
    }
    const availW = Math.max(1, stageSize.width - STAGE_PADDING * 2)
    const availH = Math.max(1, stageSize.height - STAGE_PADDING * 2)
    return Math.min(1, availW / effectiveSize.width, availH / effectiveSize.height)
  }, [effectiveSize, stageReady, stageSize.height, stageSize.width])

  const isFitMode = viewMode === 'fit'
  const isAlreadyActualInFit = fitScale >= 0.995
  const minAllowedScale = Math.min(MIN_ZOOM, fitScale)
  const activeScale = isFitMode ? fitScale : customScale

  const clampedOffset = React.useMemo(
    () => clampPanOffset(offset, effectiveSize, activeScale, stageSize),
    [offset, effectiveSize, activeScale, stageSize]
  )

  const canPan = React.useMemo(() => {
    if (!effectiveSize || !stageReady) {
      return false
    }
    return (
      effectiveSize.width * activeScale > stageSize.width + 2 ||
      effectiveSize.height * activeScale > stageSize.height + 2
    )
  }, [activeScale, effectiveSize, stageReady, stageSize.height, stageSize.width])

  const handleZoomBy = React.useCallback(
    (factor: number) => {
      if (!canDisplayImage) return
      const next = clamp(activeScale * factor, minAllowedScale, MAX_ZOOM)
      setViewMode('custom')
      setCustomScale(next)
      setOffset((prev) => clampPanOffset(prev, effectiveSize, next, stageSize))
    },
    [activeScale, canDisplayImage, effectiveSize, minAllowedScale, stageSize]
  )

  const handleZoomIn = React.useCallback(() => {
    handleZoomBy(ZOOM_STEP_FACTOR)
  }, [handleZoomBy])

  const handleZoomOut = React.useCallback(() => {
    handleZoomBy(1 / ZOOM_STEP_FACTOR)
  }, [handleZoomBy])

  const handleResetView = React.useCallback(() => {
    setViewMode('fit')
    setCustomScale(1)
    setOffset({ x: 0, y: 0 })
  }, [])

  const handleToggleFitActual = React.useCallback(() => {
    if (!canDisplayImage) return
    if (isFitMode) {
      if (isAlreadyActualInFit) return
      setViewMode('custom')
      setCustomScale(1)
      setOffset({ x: 0, y: 0 })
    } else {
      setViewMode('fit')
      setOffset({ x: 0, y: 0 })
    }
  }, [canDisplayImage, isAlreadyActualInFit, isFitMode])

  const handleImageDoubleClick = React.useCallback(() => {
    if (!canDisplayImage) return
    if (isFitMode) {
      setViewMode('custom')
      setCustomScale(isAlreadyActualInFit ? 2 : 1)
      setOffset({ x: 0, y: 0 })
    } else {
      setViewMode('fit')
      setOffset({ x: 0, y: 0 })
    }
  }, [canDisplayImage, isAlreadyActualInFit, isFitMode])

  const handleRotate = React.useCallback((delta: number) => {
    if (!imageReady) return
    setRotation((prev) => prev + delta)
    setOffset({ x: 0, y: 0 })
  }, [imageReady])

  const handlePrev = React.useCallback(() => {
    if (!hasMultiple) return
    setCurrentIndex((prev) => (prev - 1 + items.length) % items.length)
  }, [hasMultiple, items.length])

  const handleNext = React.useCallback(() => {
    if (!hasMultiple) return
    setCurrentIndex((prev) => (prev + 1) % items.length)
  }, [hasMultiple, items.length])

  const handleCopyImage = React.useCallback(async () => {
    const targetKey = activeKey
    if (!targetKey || copying || !imageReady || !imgRef.current) return
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard?.write ||
      typeof ClipboardItem === 'undefined'
    ) {
      toast.error('当前环境不支持复制图片到剪贴板')
      return
    }

    setCopyingKey(targetKey)
    try {
      const pngBlob = await renderRotatedImageToPngBlob(imgRef.current, rotation)
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': pngBlob }),
      ])
      if (activeKeyRef.current === targetKey) {
        setCopiedKey(targetKey)
        if (copiedTimerRef.current !== null) {
          window.clearTimeout(copiedTimerRef.current)
        }
        copiedTimerRef.current = window.setTimeout(() => {
          setCopiedKey((prev) => (prev === targetKey ? null : prev))
          copiedTimerRef.current = null
        }, 1800)
      }
      toast.success('图片已复制到剪贴板')
    } catch (err) {
      toast.error('复制图片失败', {
        description: extractErrorMessage(err, '无法写入系统剪贴板'),
      })
    } finally {
      setCopyingKey((prev) => (prev === targetKey ? null : prev))
    }
  }, [activeKey, copying, imageReady, rotation])

  // Mouse wheel zoom on stage
  const handleWheel = React.useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!canDisplayImage) return
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
      handleZoomBy(factor)
    },
    [canDisplayImage, handleZoomBy]
  )

  // Drag-to-pan pointer handlers
  const handlePointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLImageElement>) => {
      if (e.button !== 0 || !canPan) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: clampedOffset.x,
        originY: clampedOffset.y,
        moved: false,
      }
      setDragging(true)
    },
    [canPan, clampedOffset.x, clampedOffset.y]
  )

  const handlePointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLImageElement>) => {
      const state = dragStateRef.current
      if (!state || state.pointerId !== e.pointerId) return
      const dx = e.clientX - state.startX
      const dy = e.clientY - state.startY
      if (!state.moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
        state.moved = true
      }
      setOffset(
        clampPanOffset(
          {
            x: state.originX + dx,
            y: state.originY + dy,
          },
          effectiveSize,
          activeScale,
          stageSize
        )
      )
    },
    [activeScale, effectiveSize, stageSize]
  )

  const handlePointerEnd = React.useCallback(
    (e: React.PointerEvent<HTMLImageElement>) => {
      const state = dragStateRef.current
      if (!state || state.pointerId !== e.pointerId) return
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
      dragStateRef.current = null
      setDragging(false)
    },
    []
  )

  // Keyboard shortcuts while lightbox is the topmost open dialog
  React.useEffect(() => {
    if (!open) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return

      const dialogEl = dialogContentRef.current
      if (!dialogEl || !dialogEl.isConnected) return
      if (dialogEl.getAttribute('data-state') !== 'open') return
      const openDialogs = document.querySelectorAll<HTMLElement>(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'
      )
      if (
        openDialogs.length > 0 &&
        openDialogs[openDialogs.length - 1] !== dialogEl
      ) {
        return
      }

      const target = e.target as HTMLElement | null
      const isTextInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      if (isTextInput) return

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'c'
      ) {
        const selectionText = window.getSelection?.()?.toString() ?? ''
        if (!selectionText && imageReady) {
          e.preventDefault()
          void handleCopyImage()
        }
        return
      }

      if (e.altKey) return

      if (e.key === 'ArrowLeft' && hasMultiple) {
        e.preventDefault()
        handlePrev()
        return
      }
      if (e.key === 'ArrowRight' && hasMultiple) {
        e.preventDefault()
        handleNext()
        return
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        handleZoomIn()
        return
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault()
        handleZoomOut()
        return
      }
      if (e.key === '0') {
        e.preventDefault()
        handleResetView()
        return
      }
      if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'r') {
        e.preventDefault()
        handleRotate(90)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    open,
    hasMultiple,
    imageReady,
    handleCopyImage,
    handlePrev,
    handleNext,
    handleZoomIn,
    handleZoomOut,
    handleResetView,
    handleRotate,
  ])

  const displayFileName = currentItem
    ? maskFileName(currentItem.fileName, privacyMode)
    : '图片预览'

  const isCompressedSmaller = Boolean(
    currentItem?.compressed &&
      typeof currentItem.originalSizeBytes === 'number' &&
      currentItem.originalSizeBytes > currentItem.sizeBytes
  )
  const savedPercent =
    isCompressedSmaller && currentItem?.originalSizeBytes
      ? Math.max(
          1,
          Math.round(
            ((currentItem.originalSizeBytes - currentItem.sizeBytes) /
              currentItem.originalSizeBytes) *
              100
          )
        )
      : 0

  const zoomPercent = Math.round(activeScale * 100)
  const isToggleFitActualDisabled =
    !canDisplayImage || (isFitMode && isAlreadyActualInFit)

  const isGif = currentItem?.mimeType?.toLowerCase() === 'image/gif'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogContentRef}
        hideCloseButton
        onCloseAutoFocus={(e) => {
          if (previouslyFocusedRef.current?.isConnected) {
            e.preventDefault()
            restoreFocus()
          } else {
            previouslyFocusedRef.current = null
          }
        }}
        className="h-[min(82vh,700px)] w-[min(86vw,960px)] max-w-none flex flex-col gap-0 overflow-hidden rounded-xl border border-white/10 bg-zinc-950/95 p-0 text-zinc-100 shadow-2xl"
      >
        {/* Top Bar */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] bg-zinc-950/70 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <DialogTitle className="truncate text-[13px] font-medium text-zinc-100">
              {displayFileName}
            </DialogTitle>
            <DialogDescription className="sr-only">
              应用内图片附件预览，支持缩放、拖拽、旋转、复制与多图切换
            </DialogDescription>
            {currentItem && (
              <div className="hidden shrink-0 items-center gap-2 tabular-nums text-[11px] text-zinc-400 sm:flex">
                <span>{formatFileSize(currentItem.sizeBytes)}</span>
                {pixelWidth && pixelHeight ? (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span>
                      {pixelWidth} × {pixelHeight}
                    </span>
                  </>
                ) : null}
                {isCompressedSmaller && currentItem.originalSizeBytes ? (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="text-zinc-300">
                      已压缩，节省 {savedPercent}%
                    </span>
                  </>
                ) : null}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hasMultiple && (
              <span className="rounded-md bg-white/[0.07] px-2 py-0.5 tabular-nums text-[11px] font-medium text-zinc-300">
                {safeIndex + 1} / {items.length}
              </span>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onOpenChange(false)}
                  aria-label="关闭预览"
                  className="text-zinc-300 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>关闭 (Esc)</TooltipContent>
            </Tooltip>
          </div>
        </header>

        {/* Main Image Stage */}
        <div
          ref={handleStageRef}
          onWheel={handleWheel}
          className="relative flex min-h-0 flex-1 select-none items-center justify-center overflow-hidden"
        >
          {loading ? (
            <div className="flex flex-col items-center gap-2.5 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-zinc-300" />
              <span className="text-xs">正在加载图片预览…</span>
            </div>
          ) : loadError || !payload ? (
            <div className="flex max-w-sm flex-col items-center gap-3 px-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.06] text-zinc-400">
                <ImageOff className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-zinc-100">
                  无法在应用内预览此图片
                </p>
                {loadError && (
                  <p className="text-xs leading-relaxed text-zinc-400">
                    {loadError}
                  </p>
                )}
              </div>
              {currentItem && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenWithDefaultApp(currentItem)}
                  className="mt-1 bg-white/10 text-zinc-100 hover:bg-white/15"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  用默认应用打开
                </Button>
              )}
            </div>
          ) : (
            <img
              ref={imgRef}
              key={activeKey ?? 'preview-img'}
              src={payload.dataUrl}
              alt={displayFileName}
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget
                const loadedKey = activeKey
                setLoadedState((prev) => {
                  if (!prev || prev.key !== loadedKey) return prev
                  const nextNaturalSize =
                    img.naturalWidth > 0 && img.naturalHeight > 0
                      ? { width: img.naturalWidth, height: img.naturalHeight }
                      : prev.naturalSize
                  return {
                    ...prev,
                    naturalSize: nextNaturalSize,
                    imageReady: true,
                  }
                })
              }}
              onError={() => {
                const failedKey = activeKey
                setLoadedState((prev) => {
                  if (!prev || prev.key !== failedKey) return prev
                  return {
                    ...prev,
                    payload: null,
                    imageReady: false,
                    error: '图片解码失败，文件可能已损坏或格式不受支持',
                  }
                })
              }}
              onDoubleClick={handleImageDoubleClick}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              style={{
                width: naturalSize ? `${naturalSize.width}px` : undefined,
                height: naturalSize ? `${naturalSize.height}px` : undefined,
                maxWidth: 'none',
                maxHeight: 'none',
                transformOrigin: 'center center',
                transform: `translate3d(${clampedOffset.x}px, ${clampedOffset.y}px, 0) scale(${activeScale}) rotate(${rotation}deg)`,
              }}
              className={cn(
                'shrink-0 will-change-transform select-none',
                canDisplayImage ? 'opacity-100' : 'opacity-0',
                canDisplayImage &&
                  !dragging &&
                  'transition-transform duration-150 ease-out',
                canPan
                  ? dragging
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : isFitMode
                    ? 'cursor-zoom-in'
                    : 'cursor-zoom-out'
              )}
            />
          )}

          {/* Prev / Next Navigation Arrows */}
          {hasMultiple && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handlePrev}
                    aria-label="上一张"
                    className="absolute left-3 top-1/2 h-9 w-9 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-950/65 text-zinc-200 backdrop-blur-sm hover:bg-zinc-900/90 hover:text-white"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">上一张 (←)</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleNext}
                    aria-label="下一张"
                    className="absolute right-3 top-1/2 h-9 w-9 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-950/65 text-zinc-200 backdrop-blur-sm hover:bg-zinc-900/90 hover:text-white"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="left">下一张 (→)</TooltipContent>
              </Tooltip>
            </>
          )}
        </div>

        {/* Bottom Action Bar */}
        <footer className="flex h-12 shrink-0 items-center justify-center gap-1 border-t border-white/[0.08] bg-zinc-950/75 px-4">
          <div className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!canDisplayImage || activeScale <= minAllowedScale + 0.001}
                  onClick={handleZoomOut}
                  aria-label="缩小"
                  className="text-zinc-300 hover:bg-white/10 hover:text-white disabled:text-zinc-600"
                >
                  <ZoomOut className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>缩小 (-)</TooltipContent>
            </Tooltip>

            <span
              aria-label={`当前缩放比例 ${zoomPercent}%`}
              className={cn(
                'inline-flex h-7 min-w-[52px] select-none items-center justify-center px-1.5 tabular-nums text-xs font-medium',
                canDisplayImage ? 'text-zinc-200' : 'text-zinc-600'
              )}
            >
              {zoomPercent}%
            </span>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!canDisplayImage || activeScale >= MAX_ZOOM - 0.001}
                  onClick={handleZoomIn}
                  aria-label="放大"
                  className="text-zinc-300 hover:bg-white/10 hover:text-white disabled:text-zinc-600"
                >
                  <ZoomIn className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>放大 (+)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isToggleFitActualDisabled}
                    onClick={handleToggleFitActual}
                    className="h-7 gap-1 px-2 text-xs text-zinc-300 hover:bg-white/10 hover:text-white disabled:text-zinc-600"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>{isFitMode ? '100%' : '适应窗口'}</span>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {!isFitMode
                  ? '恢复适应窗口显示 (0)'
                  : isAlreadyActualInFit
                    ? '当前已是 100% 预览尺寸'
                    : '查看 100% 预览尺寸（双击图片也可切换）'}
              </TooltipContent>
            </Tooltip>
          </div>

          <span className="mx-1.5 h-4 w-px bg-white/10" aria-hidden="true" />

          <div className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!imageReady}
                  onClick={() => handleRotate(-90)}
                  aria-label="逆时针旋转 90°"
                  className="text-zinc-300 hover:bg-white/10 hover:text-white disabled:text-zinc-600"
                >
                  <RotateCcw className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>逆时针旋转 90°</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!imageReady}
                  onClick={() => handleRotate(90)}
                  aria-label="顺时针旋转 90°"
                  className="text-zinc-300 hover:bg-white/10 hover:text-white disabled:text-zinc-600"
                >
                  <RotateCw className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>顺时针旋转 90° (R)</TooltipContent>
            </Tooltip>
          </div>

          <span className="mx-1.5 h-4 w-px bg-white/10" aria-hidden="true" />

          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!imageReady || copying}
                  onClick={() => void handleCopyImage()}
                  className="h-7 gap-1.5 px-2.5 text-xs text-zinc-200 hover:bg-white/10 hover:text-white disabled:text-zinc-600"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copied ? '已复制' : '复制图片'}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {isGif
                  ? '复制当前静态帧（PNG） (Ctrl+C)'
                  : '复制图片到剪贴板 (Ctrl+C)'}
              </TooltipContent>
            </Tooltip>

            {currentItem && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onOpenWithDefaultApp(currentItem)}
                    className="h-7 gap-1.5 px-2.5 text-xs text-zinc-200 hover:bg-white/10 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>用默认应用打开</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>调用系统默认程序打开原文件</TooltipContent>
              </Tooltip>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
