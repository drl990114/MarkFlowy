import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isValidEdit, type Snapshot } from '../src/document.ts'
import { DocumentSync } from '../src/sync.ts'

function snapshot(text: string, version = 1): Snapshot {
  return { type: 'snapshot', version, text, eol: text.includes('\r\n') ? '\r\n' : '\n' }
}

test('opening and echoing an unchanged document do not create edits', () => {
  const text = '---\ntitle: 文档\n---\n\n# Hello\n\n- [ ] Test  \n'
  const sync = new DocumentSync(snapshot(text))
  assert.ok(sync.bind(text))
  assert.equal(sync.edit(text), undefined)
  assert.equal(sync.receive(snapshot(text), false), 'ignore')
})

test('preserves original blank lines and indentation on both sides of successive edits', () => {
  const original = 'Head\n- list\n\n\nTail\n\n'
  const model = 'Head\n\n- list\n\nTail\n'
  const sync = new DocumentSync(snapshot(original))
  assert.ok(sync.bind(model))
  assert.equal(sync.edit(model), undefined)
  let source = original
  let markdown = model
  let version = 1
  for (const [before, after] of [
    ['Head', 'New Head'],
    ['Tail', 'Tail End'],
    ['list', '列表'],
    ['New ', ''],
  ]) {
    markdown = markdown.replace(before, after)
    const change = sync.edit(markdown)
    assert.ok(isValidEdit(change, version, source))
    const patched = source.slice(0, change.start) + change.text + source.slice(change.end)
    source = source.replace(before, after)
    assert.equal(patched, source)
    assert.equal(sync.receive(snapshot(source, ++version), false), 'acknowledged')
    assert.equal(sync.edit(markdown), undefined)
  }
})

test('maps normalized whitespace to source offsets with CRLF and emoji', () => {
  const source = 'A😀\r\n- One\r\n'
  const sync = new DocumentSync(snapshot(source))
  assert.ok(sync.bind('A😀\n\n- One\n'))
  assert.deepEqual(sync.edit('A😀\n\n- Once\n'), {
    type: 'edit',
    version: 1,
    start: source.indexOf('e'),
    end: source.indexOf('e'),
    text: 'c',
  })
})

test('refuses to guess a position inside an ambiguous gap', () => {
  const sync = new DocumentSync(snapshot('abc\n- item'))
  assert.ok(sync.bind('abc\n\n- item'))
  assert.equal(sync.edit('abc\nx\n- item'), 'ambiguous')
  assert.equal(sync.edit('abcde'), 'ambiguous')
})

test('local edits preserve source markers normalized by Capricorn, including after undo', () => {
  for (const [source, model] of [
    ['- [X] Text', '- [x] Text'],
    ['+ [X] Text\n+ [ ] next', '+ [x] Text\n+ [ ] next'],
    ['001. one\n002. Text', '1. one\n2. Text'],
    ['1. one\n1. Text\n1. three', '1. one\n2. Text\n3. three'],
    ['3) one\n10) Text', '3) one\n4) Text'],
    ['  0. Text', '1. Text'],
    ['> first\nText', '> first\n> Text'],
    ['> # Text\n> body', '> # Text\n>\n> body'],
    ['## Text ##', '## Text'],
    ['  ###   Text   ###', '### Text'],
  ]) {
    for (const eol of ['\n', '\r\n']) {
      const original = ['Before', '', source, '', 'After', ''].join('\n').replace(/\n/g, eol)
      const visible = ['Before', '', model, '', 'After', ''].join('\n')
      const sync = new DocumentSync(snapshot(original))
      assert.ok(sync.bind(visible), source)
      assert.equal(sync.edit(visible), undefined)
      let raw = original
      let markdown = visible
      let version = 1
      for (const [find, value] of [
        ['Before', '之前😀'],
        ['Text', 'Text结尾'],
        ['Text', '开头Text'],
        ['After', '之后'],
      ]) {
        markdown = markdown.replace(find, value)
        const change = sync.edit(markdown)
        assert.ok(isValidEdit(change, version, raw), source + ' ' + find)
        const patched = raw.slice(0, change.start) + change.text + raw.slice(change.end)
        raw = raw.replace(find, value)
        assert.equal(patched, raw)
        assert.equal(sync.receive(snapshot(raw, ++version), false), 'acknowledged')
      }
      assert.equal(sync.receive(snapshot(original, ++version), false), 'replace')
      assert.ok(sync.bind(visible))
      assert.equal(sync.edit(visible), undefined)
    }
  }
})

test('paragraph breaks after a heading stay after its source closing hashes', () => {
  const raw = '## Title ##'
  const sync = new DocumentSync(snapshot(raw))
  assert.ok(sync.bind('## Title'))
  const next = '## Title\n\nBody'
  assert.deepEqual(sync.edit(next), {
    type: 'edit',
    version: 1,
    start: raw.length,
    end: raw.length,
    text: '\n\nBody',
  })
  const saved = raw + '\n\nBody'
  assert.equal(sync.receive(snapshot(saved, 2), false), 'acknowledged')
  assert.ok(sync.matches(next))
  assert.deepEqual(sync.edit('## Title!\n\nBody'), {
    type: 'edit',
    version: 2,
    start: 8,
    end: 8,
    text: '!',
  })
})

test('a ragged row cannot shift an edit onto a repeated cell in a different row', () => {
  const raw = [
    '| Name     | Value    |',
    '| -------- | -------- |',
    '| same     | same     | hidden |',
    '| same     | same     |',
    '| same     | same     |',
  ].join('\n')
  const model = '| Name | Value |\n| --- | --- |\n' + '| same | same |\n'.repeat(3).trimEnd()
  const sync = new DocumentSync(snapshot(raw))
  assert.equal(sync.bind(model), false)
  const at = model.lastIndexOf('same') + 4
  const start = raw.lastIndexOf('same') + 4
  assert.deepEqual(sync.edit(model.slice(0, at) + '!' + model.slice(at)), {
    type: 'edit',
    version: 1,
    start,
    end: start,
    text: '!',
  })
})

test('an uppercase checked task can be unchecked without rewriting other markers', () => {
  const original = '- [X] first\n- [X] second'
  const model = '- [x] first\n- [x] second'
  const sync = new DocumentSync(snapshot(original))
  assert.ok(sync.bind(model))
  const next = model.replace('[x]', '[ ]')
  assert.deepEqual(sync.edit(next), { type: 'edit', version: 1, start: 3, end: 4, text: ' ' })
  const raw = original.replace('[X]', '[ ]')
  assert.equal(sync.receive(snapshot(raw, 2), false), 'acknowledged')
  assert.equal(
    sync.receive({ ...snapshot(original, 3), history: 'undo' }, false, () => model),
    'acknowledged',
  )
  assert.equal(sync.edit(model), undefined)
  assert.equal(
    sync.receive({ ...snapshot(raw, 4), history: 'redo' }, false, () => next),
    'acknowledged',
  )
  assert.deepEqual(sync.edit(next + '!'), {
    type: 'edit',
    version: 4,
    start: raw.length,
    end: raw.length,
    text: '!',
  })
  const literal = new DocumentSync(snapshot('plain [X] text'))
  assert.equal(literal.bind('plain [x] text'), false)
  assert.equal(literal.edit('plain [ ] text'), 'ambiguous')
})

test('protects unmatched Markdown locally, including truncated or padded table rows', () => {
  for (const [source, model] of [
    ['| A | B |\n| --- | --- |\n| a | b | hidden |', '| A | B |\n| --- | --- |\n| a | b |'],
    ['| A | B |\n| --- | --- |\n| single |', '| A | B |\n| --- | --- |\n| single |  |'],
    ['a-----b', 'a---b'],
    ['<custom id="keep">abc</custom>', 'abc'],
    ['hidden\n\nVisible', 'Visible'],
    ['raw only', 'model only'],
  ]) {
    const original = 'First\n\n' + source + '\n\nLast'
    const visible = 'First\n\n' + model + '\n\nLast'
    const sync = new DocumentSync(snapshot(original))
    assert.equal(sync.bind(visible), false)
    assert.equal(sync.edit(visible), undefined)
    assert.equal(sync.edit('replace everything'), 'ambiguous')
    assert.equal(sync.waitingForHost, false)
    assert.deepEqual(sync.edit('初' + visible), {
      type: 'edit',
      version: 1,
      start: 0,
      end: 0,
      text: '初',
    })
    const raw = '初' + original
    assert.equal(sync.receive(snapshot(raw, 2), false), 'acknowledged')
    assert.deepEqual(sync.edit('初' + visible + '!'), {
      type: 'edit',
      version: 2,
      start: raw.length,
      end: raw.length,
      text: '!',
    })
  }
})

test('preserves padded tables across successive edits before, inside and after them', () => {
  const first = [
    '| Input                 | Result       |',
    '| --------------------- | ------------ |',
    '| Three backticks       | Fenced code  |',
  ]
  const second = [
    '| Action 操作    | macOS     | Windows / Linux |',
    '| :------------- | :-------: | --------------: |',
    '| Open           | Cmd       | Ctrl            |',
  ]
  for (const eol of ['\n', '\r\n']) {
    let source = ['# Title', '', ...first, '', 'Middle', '', ...second, '', 'Tail', ''].join(eol)
    let model = source.replace(/ {2,}/g, ' ').replace(/-{4,}/g, '---').replace(/\r\n/g, '\n')
    const sync = new DocumentSync(snapshot(source))
    assert.ok(sync.bind(model))
    assert.equal(sync.edit(model), undefined)
    let version = 1
    for (const [oldValue, newValue] of [
      ['Title', '标题😀'],
      ['Result', 'Results'],
      ['Fenced code', '代码块'],
      ['Middle', '中间'],
      ['Cmd', 'Command'],
      ['Tail', 'Tail end'],
    ]) {
      model = model.replace(oldValue, newValue)
      const change = sync.edit(model)
      assert.ok(isValidEdit(change, version, source))
      const patched = source.slice(0, change.start) + change.text + source.slice(change.end)
      source = source.replace(oldValue, newValue)
      assert.equal(patched, source)
      assert.equal(sync.receive(snapshot(source, ++version), false), 'acknowledged')
      assert.equal(sync.edit(model), undefined)
    }
  }
})

test('accepts compact, short and escaped-pipe table syntax without rewriting it', () => {
  const source = '|A\\|B|C|\n|:-|----------:|\n|1|2|\n\nEnd'
  const model = '| A\\|B | C |\n| :--- | ---: |\n| 1 | 2 |\n\nEnd'
  const sync = new DocumentSync(snapshot(source))
  assert.ok(sync.bind(model))
  assert.deepEqual(sync.edit(model + '!'), {
    type: 'edit',
    version: 1,
    start: source.length,
    end: source.length,
    text: '!',
  })
})

test('targets the right cell with repeated rows, empty cells and optional outer pipes', () => {
  const source = [
    'Key     | Value',
    ':------ | --------:',
    'same    | same',
    'same    | same',
    '|same   |         |',
    '',
  ].join('\r\n')
  const model = '| Key | Value |\n| :--- | ---: |\n| same | same |\n| same | same |\n| same |  |\n'
  const sync = new DocumentSync(snapshot(source))
  assert.ok(sync.bind(model))
  const position = model.lastIndexOf('same |\n')
  const next = model.slice(0, position) + 'new' + model.slice(position)
  const start = source.lastIndexOf('same\r\n')
  assert.deepEqual(sync.edit(next), { type: 'edit', version: 1, start, end: start, text: 'new' })
  const patched = source.slice(0, start) + 'new' + source.slice(start)
  assert.equal(sync.receive(snapshot(patched, 2), false), 'acknowledged')
  const empty = patched.lastIndexOf('|         |') + 2
  assert.deepEqual(sync.edit(next.replace('|  |', '| 例 |')), {
    type: 'edit',
    version: 2,
    start: empty,
    end: empty,
    text: '例',
  })
})

test('preserves original table formatting on undo and stops an ambiguous structural edit', () => {
  const source = '| A      | B  |\n| ------ | --- |\n| same   | x   |\n'
  const model = '| A | B |\n| --- | --- |\n| same | x |\n'
  const sync = new DocumentSync(snapshot(source))
  assert.ok(sync.bind(model))
  assert.ok(sync.edit(model.replace('same', 'other')))
  assert.equal(sync.receive(snapshot(source.replace('same', 'other'), 2), false), 'acknowledged')
  assert.equal(sync.receive(snapshot(source, 3), false), 'replace')
  assert.ok(sync.bind(model))
  assert.equal(sync.edit(model), undefined)
  assert.equal(sync.edit(model.replace('--- | ---', '--- | --- | ---')), 'ambiguous')
  assert.equal(sync.waitingForHost, false)
})

test('does not treat other dashes, changed column alignment or cell data as table padding', () => {
  const original = '| A | B |\n| :-------- | -------: |\n| x | y |'
  const model = '| A | B |\n| :--- | ---: |\n| x | y |'
  for (const [source, imported] of [
    ['---', '-----'],
    ['a-----b', 'a---b'],
    ['| ----- | ----- |', '| --- | --- |'],
    ['```md\n' + original + '\n```', '```md\n' + model + '\n```'],
    [original, model.replace(':---', '---:')],
    [original, model.replace('---:', '---')],
    [original, model.replace('---:', '---: | ---')],
    [original, model.replace('x', 'y')],
    [original, model.replace('x', '\u00a0x')],
    [original + '\n\n- [X] task', model + '\n\n- [ ] task'],
  ]) {
    assert.equal(new DocumentSync(snapshot(source)).bind(imported), false, source)
  }
})

test('a source replacement clears obsolete offset mappings', () => {
  const sync = new DocumentSync(snapshot('A\n- B'))
  assert.ok(sync.bind('A\n\n- B'))
  assert.equal(sync.receive(snapshot('New file', 2), false), 'replace')
  assert.ok(sync.bind('New file'))
  assert.deepEqual(sync.edit('Newer file'), {
    type: 'edit',
    version: 2,
    start: 3,
    end: 3,
    text: 'er',
  })
})

test('sends only the changed text and never splits an emoji', () => {
  const sync = new DocumentSync(snapshot('# Title\n\nA😀B', 4))
  assert.deepEqual(sync.edit('# Title\n\nA😁B'), {
    type: 'edit',
    version: 4,
    start: 10,
    end: 12,
    text: '😁',
  })
})

test('preserves CRLF, exact trailing newline and edits following a surrogate pair', () => {
  const base = '😀\r\n行\r\n'
  const sync = new DocumentSync(snapshot(base))
  assert.ok(sync.bind('😀\n行\n'))
  const change = sync.edit('😀\n行\n尾\n')
  assert.ok(change && isValidEdit(change, 1, base))
  assert.equal(
    base.slice(0, change.start) + change.text + base.slice(change.end),
    '😀\r\n行\r\n尾\r\n',
  )
})

test('coalesces input while waiting and submits against the acknowledged version', () => {
  const sync = new DocumentSync(snapshot(''))
  assert.ok(sync.edit('a'))
  assert.equal(sync.edit('ab'), undefined)
  assert.equal(sync.receive(snapshot('a', 2), false), 'acknowledged')
  assert.deepEqual(sync.edit('abc'), { type: 'edit', version: 2, start: 1, end: 1, text: 'bc' })
  assert.equal(sync.receive(snapshot('a', 2), false), 'ignore')
  assert.equal(sync.receive(snapshot('abc', 3), false), 'acknowledged')
  assert.equal(sync.edit('abc'), undefined)
})

test('deleting the entire file is an in-flight change even when the text is empty', () => {
  const sync = new DocumentSync(snapshot('abc'))
  assert.deepEqual(sync.edit(''), { type: 'edit', version: 1, start: 0, end: 3, text: '' })
  assert.equal(sync.edit('new'), undefined)
  assert.equal(sync.receive(snapshot('', 2), false), 'acknowledged')
  assert.ok(isValidEdit(sync.edit('new'), 2, ''))
})

test('source changes and undo replace a clean view without bouncing back', () => {
  const sync = new DocumentSync(snapshot('before'))
  assert.equal(sync.receive(snapshot('after', 4), false), 'replace')
  assert.equal(sync.edit('after'), undefined)
  assert.equal(sync.receive(snapshot('before', 5), false), 'replace')
  assert.equal(sync.edit('before'), undefined)
})

test('host undo and redo accept a matching local replay including preserved source formatting', () => {
  const before = 'A😀\r\n- One\r\n'
  const model = 'A😀\n\n- One\n'
  const after = before.replace('One', 'One!')
  const sync = new DocumentSync(snapshot(before))
  assert.ok(sync.bind(model))
  assert.ok(sync.edit(model.replace('One', 'One!')))
  assert.equal(sync.receive(snapshot(after, 2), false), 'acknowledged')
  for (const history of ['undo', 'redo'] as const) {
    const undo = history === 'undo'
    const next = snapshot(undo ? before : after, undo ? 3 : 4)
    const markdown = undo ? model : model.replace('One', 'One!')
    const result = sync.receive({ ...next, history }, false, (direction) => {
      assert.equal(direction, history)
      return markdown
    })
    assert.equal(result, 'acknowledged')
    assert.equal(sync.waitingForHost, false)
    assert.equal(sync.snapshot.text, next.text)
    assert.equal(sync.edit(markdown), undefined)
  }
})

test('coalesced history checks the complete source and keeps CRLF and hidden formatting intact', () => {
  const raw = 'Title\r\n- [X] '
  const model = 'Title\n\n- [x] '
  const sync = new DocumentSync(snapshot(raw + 'start'))
  assert.ok(sync.bind(model + 'start'))
  assert.ok(sync.edit(model + 'first'))
  sync.edit(model + 'other')
  sync.edit(model + 'final')
  assert.equal(sync.receive(snapshot(raw + 'first', 2), false), 'acknowledged')
  assert.ok(sync.edit(model + 'final'))
  assert.equal(sync.receive(snapshot(raw + 'final', 3), false), 'acknowledged')

  for (const [direction, target, version] of [
    ['undo', 'first', 4],
    ['redo', 'final', 5],
  ] as const) {
    const steps = ['other', target]
    const next = { ...snapshot(raw + target, version), history: direction }
    assert.equal(
      sync.receive(next, false, () => model + steps.shift()),
      'acknowledged',
    )
    assert.deepEqual(steps, [])
    assert.equal(sync.edit(model + target), undefined)
  }
  assert.deepEqual(sync.edit(model + 'final!'), {
    type: 'edit',
    version: 5,
    start: raw.length + 5,
    end: raw.length + 5,
    text: '!',
  })
})

test('coalesced typing can replay in one step and an external change invalidates local history', () => {
  const sync = new DocumentSync(snapshot(''))
  assert.ok(sync.edit('a'))
  sync.edit('ab')
  sync.edit('abc')
  assert.equal(sync.receive(snapshot('a', 2), false), 'acknowledged')
  assert.ok(sync.edit('abc'))
  assert.equal(sync.receive(snapshot('abc', 3), false), 'acknowledged')
  let calls = 0
  const replay = () => {
    calls++
    return 'a'
  }
  assert.equal(
    sync.receive({ ...snapshot('a', 4), history: 'undo' }, false, replay),
    'acknowledged',
  )
  assert.equal(calls, 1)
  assert.equal(sync.receive(snapshot('source', 5), false), 'replace')
  assert.equal(sync.receive({ ...snapshot('a', 6), history: 'undo' }, false, replay), 'replace')
  assert.equal(calls, 1)
})

test('input canceled while awaiting the host stays with the preceding undo step', () => {
  const sync = new DocumentSync(snapshot('word'))
  assert.ok(sync.edit('word!'))
  sync.edit('word!\n\n')
  sync.edit('word!')
  assert.equal(sync.receive(snapshot('word!', 2), false), 'acknowledged')
  assert.equal(sync.edit('word!'), undefined)
  const steps = ['word!\n\n', 'word!', 'word']
  assert.equal(
    sync.receive({ ...snapshot('word', 3), history: 'undo' }, false, () => steps.shift()),
    'acknowledged',
  )
  assert.deepEqual(steps, [])
  const redo = ['word!', 'word!\n\n', 'word!']
  assert.equal(
    sync.receive({ ...snapshot('word!', 4), history: 'redo' }, false, () => redo.shift()),
    'acknowledged',
  )
  assert.deepEqual(redo, [])
})

test('never replays stale snapshots, competing input, local acknowledgements or source edits', () => {
  const sync = new DocumentSync(snapshot('a'))
  const undo = { ...snapshot('b', 2), history: 'undo' as const }
  const unexpected = (): never => assert.fail('unexpected replay')
  assert.equal(sync.receive(undo, true, unexpected), 'conflict')
  assert.ok(sync.edit('ab'))
  assert.equal(sync.receive(undo, false, unexpected), 'conflict')
  assert.equal(sync.receive({ ...undo, text: 'ab' }, false, unexpected), 'acknowledged')
  assert.equal(sync.receive(undo, false, unexpected), 'ignore')
  assert.equal(sync.receive(snapshot('c', 3), false, unexpected), 'replace')
  assert.equal(sync.receive({ ...undo, version: 4 }, false, () => 'wrong'), 'replace')
  assert.equal(sync.snapshot.text, 'b')
  assert.equal(sync.waitingForHost, false)
  assert.equal(sync.edit('b'), undefined)
  assert.equal(sync.receive({ ...undo, version: 5 }, false, () => undefined), 'replace')
})

test('a competing source edit cannot overwrite queued input or an IME candidate', () => {
  const sync = new DocumentSync(snapshot('first'))
  assert.equal(sync.receive(snapshot('external', 2), true), 'conflict')
  assert.ok(sync.bind('first'))
  assert.ok(sync.edit('local'))
  assert.equal(sync.receive(snapshot('external', 2), false), 'conflict')
  assert.equal(sync.receive(snapshot('local', 2), true), 'acknowledged')
})

test('rejects stale, malformed, empty and unrepresentable ranges', () => {
  const source = '😀\r\nx'
  const valid = { type: 'edit', version: 3, start: 4, end: 5, text: 'y' }
  assert.ok(isValidEdit(valid, 3, source))
  for (const invalid of [
    null,
    'edit',
    {},
    { ...valid, type: 'other' },
    { ...valid, text: 0 },
    { ...valid, text: 'x' },
    { ...valid, start: -1 },
    { ...valid, end: 6 },
    { ...valid, end: 2 },
    { ...valid, start: 4.5 },
    { ...valid, start: 1 },
    { ...valid, start: 3 },
    { ...valid, version: 2 },
  ]) {
    assert.equal(isValidEdit(invalid, 3, source), false)
  }
})
