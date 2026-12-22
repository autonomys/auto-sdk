import { address } from '@autonomys/auto-utils'
import { parseDeposit, parseDomain, parseOperator, parseWithdrawal } from '../src/utils/parse'
import { setup } from './helpers/setup'
import { domainIdKey, jsonCodec, operatorAccountKey, operatorIdKey } from './helpers/storageKey'

describe('parse storage key ids', () => {
  const account = address(setup().TEST_ADDRESS)

  describe.each([999, 1000])('id %i', (id) => {
    test('parseDomain', () => {
      const domain = parseDomain([
        domainIdKey('DomainRegistry', id),
        jsonCodec({ domainConfig: { domainName: 'test' } }),
      ])

      expect(domain.domainId).toBe(String(id))
      expect(domain.domainConfig).toEqual({ domainName: 'test' })
    })

    test('parseOperator', () => {
      const operator = parseOperator([
        operatorIdKey(id),
        jsonCodec({
          signingKey: '0x00',
          currentDomainId: 0,
          nextDomainId: 0,
          minimumNominatorStake: '1',
          nominationTax: 5,
          currentTotalStake: '2',
          currentTotalShares: '3',
          partialStatus: { registered: null },
          depositsInEpoch: '0',
          withdrawalsInEpoch: '0',
          totalStorageFeeDeposit: '4',
        }),
      ])

      expect(operator.operatorId).toBe(BigInt(id))
      expect(operator.operatorDetails.currentTotalStake).toBe(BigInt(2))
    })

    test('parseDeposit', () => {
      const deposit = parseDeposit([
        operatorAccountKey('Deposits', id, account),
        jsonCodec({ known: { shares: 10, storageFeeDeposit: 2 }, pending: null }),
      ])

      expect(deposit.operatorId).toBe(id)
      expect(deposit.account).toBe(account)
      expect(deposit.shares).toBe(BigInt(10))
    })

    test('parseWithdrawal', () => {
      const withdrawal = parseWithdrawal([
        operatorAccountKey('Withdrawals', id, account),
        jsonCodec({ totalWithdrawalAmount: '7', withdrawalInShares: null, withdrawals: [] }),
      ])

      expect(withdrawal.operatorId).toBe(id)
      expect(withdrawal.account).toBe(account)
      expect(withdrawal.totalWithdrawalAmount).toBe(BigInt(7))
    })
  })
})
