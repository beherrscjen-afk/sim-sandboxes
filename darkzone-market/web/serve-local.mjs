import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { readFile, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const distDir = resolve(here, 'dist')
const marker = createHash('sha256').update(distDir.toLowerCase()).digest('hex')
const host = '127.0.0.1'
const ports = [4288, 4289, 4290, 4291, 4292]
const basePrefix = '/sim-sandboxes/'

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
}

async function listen(port) {
  const realDist = await realpath(distDir)
  const server = createServer(async (req, res) => {
    const expectedHost = `${host}:${port}`
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.headers.host !== expectedHost || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(403).end()
      return
    }
    const pathname = new URL(req.url, `http://${expectedHost}`).pathname
    if (pathname === '/__darkzone_web') {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end(marker)
      return
    }
    if (pathname === '/' || pathname === '/sim-sandboxes') {
      res.writeHead(302, { Location: basePrefix }).end()
      return
    }
    try {
      const stripped = pathname.startsWith(basePrefix) ? pathname.slice(basePrefix.length) : pathname.slice(1)
      const relTarget = stripped === '' ? 'index.html' : stripped
      const abs = await realpath(resolve(realDist, relTarget))
      const rel = relative(realDist, abs)
      if (!rel || rel.startsWith(`..${sep}`) || rel === '..') throw new Error('Forbidden path')
      const ext = extname(abs)
      const body = await readFile(abs)
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] ?? 'application/octet-stream' }).end(
        req.method === 'HEAD' ? undefined : body,
      )
    } catch {
      res.writeHead(404).end('Not found')
    }
  })

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen({ host, port }, resolveListen)
  })
}

const address = (port) => `http://${host}:${port}${basePrefix}`

async function answers(port) {
  try {
    const res = await fetch(`http://${host}:${port}/__darkzone_web`, {
      signal: AbortSignal.timeout(250),
      redirect: 'error',
    })
    return res.ok && (await res.text()) === marker
  } catch {
    return false
  }
}

function openBrowser(url) {
  const [command, args] =
    process.platform === 'win32'
      ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]]
  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  child.on('error', () => console.error(`Open manually: ${url}`))
  child.unref()
}

async function main() {
  const [op, arg] = process.argv.slice(2)
  if (op === '--serve') {
    const port = Number(arg)
    if (!ports.includes(port)) throw new Error('Invalid port')
    await listen(port)
    return
  }
  const indexStat = await stat(resolve(distDir, 'index.html')).catch(() => null)
  if (!indexStat?.isFile()) {
    throw new Error('找不到前端构建产物。请先在 darkzone-market/web 目录运行 npm run build。')
  }

  let port = null
  let reused = false
  for (const candidate of ports) {
    if (await answers(candidate)) {
      port = candidate
      reused = true
      break
    }
  }
  if (!port) {
    for (const candidate of ports) {
      const server = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve', String(candidate)], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      })
      server.on('error', () => {})
      server.unref()
      const deadline = Date.now() + 1500
      while (Date.now() < deadline) {
        if (await answers(candidate)) {
          port = candidate
          break
        }
        if (server.exitCode !== null) break
        await new Promise((r) => setTimeout(r, 60))
      }
      if (port) break
    }
  }
  if (!port) throw new Error('无法启动本地服务，端口 4288–4292 被占用。')
  const url = address(port)
  console.log(`${reused ? 'REUSED' : 'STARTED'} ${url}`)
  if (op !== '--no-open') openBrowser(url)
}

main().catch((err) => {
  console.error(err?.message ?? String(err))
  process.exitCode = 1
})
