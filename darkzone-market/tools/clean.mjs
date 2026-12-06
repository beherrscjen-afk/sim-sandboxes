import { lstatSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const groups = { tests: ['.test-dist'], build: ['dist', '.cli-dist'] }
const names = groups[process.argv[2]]
if (!names) throw new Error('Expected tests or build')
const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
for (const name of names) {
  const output = join(root, name)
  const existing = lstatSync(output, { throwIfNoEntry: false })
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink() || realpathSync(output) !== output))
    throw new Error('Unexpected output path')
  if (existing) rmSync(output, { recursive: true })
}
