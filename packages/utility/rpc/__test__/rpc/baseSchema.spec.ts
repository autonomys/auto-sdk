import { AddressInfo } from 'net'
import { createRpcServer } from '../../src'

describe('RPC server base message check', () => {
  const handler = jest.fn((params: unknown, { messageId }: { messageId?: number }) => ({
    jsonrpc: '2.0',
    id: messageId ?? 0,
    result: { params, messageId },
  }))

  let server: ReturnType<typeof createRpcServer>
  let port: number

  beforeAll(async () => {
    server = createRpcServer({ initialHandlers: [{ method: 'echo', handler }] })
    await new Promise<void>((resolve) => server.listen(0, () => resolve()))
    port = (server.httpServer.address() as AddressInfo).port
  })

  afterAll(() => {
    server.close()
  })

  beforeEach(() => {
    handler.mockClear()
  })

  const post = async (body: unknown) => {
    const res = await fetch(`http://127.0.0.1:${port}/ws`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return res.json()
  }

  const valid = { jsonrpc: '2.0', method: 'echo', params: { name: 'test' }, id: 1 }

  it.each([
    ['jsonrpc is missing', { method: 'echo', params: {}, id: 1 }],
    ['jsonrpc is not a string', { ...valid, jsonrpc: 2 }],
    ['method is missing', { jsonrpc: '2.0', params: {}, id: 1 }],
    ['method is not a string', { ...valid, method: ['echo'] }],
    ['id is null', { ...valid, id: null }],
    ['id is a string', { ...valid, id: '1' }],
    ['the body is an array', [valid]],
    ['the body is a string', 'echo'],
    ['the body is a number', 1],
    ['the body is true', true],
  ])('should reject the message when %s', async (_, body) => {
    expect(await post(body)).toEqual({ error: 'JSON message does not match RPC base schema' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('should accept a message without an id', async () => {
    expect(await post({ jsonrpc: '2.0', method: 'echo', params: { name: 'test' } })).toEqual({
      jsonrpc: '2.0',
      result: { params: { name: 'test' } },
    })
  })

  it('should accept a message without params', async () => {
    expect(await post({ jsonrpc: '2.0', method: 'echo', id: 1 })).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { messageId: 1 },
    })
    expect(handler).toHaveBeenCalledWith(undefined, expect.objectContaining({ messageId: 1 }))
  })

  it.each([null, 'test', 1, [1, 2]])('should pass params %p through unchanged', async (params) => {
    expect(await post({ ...valid, params })).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { params, messageId: 1 },
    })
  })

  it('should ignore extra keys in the message', async () => {
    const response = await post({ ...valid, extra: 'ignored', result: 'ignored', error: 'ignored' })

    expect(response).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { params: { name: 'test' }, messageId: 1 },
    })
    expect(handler).toHaveBeenCalledWith({ name: 'test' }, expect.anything())
  })
})
