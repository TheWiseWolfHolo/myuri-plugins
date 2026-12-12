'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {applyOnce} = require('./selection')

function sample() {
  const document = { version: 7, getText: () => '  原句\r\n' }
  const range = { isEqual: other => range === other }
  const calls = []
  const editor = {
    document, selection: range, selections: [range],
    edit(callback, options) {
      callback({replace(where, value) {calls.push({where, value, options})}})
      return Promise.resolve(true)
    }
  }
  const context = {editor, document, range, version: document.version, text:document.getText()}
  const active = {current:editor}
  return {...context, active, apply:applyOnce(context, () => active.current), calls}
}

test('one requested range, one native undo group, no duplicate edit', async () => {
  const {range,apply,calls} = sample()
  const value = '  新句\r\n'
  assert.equal(await apply(value),true)
  assert.equal(await apply(value),false)
  assert.deepEqual(calls,[{where:range,value,options:{undoStopBefore:true,undoStopAfter:true}}])
})

for (const [reason,change] of Object.entries({
  'same text in another editor': s => s.active.current={...s.editor},
  'document reopened': s => s.editor.document={...s.document},
  'closed': s => s.document.isClosed=true,
  'version changed': s => s.document.version++,
  'range moved': s => s.editor.selection={},
  'another cursor': s => s.editor.selections.push(s.range),
  'text changed': s => s.document.getText = () => '原句'
})) {
  test('do not apply when '+reason,async()=>{
    const context=sample()
    change(context)
    assert.equal(await context.apply('提议'),false)
    assert.equal(context.calls.length,0)
  })
}
