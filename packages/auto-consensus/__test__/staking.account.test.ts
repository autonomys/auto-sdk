import {
  address,
  type AnyTuple,
  type Api,
  type Codec,
  type StorageKey,
} from '@autonomys/auto-utils'
import { deposits, withdrawals } from '../src/staking/staking'
import { setup } from './helpers/setup'

// Stand-in until operatorAccountKey from helpers/storageKey.ts (#915) is on main: same signature,
// and it answers both toHuman() and args so it parses before and after #915.
const operatorAccountKey = (method: string, operatorId: number, account: string) =>
  ({
    args: [operatorId, account].map((arg) => ({ toString: () => String(arg) })),
    toHuman: () => [String(operatorId), account],
  }) as unknown as StorageKey<AnyTuple>

const jsonCodec = (json: unknown) => ({ toJSON: () => json }) as unknown as Codec

const apiWithEntries = (storage: string, entries: [StorageKey<AnyTuple>, Codec][]) =>
  ({
    query: { domains: { [storage]: { entries: jest.fn().mockResolvedValue(entries) } } },
  }) as unknown as Api

describe('staking account filter', () => {
  const genericAddress = setup().TEST_ADDRESS
  const chainAddress = address(genericAddress)
  const otherChainAddress = address('5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty')
  const operatorId = 1

  test('the stored account is in the chain format, not the generic one', () => {
    expect(genericAddress.startsWith('5')).toBe(true)
    expect(chainAddress.startsWith('su')).toBe(true)
  })

  describe.each([
    ['generic', genericAddress],
    ['chain', chainAddress],
  ])('account in %s format', (_format, account) => {
    test('deposits', async () => {
      const deposit = { known: { shares: 10, storageFeeDeposit: 2 }, pending: null }
      const api = apiWithEntries('deposits', [
        [operatorAccountKey('Deposits', operatorId, chainAddress), jsonCodec(deposit)],
        [operatorAccountKey('Deposits', operatorId, otherChainAddress), jsonCodec(deposit)],
      ])

      const result = await deposits(api, operatorId, account)

      expect(result).toHaveLength(1)
      expect(result[0].account).toBe(chainAddress)
      expect(result[0].shares).toBe(BigInt(10))
    })

    test('withdrawals', async () => {
      const withdrawal = {
        totalWithdrawalAmount: '7',
        withdrawalInShares: null,
        withdrawals: [
          { unlockAtConfirmedDomainBlockNumber: 100, amountToUnlock: '5', storageFeeRefund: '1' },
        ],
      }
      const api = apiWithEntries('withdrawals', [
        [operatorAccountKey('Withdrawals', operatorId, chainAddress), jsonCodec(withdrawal)],
        [operatorAccountKey('Withdrawals', operatorId, otherChainAddress), jsonCodec(withdrawal)],
      ])

      const result = await withdrawals(api, operatorId, account)

      expect(result).toHaveLength(1)
      expect(result[0].account).toBe(chainAddress)
      expect(result[0].withdrawals).toStrictEqual([
        {
          unlockAtConfirmedDomainBlockNumber: 100,
          amountToUnlock: BigInt(5),
          storageFeeRefund: BigInt(1),
        },
      ])
    })
  })

  test('no account returns every entry', async () => {
    const deposit = { known: { shares: 10, storageFeeDeposit: 2 }, pending: null }
    const api = apiWithEntries('deposits', [
      [operatorAccountKey('Deposits', operatorId, chainAddress), jsonCodec(deposit)],
      [operatorAccountKey('Deposits', operatorId, otherChainAddress), jsonCodec(deposit)],
    ])

    await expect(deposits(api, operatorId)).resolves.toHaveLength(2)
  })

  test.each([
    ['deposits', deposits],
    ['withdrawals', withdrawals],
  ])('%s rejects an empty account', async (storage, query) => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
    const api = apiWithEntries(storage, [])

    await expect(query(api, operatorId, '')).rejects.toThrow(/Invalid empty address/)
    consoleError.mockRestore()
  })
})
