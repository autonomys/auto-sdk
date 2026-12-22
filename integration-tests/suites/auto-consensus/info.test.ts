import { blockHash, blockNumber, networkTimestamp } from '@autonomys/auto-consensus'
import { cleanupChains, setupConsensusChain } from '../../helpers'

describe('Auto Consensus Chain Info', () => {
  let apis: Awaited<ReturnType<typeof setupConsensusChain>>

  beforeAll(async () => {
    apis = await setupConsensusChain()
  }, 300000)

  afterAll(async () => {
    await cleanupChains(apis)
  })

  describe('networkTimestamp()', () => {
    test('returns the latest block timestamp', async () => {
      const timestamp = BigInt((await networkTimestamp(apis.consensus)).toString())

      expect(timestamp).toBeGreaterThan(0n)
    })
  })

  describe('blockNumber()', () => {
    test('returns the latest block number', async () => {
      expect(await blockNumber(apis.consensus)).toBeGreaterThan(0)
    })
  })

  describe('blockHash()', () => {
    test('returns the latest block hash', async () => {
      const latestHash = await blockHash(apis.consensus)

      expect(latestHash).toMatch(/^0x[0-9a-f]{64}$/)
      expect(latestHash).not.toEqual(apis.consensus.genesisHash.toHex())
    })

    test('returns the genesis hash for block 0', async () => {
      expect(await blockHash(apis.consensus, 0)).toEqual(apis.consensus.genesisHash.toHex())
    })
  })
})
