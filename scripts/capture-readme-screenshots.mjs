import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { createRequire } from 'node:module'
import { isAbsolute, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stripVTControlCharacters } from 'node:util'

const project = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const windows = process.platform === 'win32'
const viewport = { width: 1120, height: 740 }
const deviceScaleFactor = 2
const timeout = 10_000
const compose = {
  recipient: 'demo.receiver@163.com',
  subject: '项目进度周报',
  body: '本周进度已整理完毕，欢迎查阅。\n\n如有反馈，请在周五前回复。',
}
const newSender = 'demo.new@qq.com'
const qqTemplate = '已识别 QQ 邮箱 域名模板'

const scenes = {
  'hero-workbench-light': showSent,
  'hero-workbench-dark': async (page) => {
    await button(page, '设置').click()
    await page.getByRole('tab', { name: '运行与外观', exact: true }).click()
    await page.getByRole('tab', { name: '深色', exact: true }).click()
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await showSent(page)
  },
  'compose-scheduled': async (page) => {
    await page.getByRole('button', { name: /^新建邮件/ }).click()
    const dialog = page.getByRole('dialog', { name: '新建邮件' })
    await dialog.getByRole('tab', { name: '定时', selected: true }).waitFor()
    const recipient = dialog.getByRole('combobox', { name: '收件人' })
    await recipient.fill(compose.recipient)
    await recipient.press('Escape')
    await dialog.getByLabel('主题', { exact: true }).fill(compose.subject)
    const body = dialog.getByRole('textbox', { name: '邮件正文' })
    await body.fill(compose.body)
    await body.blur()
    await dialog.getByText(/^距触发 /).waitFor()
  },
  'delivery-timeline': async (page) => {
    await showSent(page)
    await page.getByRole('button', { name: /展开时序$/ }).click()
    const transcript = page.getByRole('button', { name: /^认证 SMTP 投递简录/ })
    await transcript.click()
    const messageId = page.getByText('Message-ID', { exact: true })
    await messageId.waitFor()
    const timeline = page.locator('section').filter({
      has: page.getByRole('heading', { name: '四节点时序标尺' }),
    })
    await page.evaluate(() => document.fonts.ready)
    await timeline.evaluate((section) => {
      const scroller = section.closest('[data-radix-scroll-area-viewport]')
      if (!scroller) throw new Error('找不到投递详情滚动区')
      scroller.scrollTop += section.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top - 8
    })
    const scrollArea = timeline.locator('xpath=ancestor::*[@data-radix-scroll-area-viewport][1]')
    const [area, scale, logTop] = await Promise.all([
      scrollArea.boundingBox(), timeline.boundingBox(), messageId.boundingBox(),
    ])
    assert(area && scale && logTop && scale.y >= area.y - 1 &&
      logTop.y + logTop.height <= Math.min(area.y + area.height, viewport.height) + 1,
    '四节点时序标尺或 SMTP 简录顶部被裁切')
  },
  'settings-sender': async (page) => {
    await page.getByRole('navigation', { name: '主导航' })
      .getByRole('button', { name: /^发件账号\s*\d*$/ }).click()
    await button(page, '新增发件人').click()
    const sheet = page.getByRole('dialog', { name: '新增发件人' })
    const email = sheet.getByLabel(/^发件邮箱/)
    await email.fill(newSender)
    await email.blur()
    await sheet.getByLabel(/^SMTP 主机/).evaluate(async (input) => {
      const deadline = Date.now() + 5000
      while (input.value !== 'smtp.qq.com' && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50))
      }
      if (input.value !== 'smtp.qq.com') {
        throw new Error(`SMTP 主机未自动填入，当前值：${input.value}`)
      }
    })
  },
}

const help = `用法：npm run screenshots:readme -- [选项]

  --build          先运行 npm run build（否则使用现有 dist/index.html）
  --out=<dir>      输出目录，默认 docs/images；相对路径以项目根目录为准
  --only=<names>   逗号分隔的截图名称，可带或省略 .png
  --port=<port>    本地预览端口，默认 4189
  --no-mask        关闭应用内置脱敏模式
  --help           显示帮助

截图名称：${Object.keys(scenes).join(', ')}`

function parseOptions(args) {
  const options = { build: false, mask: true, out: 'docs/images', port: 4189 }
  for (const arg of args) {
    if (arg === '--build') {
      options.build = true
    } else if (arg === '--no-mask') {
      options.mask = false
    } else if (arg.startsWith('--out=') && arg.slice(6).trim()) {
      options.out = arg.slice(6)
    } else if (arg.startsWith('--only=')) {
      options.only = new Set(arg.slice(7).split(',').map((name) => name.trim().replace(/\.png$/i, '')))
      for (const name of options.only) {
        if (!Object.hasOwn(scenes, name)) throw new Error(`未知截图名称：${name || '（空）'}`)
      }
    } else if (/^--port=\d+$/.test(arg)) {
      options.port = Number(arg.slice(7))
      if (options.port < 1 || options.port > 65535) throw new Error('端口必须是 1–65535 的整数')
    } else {
      throw new Error(`无效选项：${arg}（详见 --help）`)
    }
  }
  return options
}

function npmCommand(args) {
  // Windows 的 npm.cmd 需要由 cmd.exe 启动。这里只传递固定参数和已校验的端口号。
  return windows
    ? [process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm.cmd', ...args]]
    : ['npm', args]
}

async function loadChromium() {
  const override = process.env.PLAYWRIGHT_MODULE
  const failures = []
  const packages = ['playwright', 'playwright-core']

  async function tryModules(candidates) {
    for (const candidate of candidates) {
      try {
        const entry = require.resolve(candidate)
        const module = await import(pathToFileURL(entry).href)
        const chromium = module.chromium ?? module.default?.chromium
        if (typeof chromium?.launch === 'function') return chromium
        failures.push(`${candidate} 未导出 chromium.launch`)
      } catch (error) {
        if (candidate === override || error.code !== 'MODULE_NOT_FOUND') {
          failures.push(`${candidate}: ${error.message}`)
        }
      }
    }
  }

  const local = [...packages]
  if (override) {
    local.unshift(isAbsolute(override) || !override.startsWith('.') ? override : resolve(process.cwd(), override))
  }
  const resolved = await tryModules(local)
  if (resolved) return resolved

  const [npm, args] = npmCommand(['root', '-g'])
  const globalRoot = spawnSync(npm, args, { cwd: project, encoding: 'utf8', windowsHide: true, timeout })
  if (globalRoot.status === 0 && globalRoot.stdout.trim()) {
    const root = globalRoot.stdout.trim()
    const chromium = await tryModules([
      ...packages.map((name) => join(root, name)),
      ...packages.map((name) => join(root, '@playwright', 'cli', 'node_modules', name)),
    ])
    if (chromium) return chromium
  }

  throw new Error([
    '找不到 Playwright。可运行 npm install -g @playwright/cli，或设置 PLAYWRIGHT_MODULE 指向已有的 Playwright 模块。',
    '如未安装 Chrome/Edge，可运行 npx playwright install chromium 安装 Playwright Chromium。',
    ...failures,
  ].join('\n'))
}

function browserExecutable() {
  const programFiles = process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files'
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  if (!windows) return undefined
  return [
    join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ].find(existsSync)
}

function startPreview(port) {
  const [npm, args] = npmCommand(['run', 'preview', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'])
  const child = spawn(npm, args, {
    cwd: project,
    detached: !windows,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const url = `http://127.0.0.1:${port}/`
  let output = ''
  let failure
  child.on('error', (error) => { failure = error })
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk) => { output += chunk })
  }
  const closed = new Promise((done) => child.once('close', done))

  return {
    url,
    async ready() {
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        if (failure) throw failure
        if (child.exitCode !== null) {
          throw new Error(`vite preview 已退出（${child.exitCode}）\n${output.trim()}`)
        }
        // 先等本次 Vite 实例报告监听地址，避免误用占用端口的其他服务。
        if (stripVTControlCharacters(output).includes(url)) {
          const status = await new Promise((done) => {
            get(url, { signal: AbortSignal.timeout(1_000) }, (response) => {
              response.resume()
              done(response.statusCode)
            }).on('error', () => done(null))
          })
          if (status === 200) return
        }
        await delay(100)
      }
      throw new Error(`vite preview 未在 ${url} 返回 HTTP 200\n${output.trim()}`)
    },
    async close() {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        if (windows) {
          const killed = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
            encoding: 'utf8', windowsHide: true, timeout,
          })
          if (killed.status !== 0) {
            throw new Error(`无法关闭预览进程树（PID ${child.pid}）：${killed.error ?? killed.stderr}`)
          }
        } else {
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch (error) {
            if (error.code !== 'ESRCH') throw error
          }
        }
      }
      await Promise.race([
        closed,
        delay(timeout, null, { ref: false }).then(() => { throw new Error('等待预览进程退出超时') }),
      ])
    },
  }
}

function demoState(now) {
  const sentAt = Math.floor((now - 60_000) / 1000) * 1000
  const createdAt = sentAt - 300_000
  const timestamps = { createdAt, updatedAt: createdAt }
  const senders = [
    ['sender-primary', 'demo.sender@qq.com', '示例发件人', 'smtp.qq.com', true],
    ['sender-backup', 'demo.backup@163.com', '备用发件人', 'smtp.163.com', false],
  ].map(([id, email, displayName, smtpHost, isDefault]) => ({
    id, email, displayName, isDefault, smtpHost, smtpPort: 465, smtpSecurity: 'ssl',
    smtpUsername: email, smtpAllowInvalidTls: false, hasSmtpPassword: true, ...timestamps,
  }))
  const recipients = [
    ['recipient-home', compose.recipient, '163 邮箱', 'imap.163.com'],
    ['recipient-work', 'demo.work@qq.com', 'QQ 邮箱', 'imap.qq.com'],
  ].map(([id, email, label, imapHost]) => ({
    id, email, label, imapEnabled: true, imapHost, imapPort: 993, imapSecurity: 'ssl',
    imapUsername: email, hasImapPassword: true, ...timestamps,
  }))
  const [sender] = senders
  const [recipient] = recipients
  const commonTask = {
    mode: 'scheduled',
    timezone: 'Asia/Shanghai',
    senderId: sender.id,
    senderEmail: sender.email,
    senderDisplayName: sender.displayName,
    smtpHost: sender.smtpHost,
    smtpPort: sender.smtpPort,
    smtpSecurity: sender.smtpSecurity,
    smtpUsername: sender.smtpUsername,
    smtpAllowInvalidTls: sender.smtpAllowInvalidTls,
    clockJumpDetected: false,
    ...timestamps,
  }
  const smtpTranscript = [
    ['tcp', null, 'connected to smtp.qq.com:465', 64],
    ['tls', null, 'TLS handshake succeeded', 87],
    ['greeting', null, '220 smtp.qq.com ESMTP ready', 26],
    ['ehlo', 'EHLO dmail.example', '250-smtp.qq.com\n250 AUTH PLAIN LOGIN', 35],
    ['auth', 'AUTH PLAIN [redacted]', '235 2.7.0 Authentication successful', 71],
    ['mail_from', `MAIL FROM:<${sender.email}>`, '250 2.1.0 Sender OK', 42],
    ['rcpt_to', `RCPT TO:<${recipient.email}>`, '250 2.1.5 Recipient OK', 43],
    ['data', 'DATA', '354 End data with <CR><LF>.<CR><LF>', 34],
    ['data', null, 'message and terminator sent', 5],
    ['data_ack', null, '250 2.0.0 Message queued as DM240001', 75],
    ['quit', 'QUIT', '221 2.0.0 Bye', 24],
  ].map(([stage, command, response, durationMs]) => ({
    stage, ...(command === null ? {} : { command }), response, durationMs, ok: true,
  }))
  return {
    drafts: [],
    recoveredDraftIds: [],
    settings: {
      theme: 'light', autoStartEnabled: false, closeToTray: true, alwaysMinimizeToTray: false,
      wakeLockEnabled: true, desktopNotifications: true,
      missedGraceSeconds: 30, smtpPreconnectEnabled: true, smtpPreconnectLeadSeconds: 3,
      autoCheckUpdates: true,
      imageCompressEnabled: true, imageMaxDimension: 1920, imageQuality: 78,
    },
    engineStatus: {
      ready: true, mode: 'smtp_relay', wakeLockActive: true,
      scheduledCount: 1, sendingCount: 0, lastCheckedAt: now,
    },
    senders,
    recipients,
    tasks: [
      {
        ...commonTask, id: 'demo-sent', status: 'accepted',
        recipientEmail: recipient.email, recipientLabel: recipient.label,
        subject: '设计评审纪要', body: '评审结论已整理，请查看本轮更新。\n\n下次评审时间将另行通知。',
        attachments: [
          {
            id: 'att-demo-photo',
            fileName: '设计稿预览.jpg',
            originalFileName: '设计稿预览.png',
            mimeType: 'image/jpeg',
            sizeBytes: 389_120,
            originalSizeBytes: 4_300_800,
            compressed: true,
            storageKey: 'demo-sent/att-demo-photo.jpg',
          },
          {
            id: 'att-demo-spec',
            fileName: '评审纪要文档.pdf',
            originalFileName: '评审纪要文档.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 1_520_640,
            originalSizeBytes: 1_520_640,
            compressed: false,
            storageKey: 'demo-sent/att-demo-spec.pdf',
          },
        ],
        messageId: '<dmail.demo-sent@example.invalid>',
        scheduledAt: sentAt, startedAt: sentAt + 16, smtpAcceptedAt: sentAt + 498,
        imapReceivedAt: sentAt + 1000, imapFolder: 'INBOX', imapStatus: 'found',
        smtpTranscript, updatedAt: sentAt + 1000,
      },
      {
        ...commonTask, id: 'demo-scheduled', status: 'scheduled',
        recipientEmail: recipients[1].email, recipientLabel: recipients[1].label,
        subject: '协作事项提醒', body: '请在会议前确认各自负责的事项。',
        messageId: '<dmail.demo-scheduled@example.invalid>',
        scheduledAt: now + 15 * 60_000, imapStatus: 'not_configured', smtpTranscript: [],
      },
    ],
  }
}

function installTauriMock({ state, version }) {
  let nextId = 0
  const callbacks = new Map()
  const stagedAttachments = new Map()
  window.isTauri = true
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback(callback, once) {
      const id = ++nextId
      callbacks.set(id, (payload) => {
        if (once) callbacks.delete(id)
        callback(payload)
      })
      return id
    },
    unregisterCallback(id) {
      callbacks.delete(id)
    },
    async invoke(command, args = {}) {
      switch (command) {
        case 'get_bootstrap_state':
          return structuredClone(state)
        case 'check_engine_status':
          return { ...state.engineStatus, lastCheckedAt: Date.now() }
        case 'update_settings':
          state.settings = { ...args.settings }
          return { ...state.settings }
        case 'save_draft': {
          const { input } = args
          const previous = state.drafts.find(({ id }) => id === input.id)
          const now = Date.now()
          const draft = {
            ...input,
            id: previous?.id ?? `mock-draft-${++nextId}`,
            senderId: state.senders.find(({ email }) => email === input.senderEmail)?.id ?? null,
            sourceKind: 'manual',
            createdAt: previous?.createdAt ?? now,
            updatedAt: now,
            attachments: input.attachments.map((item) => {
              if (item.kind === 'existing' || item.kind === 'existingDraft') {
                const source = item.kind === 'existing'
                  ? state.tasks.find(({ id }) => id === item.sourceTaskId)
                  : state.drafts.find(({ id }) => id === item.sourceDraftId)
                const attachment = source?.attachments?.find(({ id }) => id === item.attachmentId)
                if (!attachment) throw new Error('附件不存在')
                return attachment
              }
              const inspected = item.kind === 'staged' ? stagedAttachments.get(item.stagedToken) : null
              const fileName = inspected?.fileName ?? item.sourcePath?.split(/[\\/]/).pop() ?? '附件'
              const id = `mock-draft-attachment-${++nextId}`
              return {
                id,
                fileName,
                originalFileName: inspected?.originalFileName ?? fileName,
                mimeType: inspected?.mimeType ?? 'application/octet-stream',
                sizeBytes: inspected?.sizeBytes ?? 128_000,
                originalSizeBytes: inspected?.originalSizeBytes ?? 128_000,
                compressed: inspected?.compressed ?? false,
                storageKey: id,
              }
            }),
          }
          state.drafts = [draft, ...state.drafts.filter(({ id }) => id !== draft.id)]
          return structuredClone(draft)
        }
        case 'delete_draft': {
          const previousCount = state.drafts.length
          state.drafts = state.drafts.filter(({ id }) => id !== args.draftId)
          return state.drafts.length < previousCount
        }
        case 'save_recovery_draft':
        case 'discard_recovery_draft':
        case 'open_draft_attachment':
          return
        case 'plugin:app|version':
          return version
        case 'plugin:event|listen':
          return args.handler
        case 'plugin:event|unlisten':
          callbacks.delete(args.eventId)
          return
        case 'plugin:window|is_maximized':
          return false
        case 'plugin:window|minimize':
        case 'plugin:window|toggle_maximize':
        case 'plugin:window|close':
        case 'plugin:window|start_dragging':
        case 'plugin:updater|check':
          return null
        case 'inspect_attachment_paths': {
          const paths = Array.isArray(args.paths) ? args.paths : []
          return paths.map((sourcePath, idx) => {
            const normalized = String(sourcePath)
            const fileName = normalized.split(/[\\/]/).pop() || `attachment-${idx + 1}`
            const compressibleImage = /\.(jpe?g|png|webp|bmp)$/i.test(fileName)
            const compressed = Boolean(args.compressImages) && compressibleImage
            const originalSizeBytes = compressed ? 2_400_000 : 128_000
            const sizeBytes = compressed ? 320_000 : originalSizeBytes
            const inspected = {
              sourcePath: normalized,
              fileName,
              originalFileName: fileName,
              sizeBytes,
              originalSizeBytes,
              mimeType: compressibleImage ? 'image/jpeg' : 'application/octet-stream',
              compressibleImage,
              compressed,
              ...(compressed ? { stagedToken: `mock-staged-${++nextId}` } : {}),
            }
            if (inspected.stagedToken) stagedAttachments.set(inspected.stagedToken, inspected)
            return inspected
          })
        }
        case 'discard_staged_attachments':
          args.tokens.forEach((token) => stagedAttachments.delete(token))
          return null
        case 'open_task_attachment':
          return
        default:
          console.error(`截图 Tauri mock 未实现命令：${command}`)
          throw new Error(`截图 Tauri mock 未实现命令：${command}`)
      }
    },
  }
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(_event, id) {
      callbacks.delete(id)
    },
  }
}

function button(scope, name) {
  return scope.getByRole('button', { name, exact: true })
}

async function showSent(page) {
  const nav = page.getByRole('navigation', { name: '主导航' })
  await nav.getByRole('button', { name: /^已发送/ }).click()
  const sent = page.getByRole('listbox', { name: '已发送列表' })
  await sent.getByRole('option').click()
  await page.getByText('实到', { exact: true }).waitFor()
}

function privateTerms(state) {
  return [
    ...state.senders.flatMap(({ email, displayName }) => [email.split('@')[0], displayName]),
    ...state.recipients.flatMap(({ email, label }) => [email.split('@')[0], label]),
    newSender.split('@')[0],
    ...[...state.tasks, compose].flatMap(({ subject, body, attachments = [] }) => [
      subject,
      ...body.split('\n').filter(Boolean),
      ...attachments.map(({ fileName }) => fileName.replace(/\.[^.]+$/, '')),
    ]),
  ]
}

async function assertPrivacy(page, terms, publicText = '') {
  // 邮件正文及主题用星号替代；表单的真实值留在 DOM，只允许以应用原生模糊样式显示。
  const violations = await page.evaluate(({ needles, publicText }) => {
    // 设置抽屉的公共域名模板提示与一条演示备注同名，只忽略这句完整的公开提示。
    const visibleText = document.body.innerText.replace(publicText, '')
    const errors = needles.filter((term) => visibleText.includes(term))
    for (const field of document.querySelectorAll('input, textarea')) {
      if (field.getClientRects().length === 0 || !needles.some((term) => field.value.includes(term))) continue
      const style = getComputedStyle(field)
      if (document.activeElement === field || style.color !== 'rgba(0, 0, 0, 0)' || style.textShadow === 'none') {
        errors.push(field.id || field.getAttribute('aria-label') || field.tagName)
      }
    }
    return errors
  }, { needles: terms, publicText })
  assert.equal(violations.length, 0, `脱敏内容泄漏或输入框未模糊：${violations.join('、')}`)
}

async function capture(browser, url, options, name, render, state, version) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor, colorScheme: 'light', reducedMotion: 'reduce',
    locale: 'zh-CN', timezoneId: 'Asia/Shanghai',
  })
  try {
    context.setDefaultTimeout(timeout)
    const page = await context.newPage()
    const consoleErrors = []
    const pageErrors = []
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await page.addInitScript(installTauriMock, { state, version })
    const response = await page.goto(url)
    assert.equal(response?.status(), 200)
    const nav = page.getByRole('navigation', { name: '主导航' })
    await nav.getByRole('button', { name: /^待发队列\s*1$/ }).waitFor()
    if (options.mask) {
      await page.keyboard.press('Control+Shift+H')
      await page.getByText('已开启脱敏模式', { exact: true }).waitFor()
    }

    await render(page)
    await page.mouse.move(1, 1)
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'))
    await page.evaluate(async () => {
      await document.fonts.ready
      // 表单脱敏使用 150 ms 的颜色/阴影过渡；等待过渡结束再检查实际计算样式。
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      await Promise.all(document.getAnimations().filter((animation) =>
        animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => {})))
    })
    const dark = name === 'hero-workbench-dark'
    assert.equal(await page.locator('html').evaluate((root) => root.classList.contains('dark')), dark, '截图主题不正确')
    if (options.mask) {
      await assertPrivacy(page, privateTerms(state), name === 'settings-sender' ? qqTemplate : '')
    }

    const assertBrowserErrors = () => {
      assert(consoleErrors.length === 0 && pageErrors.length === 0,
        `Console 错误：${consoleErrors.join('\n') || '0'}；PageError：${pageErrors.join('\n') || '0'}`)
    }
    assertBrowserErrors()
    const image = await page.screenshot({ animations: 'disabled', scale: 'device', type: 'png' })
    assertBrowserErrors()
    assert.equal(image.readUInt32BE(16), viewport.width * deviceScaleFactor)
    assert.equal(image.readUInt32BE(20), viewport.height * deviceScaleFactor)
    const file = resolve(project, options.out, `${name}.png`)
    await writeFile(file, image)
    console.log(`${file} · ${image.length} 字节 · Console/PageError 0/0${options.mask ? ' · 脱敏检查通过' : ''}`)
  } finally {
    await context.close()
  }
}

async function main(options) {
  if (options.build) {
    const [npm, args] = npmCommand(['run', 'build'])
    const build = spawnSync(npm, args, { cwd: project, stdio: 'inherit', windowsHide: true })
    if (build.status !== 0) throw new Error(`npm run build 失败：${build.error ?? build.signal ?? build.status}`)
  }
  if (!existsSync(join(project, 'dist', 'index.html'))) {
    throw new Error('找不到 dist/index.html；请加 --build，或先运行 npm run build。')
  }
  const chromium = await loadChromium()
  const executablePath = browserExecutable()
  const { version } = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'))
  const preview = startPreview(options.port)
  let browser
  try {
    await preview.ready()
    browser = await chromium.launch({
      executablePath, headless: true, timeout,
      // 只允许本次用户指定的端口，包括 Chromium 默认拦截的 4190 等端口。
      args: [`--explicitly-allowed-ports=${options.port}`],
    })
    await mkdir(resolve(project, options.out), { recursive: true })
    const state = demoState(Date.now())
    for (const [name, render] of Object.entries(scenes)) {
      if (options.only && !options.only.has(name)) continue
      try {
        await capture(browser, preview.url, options, name, render, state, version)
      } catch (error) {
        throw new Error(`截取 ${name}.png 失败`, { cause: error })
      }
    }
  } finally {
    try {
      await browser?.close()
    } finally {
      await preview.close()
    }
  }
}

const args = process.argv.slice(2)
try {
  if (args.includes('--help')) {
    console.log(help)
  } else {
    await main(parseOptions(args))
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
