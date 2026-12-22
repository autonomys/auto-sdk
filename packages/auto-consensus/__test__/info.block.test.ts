import type { Api } from '@autonomys/auto-utils'
import { block, blockHash, blockNumber } from '../src/info'

const makeApi = () => {
  const getBlock = jest.fn().mockResolvedValue({
    block: { header: { number: { toString: () => '42' } } },
  })
  const getBlockHash = jest.fn().mockResolvedValue({ toString: () => '0xabc' })
  const api = { rpc: { chain: { getBlock, getBlockHash } } } as unknown as Api
  return { api, getBlock, getBlockHash }
}

describe('info block defaults', () => {
  test('block without a hash requests the latest block', async () => {
    const { api, getBlock } = makeApi()
    await block(api)
    expect(getBlock).toHaveBeenCalledTimes(1)
    expect(getBlock.mock.calls[0]).toHaveLength(0)
  })

  test('block with a hash requests that block', async () => {
    const { api, getBlock } = makeApi()
    await block(api, '0x1234')
    expect(getBlock.mock.calls[0]).toEqual(['0x1234'])
  })

  test('blockNumber reads the latest block', async () => {
    const { api, getBlock } = makeApi()
    expect(await blockNumber(api)).toBe(42)
    expect(getBlock.mock.calls[0]).toHaveLength(0)
  })

  test('blockHash without a number requests the latest hash', async () => {
    const { api, getBlockHash } = makeApi()
    expect(await blockHash(api)).toBe('0xabc')
    expect(getBlockHash).toHaveBeenCalledTimes(1)
    expect(getBlockHash.mock.calls[0]).toHaveLength(0)
  })

  test('blockHash with a number requests that block, including 0', async () => {
    const { api, getBlockHash } = makeApi()
    await blockHash(api, 1000)
    await blockHash(api, 0)
    expect(getBlockHash.mock.calls).toEqual([[1000], [0]])
  })
})
