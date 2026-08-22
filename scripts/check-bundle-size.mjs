import { gzipSync } from 'node:zlib'
import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const budgetPath = resolve(root, 'performance-budget.json')
const outputPath = resolve(root, '.artifacts/performance/bundle.json')

/*
 * The budget is a claim about the bundle, so the measurement has to be one too.
 *
 * gzip output depends on who compresses it: the same entry chunk, byte for
 * byte, measured 253,998 B under one Bun and 256,119 B under the `latest` Bun
 * on CI — a 0.8% swing with no code behind it, enough to fail a gate 35 bytes
 * from its limit without anybody having changed anything. So this runs under
 * Node against real zlib, and names the level rather than inheriting whatever
 * the runtime happens to default to.
 */
const GZIP = { level: 6 }

const budget = JSON.parse(await readFile(budgetPath, 'utf8')).bundle
const html = await readFile(resolve(dist, 'index.html'), 'utf8')
const entryMatch = html.match(/<script[^>]+src="([^"]+\.js)"/)

if (!entryMatch) {
  throw new Error('Could not find the JavaScript entry point in dist/index.html')
}

const entryPath = resolve(dist, entryMatch[1].replace(/^\//, ''))
const entry = await readFile(entryPath)
const assetNames = await readdir(resolve(dist, 'assets'))
const workerNames = assetNames.filter((name) => /\.worker-[^.]+\.js$/.test(name))

if (workerNames.length === 0) {
  throw new Error('No procedural bake worker was emitted in dist/assets')
}

const workers = await Promise.all(workerNames.map(async (name) => {
  const path = resolve(dist, 'assets', name)
  return { name, rawBytes: (await stat(path)).size }
}))

// Everything else is a lazily-fetched chunk (the spectrometer profiles were
// the first). Splitting moves bytes off first load rather than removing
// them, so each chunk carries its own budget — otherwise this guard would go
// blind to exactly the code it pushed out of sight.
const entryName = entryMatch[1].split('/').at(-1)
const lazyNames = assetNames.filter(
  (name) => name.endsWith('.js') && name !== entryName && !workerNames.includes(name),
)
const lazy = await Promise.all(lazyNames.map(async (name) => {
  const path = resolve(dist, 'assets', name)
  return { name, gzipBytes: gzipSync(await readFile(path), GZIP).byteLength }
}))

const result = {
  entry: {
    name: entryName,
    rawBytes: entry.byteLength,
    gzipBytes: gzipSync(entry, GZIP).byteLength,
  },
  workers,
  lazy,
  budgets: budget,
}

await mkdir(dirname(outputPath), { recursive: true })
await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`)

const failures = []
if (result.entry.gzipBytes > budget.entryGzipBytes) {
  failures.push(
    `entry gzip ${result.entry.gzipBytes} B exceeds ${budget.entryGzipBytes} B`,
  )
}
for (const worker of workers) {
  if (worker.rawBytes > budget.workerRawBytes) {
    failures.push(
      `${worker.name} ${worker.rawBytes} B exceeds ${budget.workerRawBytes} B`,
    )
  }
}
for (const chunk of lazy) {
  if (chunk.gzipBytes > budget.lazyChunkGzipBytes) {
    failures.push(
      `${chunk.name} gzip ${chunk.gzipBytes} B exceeds ${budget.lazyChunkGzipBytes} B`,
    )
  }
}

console.table([
  {
    asset: result.entry.name,
    measurement: 'gzip',
    bytes: result.entry.gzipBytes,
    budget: budget.entryGzipBytes,
  },
  ...workers.map((worker) => ({
    asset: worker.name,
    measurement: 'raw',
    bytes: worker.rawBytes,
    budget: budget.workerRawBytes,
  })),
  ...lazy.map((chunk) => ({
    asset: chunk.name,
    measurement: 'gzip',
    bytes: chunk.gzipBytes,
    budget: budget.lazyChunkGzipBytes,
  })),
])

if (failures.length > 0) {
  console.error(`Bundle budget failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
} else {
  console.log(`Bundle budget passed. Details: ${outputPath}`)
}
