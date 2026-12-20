#!/usr/bin/env node
// Runs the property tests of src/lib/world-save.property.test.ts on the code
// in CODE_ROOT, and reports them as formal.mjs reads a command claim:
// `compared <n>` or `differ <n>`, and `finding` or `holds` for each property in
// $FINDINGS. It runs 4,000 worlds per property unless FC_RUNS says otherwise,
// and FC_SEED passes through to the test.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = process.env.CODE_ROOT ?? process.cwd()
const test = 'src/lib/world-save.property.test.ts'
const properties = ['reopens_as_drawn', 'keeps_its_name', 'opens_any_saved_json', 'reopening_again_changes_nothing', 'cleaned_world_is_in_range', 'textures_are_the_apps_own', 'colours_in_range']
const findings = new Set((process.env.FINDINGS ?? '').split(' ').filter(Boolean))

const dir = mkdtempSync(join(tmpdir(), 'world-reopens-as-saved-'))
const report = join(dir, 'report.jsonl')
const r = spawnSync(join(root, 'node_modules/.bin/vitest'), ['run', test, '--reporter=dot', '-t', 'a saved world reopens as it was saved'], {
  cwd: root,
  // Twice the suite's runs: the rarest break needs about 600 worlds at seed 7.
  env: { FC_RUNS: '4000', ...process.env, FORMAL_REPORT: report },
  encoding: 'utf8',
})
const said = `${r.stdout ?? ''}${r.stderr ?? ''}`
const lines = existsSync(report) ? readFileSync(report, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
rmSync(dir, { recursive: true, force: true })

const missing = properties.filter((p) => !lines.some((l) => l.property === p))
if (r.status !== 0 || missing.length) {
  // The test file did not run to the end, so nothing was shown about the code.
  console.error(`vitest exited ${r.status}${missing.length ? `, and reported nothing on ${missing.join(', ')}` : ''}:\n${said.slice(-2000)}`)
  process.exit(2)
}

let compared = 0
const failed = []
const out = []
for (const l of lines) {
  if (findings.has(l.property)) {
    out.push(l.failed ? `finding ${l.property}\n${l.problem}\n${l.case}` : `holds ${l.property}`)
    continue
  }
  compared += l.ran
  out.push(`${l.property}: ${l.failed ? `fails after ${l.ran} generated worlds` : `held on ${l.ran} generated worlds`}`)
  if (l.failed) failed.push(l)
}

if (failed.length) {
  console.log(`differ ${failed.length}`)
  console.log(`${failed[0].property}: ${failed[0].problem}\n${failed[0].case}`)
  console.log(out.join('\n'))
  process.exit(1)
}
console.log(`compared ${compared}`)
console.log(out.join('\n'))
