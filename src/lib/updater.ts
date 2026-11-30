import { getVersion } from '@tauri-apps/api/app'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type DownloadEvent, type Update } from '@tauri-apps/plugin-updater'
import {
  extractErrorMessage,
  isTauriRuntime,
  prepareForUpdateInstall,
} from '@/lib/backend'

const FALLBACK_APP_VERSION = '0.2.2'

export interface UpdateDownloadProgress {
  downloaded: number
  total: number | null
  percent: number | null
}

export async function getAppVersion(): Promise<string> {
  if (!isTauriRuntime()) {
    return FALLBACK_APP_VERSION
  }
  try {
    const version = await getVersion()
    return version.trim() || FALLBACK_APP_VERSION
  } catch {
    return FALLBACK_APP_VERSION
  }
}

export async function checkForAppUpdate(): Promise<Update | null> {
  if (!isTauriRuntime()) {
    return null
  }
  return check()
}

export async function downloadAppUpdate(
  update: Update,
  onProgress: (info: UpdateDownloadProgress) => void
): Promise<void> {
  let downloaded = 0
  let total: number | null = null

  await update.download((event: DownloadEvent) => {
    switch (event.event) {
      case 'Started': {
        const contentLength = event.data.contentLength
        total =
          typeof contentLength === 'number' &&
          Number.isFinite(contentLength) &&
          contentLength > 0
            ? contentLength
            : null
        downloaded = 0
        onProgress({
          downloaded: 0,
          total,
          percent: total !== null ? 0 : null,
        })
        break
      }
      case 'Progress': {
        const chunk = event.data.chunkLength
        if (typeof chunk === 'number' && Number.isFinite(chunk) && chunk > 0) {
          downloaded += chunk
        }
        const percent =
          total !== null && total > 0
            ? Math.min(100, Math.round((downloaded / total) * 100))
            : null
        onProgress({
          downloaded,
          total,
          percent,
        })
        break
      }
      case 'Finished': {
        const finalDownloaded = total !== null ? Math.max(downloaded, total) : downloaded
        onProgress({
          downloaded: finalDownloaded,
          total,
          percent: total !== null ? 100 : null,
        })
        break
      }
    }
  })
}

export async function installAndRelaunchUpdate(update: Update): Promise<void> {
  await prepareForUpdateInstall(true)
  try {
    await update.install()
    await relaunch()
  } catch (installErr) {
    try {
      await prepareForUpdateInstall(false)
    } catch (rollbackErr) {
      const installMsg = extractErrorMessage(installErr, '安装更新失败')
      const rollbackMsg = extractErrorMessage(rollbackErr, '恢复保护状态失败')
      throw new Error(`${installMsg}（且恢复保护状态失败：${rollbackMsg}）`)
    }
    throw installErr
  }
}

export function disposeUpdateHandle(update: Update | null): void {
  if (!update) return
  void update.close().catch(() => undefined)
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B'
  }
  const kb = 1024
  const mb = kb * 1024
  const gb = mb * 1024
  if (bytes < kb) {
    return `${Math.round(bytes)} B`
  }
  if (bytes < mb) {
    return `${(bytes / kb).toFixed(1)} KB`
  }
  if (bytes < gb) {
    return `${(bytes / mb).toFixed(1)} MB`
  }
  return `${(bytes / gb).toFixed(2)} GB`
}
