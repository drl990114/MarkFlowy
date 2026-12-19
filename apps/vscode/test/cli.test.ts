import assert from 'node:assert/strict'
import { realpath } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import {
  compatible,
  desktopExtensions,
  findExecutable,
  openArgs,
  openResult,
  runCli,
  SingleFlight,
  supportsDesktop,
} from '../src/cli.ts'

const path = resolve('文件夹/--中文 & $(echo ignored) "x".md')
const result = { path, ready: true, open: true, visible: true, applied: true }
const receipt = { protocolVersion: 1, ok: true, code: 'content_applied', result }

test('external extensions can be customized or disabled independently', () => {
  const allowed = desktopExtensions([
    'MD',
    'md',
    ' .Markdown ',
    '.txt',
    '../exe',
    '*',
    '..md',
    '',
    22,
  ])
  assert.deepEqual(allowed, ['.md', '.markdown', '.txt'])
  assert.equal(supportsDesktop('ReadMe.mD', allowed), true)
  assert.equal(supportsDesktop('source.mdx', allowed), false)
  assert.equal(supportsDesktop('a.txt', allowed), true)
  assert.equal(supportsDesktop('ReadMe.md', desktopExtensions([])), false)
})

test('file arguments are literal and Save and Open requires applied content', async () => {
  assert.deepEqual(openArgs(path, false), [
    'file',
    'open',
    '--wait',
    'visible',
    '--json',
    '--',
    path,
  ])
  const args = openArgs(path, true)
  assert.deepEqual(args, ['file', 'open', '--wait', 'applied', '--json', '--', path])
  const response = await runCli(process.execPath, [
    '-e',
    'console.log(JSON.stringify(process.argv.slice(1)))',
    '--',
    ...args,
  ])
  assert.deepEqual(response, { exit: 0, output: args })
})

test('probe the protocol even when the desktop is not running', () => {
  assert.ok(compatible({ exit: 0, output: { cliProtocolVersion: 1, running: false } }))
  assert.ok(!compatible({ exit: 0, output: { cliProtocolVersion: 2 } }))
  assert.ok(!compatible({ exit: 1, output: { cliProtocolVersion: 1 } }))
  assert.ok(!compatible({ exit: 0, output: undefined }))
})

test('relative and workspace executables are never selected', async () => {
  const node = await realpath(process.execPath)
  assert.equal(await findExecutable('./markflowy', []), undefined)
  assert.equal(await findExecutable(process.execPath, [dirname(node)]), undefined)
  assert.equal(await findExecutable(process.execPath, []), node)
})

test('only a matching ready and visible file receipt confirms the open', () => {
  assert.equal(openResult({ exit: 0, output: receipt }, path, true), 'applied')
  for (const extra of [
    { path: 'other' },
    { open: false },
    { visible: false },
    { applied: false },
    { ready: false },
  ]) {
    assert.equal(
      openResult({ exit: 0, output: { ...receipt, result: { ...result, ...extra } } }, path, false),
      'failed',
    )
  }
  for (const output of [
    null,
    'ok',
    {},
    { ...receipt, protocolVersion: 2 },
    { ...receipt, ok: false },
  ]) {
    assert.equal(openResult({ exit: 0, output }, path, true), 'failed')
  }
  assert.equal(openResult({ exit: 1, output: receipt }, path, true), 'failed')
})

test('visible, conflicting and unconfirmed revisions stay distinct', () => {
  const visible = { ...receipt, code: 'file_visible', result: { ...result, applied: false } }
  assert.equal(openResult({ exit: 0, output: visible }, path, false), 'visible')
  assert.equal(openResult({ exit: 0, output: visible }, path, true), 'failed')
  assert.equal(
    openResult(
      { exit: 1, output: { ...receipt, ok: false, code: 'content_conflict' } },
      path,
      true,
    ),
    'conflict',
  )
  assert.equal(
    openResult({ exit: 1, output: { ...receipt, ok: false, code: 'timeout' } }, path, false),
    'timeout',
  )
  assert.equal(openResult({ exit: 'timeout', output: undefined }, path, true), 'timeout')
})

test('duplicate launches share one request and failures can be retried', async () => {
  const launcher = new SingleFlight()
  let calls = 0
  const work = async () => {
    calls++
  }
  const first = launcher.run(path, work)
  const duplicate = launcher.run(path, work)
  assert.equal(first, duplicate)
  await Promise.all([first, duplicate, launcher.run('other.md', work)])
  assert.equal(calls, 2)
  await assert.rejects(
    launcher.run(path, async () => {
      throw new Error('launch failed')
    }),
  )
  await launcher.run(path, work)
  assert.equal(calls, 3)
})
