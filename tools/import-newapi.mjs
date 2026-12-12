// Offline build tool. Imports are resolved only inside the already audited
// source set. The release contains JSON, never these modules or this tool.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, posix, resolve } from 'node:path'
import { isDeepStrictEqual as same } from 'node:util'
import vm from 'node:vm'

const [dir, action] = process.argv.slice(2)
if (!dir || !['--check', '--write'].includes(action) || process.argv.length !== 4)
  throw Error('node --experimental-vm-modules tools/import-newapi.mjs <newapi> --check|--write')
if (!vm.SourceTextModule) throw Error('Enable --experimental-vm-modules on Node 24')
const root = resolve(dir)
const dest = resolve(import.meta.dirname, '../plugins')
const sha = data => createHash('sha256').update(data).digest('hex')
const json = value => JSON.stringify(value, null, 2) + '\n'

// Reviewed package paths and SHA-256 of UTF-8 with LF endings at 008958b.
// No discovery, package.json lookup, unpinned dependencies or auto-update.
const reviewed = {
  "plugins/featherless-native/1.0.6/plugin.js": "2672697d38dd6674607448b35a6caea0be43b44399b7656a5ef636b44b302551",
  "plugins/fireworks-native/1.0.3/plugin.js": "7fa16b16698fa405fe858018abb6bb209e1183492b08b8fb181586027dac5ced",
  "plugins/groq-native/1.0.4/plugin.js": "9a188f844a78c5c75b7671f6c688d6e8e81247aa0ca2558518ae701a7b25626b",
  "plugins/huggingface-native/1.0.3/plugin.js": "e90fa4d6a14b0bcad3e569e3be98dfae591d1665cdd73c4a01abc909ef08a988",
  "plugins/k-exaone-native/1.0.3/plugin.js": "4241f409b5ceca3c8926349c6009f3773d9dbd76f1e0ab3b6d71cb7e1fec7ad6",
  "plugins/mercury-native/1.0.3/plugin.js": "a93fe20646fc831d4568acf6ba7d96ee4cf4044f24a7ee9cfed83290474f4731",
  "plugins/minimax-native/1.0.4/plugin.js": "885660fb9f8c2e1cf406355f5a11eb4308dff2495f70d3342d662be6f359c9ee",
  "plugins/modelscope-native/1.0.3/plugin.js": "bceceacc73d4f1db5bfcd6d25cb9021c9c2aa5d6ef78be5711f6819b85336aba",
  "plugins/moonshot-native/1.0.3/plugin.js": "27771f7c1f937d797332e371e78a658175937893e3f702335746a8e60b3e6203",
  "plugins/nebius-native/1.0.3/plugin.js": "aee849c2e4b2dafb79310ecf98cf8842fb2831192acfe1996cc1361579096b37",
  "plugins/nvidia-nim-native/1.0.3/plugin.js": "9c6f4f8a770c2de92f4e42827c85e59c7ca9763c356b7df00a1a9db880079f5b",
  "plugins/ollama-native/1.0.3/plugin.js": "e7a0e29cfefb3b31b98778f5c48bbd3058bf620ebb83fc3991e9cc496a043739",
  "plugins/poolside-native/1.0.5/plugin.js": "77283c695b14e7c0a7514e6c7fffa0287018c723e1234762937f4efbc53a06ea",
  "plugins/sarvam-native/1.0.3/plugin.js": "262ad9a3a3523b6095f296f5e1b9e2f24f96536427e9452ddd28e7074306dd38",
  "plugins/subq-native/1.0.2/plugin.js": "bbd01940d9d34fd722d8d2e0b876ba5f3abaa70fffb6262d4493204420d188a1",
  "plugins/tokenrhythm-native/1.0.3/plugin.js": "33de49767da1353603686715b81a92e343f06cd9845223b46de000af142c542b",
  "plugins/vercel-native/1.0.5/plugin.js": "138633e214d814520c30c8993340b92e2a81a0494d86c1d91022188b6ff8fffd",
  "tools/plugin-shared/provider-common.js": "14449e63563f169f52cd2261951e6671ad5469deaf30e8c145b84b0ba4d713b4",
  "tools/plugin-shared/messages.js": "97fc18a61c3ab316ac70aad6b44318e8e631f89010da49905207c9f3e7f4d209",
  "tools/plugin-shared/sse-thinking.js": "cca0ce4281d9673e661ed1fa5f9c3cfa47703cff4d09f96418d8b6f4db8edecd"
}
const sources = new Map()
for (const [path, hash] of Object.entries(reviewed)) {
  const leaf = path.split('/')
  // Scope filesystem metadata reads to the same two approved trees.
  let file = leaf[0] === 'tools' ? join(root, leaf.shift()) : root
  for (const part of leaf) {
    file = join(file, part)
    if (lstatSync(file).isSymbolicLink()) throw Error('Unexpected link: '+path)
  }
  const text = readFileSync(file, 'utf8').replace(/\r\n/g,'\n')
  if (sha(text) !== hash) throw Error('Unreviewed source. Review this revision before updating its pin: '+path)
  sources.set(path, text)
}

async function load(path) {
  // Hash verification above is the trust boundary. A fresh VM isolates
  // module state; it is not a sandbox for unknown user programs.
  const context = vm.createContext(Object.create(null), {codeGeneration:{strings:false,wasm:false}})
  const modules = new Map()
  function module(id) {
    const text = sources.get(id)
    if (!text) throw Error('Unapproved import '+id)
    if (!modules.has(id))
      modules.set(id, new vm.SourceTextModule(text, {context,identifier:id}))
    return modules.get(id)
  }
  const entry = module(path)
  await entry.link((spec, from) => {
    const id = posix.join(posix.dirname(from.identifier), spec)
    if (!spec.startsWith('.') || !id.startsWith('tools/plugin-shared/')) throw Error('Invalid shared import')
    return module(id)
  })
  await entry.evaluate({timeout:1000})
  context.meta = entry.namespace.meta
  context.convert = entry.namespace.convertRequest
  const value = script => JSON.parse(vm.runInContext(script, context, {timeout:2000}))
  const meta = value('JSON.stringify({key:meta.key,version:meta.version,name:meta.name.en,models:meta.models,relay:meta.relay})')
  const route = meta.relay.find(r=>r.incoming_path==='/v1/chat/completions')
  if (route?.upstream_path !== '/v1/chat/completions' || route.converter !== 'plugin')
    throw Error('A native server route is required by '+path)
  if (path !== 'plugins/'+meta.key+'/'+meta.version+'/plugin.js') throw Error('Mismatched source '+path)
  return {meta, apply(rows) {
    context.batch = JSON.stringify(rows.map(body => ({body, model:body.model, stream:true, path:'/v1/chat/completions', method:'POST'})))
    return value('JSON.stringify(JSON.parse(batch).map(request=>convert({},request)))')
  }}
}

const levels = ['none','minimal','low','medium','high','xhigh','max']
const efforts = ['default',...levels]
const temperatures = [0,0.001,0.01,0.2,0.5,0.73,1,1.7,2]
const allowed = new Set([
  'reasoning_effort','reasoning_format','include_reasoning','reasoning.effort','reasoning_split',
  'thinking.type','thinking.keep','chat_template_kwargs.enable_thinking',
  'chat_template_kwargs.thinking','chat_template_kwargs.clear_thinking',
  'chat_template_kwargs.preserve_thinking','chat_template_kwargs.reasoning_budget',
  'max_tokens','max_completion_tokens','skip_special_tokens','enable_thinking'
])

// Shapes emitted by the native Chat Completions encoder. In particular,
// Myuri sends an empty string for tool-only replies, with no internal state.
const user = {role:'user',content:'合成输入'}
const dialog = [{role:'system',content:'离线演示'},user,{role:'assistant',content:'初稿'}, {role:'user',content:'后续输入'}]
const picture = {role:'user',content:[{type:'text',text:'示例'},{type:'image_url',image_url:{url:'data:image/png;base64,QUJD'}}]}
const tools = [{type:'function',function:{name:'local_demo',description:'fixture',parameters:{type:'object',properties:{}}}}]
const history = [user,{role:'assistant',content:'',tool_calls:[{id:'local_call_1',type:'function',function:{name:'local_demo',arguments:'{}'}}]},{role:'tool',tool_call_id:'local_call_1',content:'示例'}]
const examples = [{messages:[user]},{messages:dialog},{messages:[picture]},{messages:[user],tools},{messages:history,tools}]
function projection(out, input) {
  if (!out || Object.keys(out).some(k=>!['body','state','stream'].includes(k)) || out.stream!==true)
    throw Error('extra headers, transport or operation')
  const {model,stream,messages,tools,...rest} = out.body
  if (model!==input.model || !same(messages,input.messages) || !same(tools,input.tools) || stream!==true)
    throw Error('changes model, stream, content or tools')
  return rest
}
function flatten(object,prefix='',result={}) {
  for (const [key,value] of Object.entries(object)) {
    if (!/^[a-z_]+$/.test(key)) throw Error('unsupported property')
    const path=prefix+key
    if (value!==null && typeof value==='object') {
      if (Array.isArray(value) || !Object.keys(value).length) throw Error('non-scalar parameter')
      flatten(value,path+'.',result)
    } else {
      if (!allowed.has(path)) throw Error('out-of-contract parameter '+path)
      result[path]=value
    }
  }
  return result
}

// Collapse aliases for the menu only. Every requested input retains its own
// wire mapping, including off -> low for an always-on family.
function menu(table) {
  const groups=[]
  for (const level of levels) {
    const row=table[level]
    const previous=groups.find(g=>same(g.row,row))
    if (previous) previous.levels.push(level)
    else groups.push({row,levels:[level]})
  }
  if (groups.length===1 && same(groups[0].row,table.default)) return []
  const chosen = new Set()
  for (const group of groups) {
    const {row,levels:aliases}=group
    const target=row.reasoning_effort || row['reasoning.effort']
    if (aliases.includes(target)) chosen.add(target)
    else if (aliases.includes('none') && !aliases.includes('low')) chosen.add('none')
    else if (aliases.includes('medium')) chosen.add('medium')
    else if (aliases.includes('high')) chosen.add('high')
    else chosen.add(aliases.at(-1))
  }
  return levels.filter(level=>chosen.has(level))
}

function profile(adapter,model) {
  const rows=[]
  for (const effort of efforts) {
    for (const example of examples) {
      rows.push({model,stream:true,...example,...(effort==='default'?{}:{reasoning_effort:effort})})
    }
  }
  for (const temperature of temperatures) rows.push({model,stream:true,messages:[user],temperature})
  const replies = adapter.apply(rows)
  if (!same(replies,adapter.apply(rows))) throw Error('nondeterministic conversion')
  const table={}, cases=[]
  for (const [i,effort] of efforts.entries()) {
    const start=i*examples.length
    const expected=projection(replies[start],rows[start])
    for (let n=start+1;n<start+examples.length;n++) {
      if (!same(expected,projection(replies[n],rows[n]))) throw Error('depends on payload shape')
    }
    table[effort]=flatten(expected)
    cases.push({model,effort,expected})
  }
  const control={efforts:menu(table),by_effort:table}
  const sample=temperatures.map((temperature,i)=>{
    const index=examples.length*efforts.length+i
    const expected=projection(replies[index],rows[index])
    const {temperature:t,...other}=expected
    if (!same(flatten(other),table.default)) throw Error('temperature modifies other fields')
    return {temperature,expected,t}
  })
  // Verify the discontinuities in the reviewed code explicitly. A zero
  // replacement does not establish a positive lower bound.
  const extra = new Set([0,0.73,2])
  if (adapter.meta.key === 'subq-native') {
    if (sample.some(({temperature,t})=>t!==(temperature===1?1:undefined)))
      throw Error('SubQ temperature policy changed')
    control.temperature=true
    control.temperature_allowed=[1]
    extra.add(0.001)
    extra.add(1)
  } else if (adapter.meta.key === 'minimax-native') {
    if (sample.some(({temperature,t})=>t!==(temperature===0?0.01:Math.min(1,temperature))))
      throw Error('MiniMax temperature policy changed')
    control.temperature=true
    control.temperature_zero=0.01
    control.temperature_range=[0,1]
    extra.add(0.001)
    extra.add(1)
  } else if (sample.every(row=>row.t===undefined)) control.temperature=false
  else {
    const low=sample[0].t, high=sample.at(-1).t
    if (!Number.isFinite(low)||!Number.isFinite(high)||low>high||
        sample.some(({t,temperature})=>t!==Math.min(high,Math.max(low,temperature)))) {
      throw Error('non-equivalent temperature rule')
    }
    control.temperature=true
    if (low!==0 || high!==2) control.temperature_range=[low,high]
  }
  for (const {temperature,expected} of sample.filter(row=>extra.has(row.temperature))) {
    cases.push({model,effort:'default',temperature,expected})
  }
  return {control,cases}
}

const output = new Map()
const paths = new Set()
const excluded = []
let total=0, count=0, seen=0
for (const file of sources.keys()) {
  if (!file.startsWith('plugins/')) continue
  const adapter=await load(file)
  const {key,version,name,models}=adapter.meta
  const manifest={schema:1,id:key,version,name:name+' · 对话',auth:'bearer',chat:'chat_completions',models:{}}
  const replay={kind:'chat',controls:[],cases:[]}
  for (const model of models) {
    if (/(?:embed|rerank|whisper|transcri|(?:^|[/_-])(?:asr|tts|morph|image|speech|audio|video)(?:$|[/_-]))/i.test(model)) {
      excluded.push([key,model,'not standard chat'])
      continue
    }
    const {control,cases}=profile(adapter,model)
    if (!control.efforts.length && !Object.keys(control.by_effort.default).length && control.temperature && !control.temperature_range) {
      excluded.push([key,model,'no distinct mapping'])
      continue
    }
    for (const entry of Object.values(control.by_effort)) {
      for (const path of Object.keys(entry)) paths.add(path)
    }
    manifest.models[model]=control
    replay.cases.push(...cases)
  }
  const ids=Object.keys(manifest.models)
  if (!ids.length) continue
  const model=ids.find(id=>manifest.models[id].efforts.length>1) || ids[0]
  manifest.examples={chat:model}
  replay.controls.push(model)
  const data=json(manifest), tests=json(replay)
  if (Math.max(Buffer.byteLength(data),Buffer.byteLength(tests)) > 256*1024)
    throw Error(key+' exceeds the host size limit')
  output.set(key,{version,data,tests})
  count+=replay.cases.length
  total+=ids.length
  seen++
  console.log(key,version,ids.length,'models',replay.cases.length,'cases')
}

const indexFile=join(dest,'lock.json')
const original=readFileSync(indexFile,'utf8')
const index=JSON.parse(original)
const writes=[]
for (const [key,{version,data,tests}] of output) {
  const folder=join(dest,key,version)
  const pin={sha256:sha(data),version,replay:sha(tests),source:'myuri-plugins/plugins/'+key+'/'+version}
  if (index[key] && !same(index[key],pin)) throw Error('Existing release pin differs: '+key)
  index[key]=pin
  for (const [name,bytes] of [['manifest.json',data],['replay.json',tests]]) {
    const target=join(folder,name)
    for (const entry of [join(dest,key),folder,target]) {
      if (existsSync(entry) && lstatSync(entry).isSymbolicLink()) throw Error('Refusing an output link')
    }
    if (!existsSync(target)) {
      if (action==='--check') throw Error('Missing '+target)
      writes.push({folder,target,bytes})
    } else if (readFileSync(target,'utf8')!==bytes) {
      throw Error('A local file differs. Leave it intact and review: '+target)
    }
  }
}
for (const {folder,target,bytes} of writes) {
  mkdirSync(folder,{recursive:true})
  writeFileSync(target,bytes,{flag:'wx'})
}
if (!same(JSON.parse(original),index)) {
  if (action==='--check') throw Error('Lock file missing new adapters')
  writeFileSync(indexFile,json(index))
}
console.log('Total:',seen,'adapters,',total,'models,',count,'replay cases')
console.log('Controls:',Array.from(paths).sort().join(', '))
console.log('Excluded:',JSON.stringify(excluded))
