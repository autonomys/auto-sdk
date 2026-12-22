import { createRpcClient } from '../../src'
import { installStubWebSocket, StubSocket } from '../utils'

describe('createRpcClient disconnect and close handling', () => {
  const unhandledRejections: unknown[] = []
  const onUnhandledRejection = (reason: unknown) => {
    unhandledRejections.push(reason)
  }

  beforeEach(() => {
    unhandledRejections.length = 0
    process.on('unhandledRejection', onUnhandledRejection)
  })

  afterEach(() => {
    process.off('unhandledRejection', onUnhandledRejection)
    expect(unhandledRejections).toEqual([])
  })

  describe('with stubbed socket and fake timers', () => {
    let sockets: StubSocket[]

    beforeEach(() => {
      jest.useFakeTimers()
      sockets = installStubWebSocket().sockets
    })

    afterEach(() => {
      jest.useRealTimers()
      jest.restoreAllMocks()
    })

    it('queues RPC send during reconnect backoff and resolves after reconnection', async () => {
      const reconnectInterval = 10_000
      const rpcClient = createRpcClient({
        endpoint: 'ws://localhost:9999',
        callbacks: {},
        reconnectInterval,
      })

      sockets[0].open()
      sockets[0].closeFromServer()

      const responsePromise = rpcClient.send({
        jsonrpc: '2.0',
        method: 'ping',
        id: 7,
        params: {},
      })

      await Promise.resolve()
      expect(sockets[0].send).not.toHaveBeenCalled()

      jest.advanceTimersByTime(reconnectInterval)
      expect(sockets).toHaveLength(2)

      sockets[1].open()
      await Promise.resolve()
      expect(sockets[1].send).toHaveBeenCalledTimes(1)

      sockets[1].receive(JSON.stringify({ jsonrpc: '2.0', id: 7, result: 'pong' }))
      await expect(responsePromise).resolves.toEqual({ jsonrpc: '2.0', id: 7, result: 'pong' })

      rpcClient.close()
    })

    it('rejects RPC promise and leaves no response listener when params cannot be serialized', async () => {
      const rpcClient = createRpcClient({ endpoint: 'ws://localhost:9999', callbacks: {} })
      sockets[0].open()

      await expect(
        rpcClient.send({ jsonrpc: '2.0', method: 'ping', id: 12, params: { value: BigInt(1) } }),
      ).rejects.toThrow('BigInt')

      const readId = jest.fn(() => 12)
      jest
        .spyOn(JSON, 'parse')
        .mockReturnValueOnce(Object.defineProperty({}, 'id', { get: readId }))
      sockets[0].receive('{}')

      expect(readId).not.toHaveBeenCalled()
      rpcClient.close()
    })

    it('ignores a null message while waiting for the response', async () => {
      const rpcClient = createRpcClient({ endpoint: 'ws://localhost:9999', callbacks: {} })
      sockets[0].open()

      const responsePromise = rpcClient.send({ jsonrpc: '2.0', method: 'ping', id: 13, params: {} })
      sockets[0].receive('null')
      sockets[0].receive(JSON.stringify({ jsonrpc: '2.0', id: 13, result: 'pong' }))

      await expect(responsePromise).resolves.toEqual({ jsonrpc: '2.0', id: 13, result: 'pong' })
      rpcClient.close()
    })

    it('rejects RPC promise and cleans up its response listener when ws.send fails', async () => {
      const rpcClient = createRpcClient({
        endpoint: 'ws://localhost:9999',
        callbacks: {},
        reconnectInterval: 10_000,
      })

      sockets[0].open()
      sockets[0].send.mockImplementationOnce(() => {
        throw new Error('send failed')
      })

      await expect(
        rpcClient.send({
          jsonrpc: '2.0',
          method: 'ping',
          id: 11,
          params: {},
        }),
      ).rejects.toThrow('send failed')

      let idReads = 0
      const spyPayload = {
        get id() {
          idReads += 1
          return 11
        },
      }
      jest.spyOn(JSON, 'parse').mockReturnValueOnce(spyPayload)
      sockets[0].receive(JSON.stringify({ jsonrpc: '2.0', id: 11, result: 'late' }))

      expect(idReads).toBe(0)
      rpcClient.close()
    })
  })
})

describe('createRpcClient request ids', () => {
  let socket: StubSocket
  let rpcClient: ReturnType<typeof createRpcClient>

  const flush = () => new Promise((resolve) => setImmediate(resolve))

  const call = (method: string, params: unknown = {}) =>
    rpcClient.send({ jsonrpc: '2.0', method, params })

  const sentMessages = (): { id: number; method: string }[] =>
    socket.send.mock.calls.map(([message]) => JSON.parse(message as string))

  const replyWithMethodName = ({ id, method }: { id: number; method: string }) =>
    socket.receive(JSON.stringify({ jsonrpc: '2.0', id, result: method }))

  beforeEach(() => {
    const { sockets } = installStubWebSocket()
    rpcClient = createRpcClient({ endpoint: 'ws://localhost:9999', callbacks: {} })
    socket = sockets[0]
    socket.open()
    jest.spyOn(Math, 'random').mockReturnValue(0.5)
  })

  afterEach(() => {
    rpcClient.close()
    jest.restoreAllMocks()
  })

  it('gives each pending call its own reply when replies arrive in reverse order', async () => {
    const alpha = call('alpha')
    const beta = call('beta')
    await flush()

    sentMessages().reverse().forEach(replyWithMethodName)

    await expect(alpha).resolves.toMatchObject({ result: 'alpha' })
    await expect(beta).resolves.toMatchObject({ result: 'beta' })
  })

  it('gives a call made while serializing another call its own reply', async () => {
    let inner: ReturnType<typeof call> | undefined
    const outer = call('outer', {
      toJSON: () => {
        inner = call('inner')
        return {}
      },
    })
    await flush()

    sentMessages().forEach(replyWithMethodName)

    await expect(outer).resolves.toMatchObject({ result: 'outer' })
    await expect(inner).resolves.toMatchObject({ result: 'inner' })
  })
})
