import { ApiPromise, WsProvider } from '@polkadot/api'
import { derive } from '@polkadot/api-derive'
import { activate, createConnection } from '../src/api'
import { NetworkId } from '../src/constants/network'
import { eventSegmentTxDerives } from '../src/eventSegments'
import { getNetworkRpcUrls } from '../src/network'

jest.mock('@polkadot/api', () => ({
  ApiPromise: { create: jest.fn() },
  WsProvider: jest.fn(),
}))

const mockedCreate = ApiPromise.create as jest.Mock
const mockedWsProvider = WsProvider as unknown as jest.Mock

describe('activate', () => {
  const CHRONOS_RPC_URLS = getNetworkRpcUrls({ networkId: NetworkId.CHRONOS })

  beforeEach(() => {
    jest.clearAllMocks()
    mockedCreate.mockResolvedValue({ isReady: Promise.resolve() })
  })

  test('reusing one options object connects to the same network every time', async () => {
    const options = { networkId: NetworkId.CHRONOS }

    await activate(options)
    await activate(options)

    expect(mockedWsProvider).toHaveBeenCalledTimes(2)
    expect(mockedWsProvider).toHaveBeenNthCalledWith(1, CHRONOS_RPC_URLS)
    expect(mockedWsProvider).toHaveBeenNthCalledWith(2, CHRONOS_RPC_URLS)
    expect(options).toEqual({ networkId: NetworkId.CHRONOS })
  })

  test('accepts a frozen options object', async () => {
    const options = Object.freeze({ networkId: NetworkId.CHRONOS })

    await expect(activate(options)).resolves.toBeDefined()
    expect(mockedWsProvider).toHaveBeenCalledWith(CHRONOS_RPC_URLS)
  })

  test('forwards API options to ApiPromise.create without networkId', async () => {
    await activate({ networkId: NetworkId.CHRONOS, noInitWarn: false, types: { Custom: 'u32' } })

    const createOptions = mockedCreate.mock.calls[0][0]
    expect(createOptions).not.toHaveProperty('networkId')
    expect(createOptions.noInitWarn).toBe(false)
    expect(createOptions.types).toEqual(expect.objectContaining({ Custom: 'u32' }))
  })

  test('connects to the default network when called without params', async () => {
    await activate()

    expect(mockedWsProvider).toHaveBeenCalledWith(getNetworkRpcUrls())
    expect(mockedCreate.mock.calls[0][0]).not.toHaveProperty('networkId')
  })
})

describe('createConnection', () => {
  const ENDPOINT = 'ws://127.0.0.1:9944'

  beforeEach(() => {
    jest.clearAllMocks()
    mockedCreate.mockResolvedValue({ isReady: Promise.resolve() })
  })

  test('installs the event segment tx.events derive and keeps the other tx derives', async () => {
    await createConnection(ENDPOINT)

    const { derives } = mockedCreate.mock.calls[0][0]
    expect(derives.tx.events).toBe(eventSegmentTxDerives.events)
    expect(derives.tx.signingInfo).toBe(derive.tx.signingInfo)
  })

  test('keeps derives passed in the options', async () => {
    const customEvents = jest.fn()
    const customSection = { custom: jest.fn() }

    await createConnection(ENDPOINT, {
      derives: { tx: { events: customEvents }, mySection: customSection },
    })

    const { derives } = mockedCreate.mock.calls[0][0]
    expect(derives.tx.events).toBe(customEvents)
    expect(derives.tx.signingInfo).toBe(derive.tx.signingInfo)
    expect(derives.mySection).toBe(customSection)
  })
})
