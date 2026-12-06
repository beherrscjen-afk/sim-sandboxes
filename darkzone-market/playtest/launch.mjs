import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { readFile, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dist = resolve(here, '../dist')
const marker = createHash('sha256').update(here.toLowerCase()).digest('hex')
const host = '127.0.0.1'
const ports = [4283, 4284, 4285, 4286, 4287]
const staticFiles = new Set(['index.html', 'styles.css', 'app.js', 'strings.js'])
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' }

async function listen(port) {
  const server = createServer(async (req, res) => {
    const expectedHost = host + ':' + port
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    if (req.headers.host !== expectedHost || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(403).end()
      return
    }
    if (req.url === '/__playtest') {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end(marker)
      return
    }
    const pathname = new URL(req.url, 'http://' + expectedHost).pathname
    try {
      let root = here
      let file = pathname === '/' ? 'index.html' : pathname.slice(1)
      const forceDist = file.startsWith('dist/')
      if (forceDist) {
        root = dist
        file = file.slice(5)
        if (!/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.js$/.test(file)) throw Error()
      } else if (!staticFiles.has(file)) throw Error()
      const abs = await realpath(resolve(root, file))
      const rel = relative(await realpath(root), abs)
      if (!rel || rel.startsWith('..' + sep) || rel === '..' || !types[extname(abs)]) throw Error()
      const body = await readFile(abs)
      res.writeHead(200, { 'Content-Type': types[extname(abs)] }).end(req.method === 'HEAD' ? undefined : body)
    } catch {
      res.writeHead(404).end('Not found')
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host, port }, resolve)
  })
}

const address = port => 'http://' + host + ':' + port
async function answers(port) {
  try {
    const response = await fetch(address(port) + '/__playtest', { signal: AbortSignal.timeout(250), redirect: 'error' })
    return response.ok && (await response.text()) === marker
  } catch {
    return false
  }
}

function open(url) {
  const [command, args] = process.platform === 'win32'
    ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  const browser = spawn(command, args, { detached: true, stdio: 'ignore' })
  browser.on('error', () => console.error('浏览器未自动打开 / Open this address manually: ' + url))
  browser.unref()
}

async function main() {
  const [operation, argument] = process.argv.slice(2)
  if (operation === '--serve') {
    const port = Number(argument)
    if (!ports.includes(port)) throw Error('Invalid loopback port')
    await listen(port)
    return
  }
  if (operation && operation !== '--no-open') throw Error('Unknown launch option')
  const built = await stat(resolve(dist, 'index.js')).catch(() => null)
  if (!built?.isFile()) throw Error('找不到引擎构建产物。请先在项目目录运行 npm ci 和 npm run build。\nBuild output is missing. Run npm ci and npm run build in the project folder.')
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
        detached: true, stdio: 'ignore', windowsHide: true,
      })
      server.on('error', () => {})
      server.unref()
      const expires = Date.now() + 1300
      while (Date.now() < expires) {
        if (await answers(candidate)) {
          port = candidate
          reused = server.exitCode !== null
          break
        }
        if (server.exitCode !== null) break
        await new Promise(resolve => setTimeout(resolve, 60))
      }
      if (port) break
    }
  }
  if (!port) throw Error('无法启动试玩服务。端口 4283–4287 可能已占用。\nCould not start the playtest on ports 4283–4287.')
  const url = address(port)
  console.log((reused ? 'REUSED ' : 'STARTED ') + url)
  if (operation !== '--no-open') open(url)
}

try { await main() }
catch (error) {
  console.error(error?.message ?? String(error))
  process.exitCode = 1
}
