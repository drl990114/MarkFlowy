import { once } from 'node:events'
import { appendFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { json } from 'node:stream/consumers'

export async function startOllama(root) {
  const model = 'e2e-only'
  const requests = join(root, 'chat.jsonl')
  await writeFile(requests, '')
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json')
    if (request.url === '/api/tags') return response.end(JSON.stringify({ models: [{ name: model, model }] }))
    if (request.url === '/api/show') return response.end(JSON.stringify({ capabilities: ['completion'] }))
    if (request.url !== '/api/chat') return response.writeHead(404).end()

    try {
      // Record every send, including unexpected requests, before replying.
      await appendFile(requests, JSON.stringify(await json(request)) + '\n')
      response.setHeader('Content-Type', 'application/x-ndjson')
      for (const content of ['Local QA response', '']) {
        response.write(JSON.stringify({ model, created_at: new Date().toISOString(),
          message: { role: 'assistant', content }, done: !content, done_reason: content ? undefined : 'stop' }) + '\n')
      }
      response.end()
    } catch (error) {
      console.error(error)
      response.writeHead(500).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    await writeFile(join(root, 'config', 'markflowy.conf.json'), JSON.stringify({
      language: 'en', auto_update: false, error_reporting_enabled: false, autosave: false,
      extensions_ollama_apibase: `http://127.0.0.1:${server.address().port}/api`,
      extensions_ollama_models: model,
    }))
    return server
  } catch (error) {
    server.close()
    throw error
  }
}
