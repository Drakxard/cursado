import { test } from 'node:test'
import assert from 'node:assert/strict'
import Groq from 'groq-sdk'

test('Groq SDK supports model discovery, completions and streaming through native fetch', async () => {
  const requests: { path: string; body: any }[] = []
  const client = new Groq({ apiKey: 'test-only', maxRetries: 0, fetch: async (input, init) => {
    const path = new URL(String(input)).pathname
    const body = init?.body ? JSON.parse(String(init.body)) : null
    requests.push({ path, body })
    if (path.endsWith('/models')) return Response.json({ object: 'list', data: [{ id: 'test-model', object: 'model', owned_by: 'test' }] })
    if (body?.stream) return new Response('data: {"choices":[{"delta":{"content":"Hola"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
    return Response.json({ choices: [{ message: { role: 'assistant', content: 'Traducido' } }] })
  } })
  assert.equal((await client.models.list()).data[0].id, 'test-model')
  const params = { model: 'test-model', messages: [{ role: 'user' as const, content: 'Texto' }] }
  assert.equal((await client.chat.completions.create(params)).choices[0].message.content, 'Traducido')
  let streamed = ''
  for await (const chunk of await client.chat.completions.create({ ...params, stream: true })) streamed += chunk.choices[0]?.delta.content ?? ''
  assert.equal(streamed, 'Hola')
  assert.equal(requests[1].path, '/openai/v1/chat/completions')
  assert.deepEqual(requests[1].body.messages, params.messages)
})
