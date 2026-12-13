import { account, balance, events, totalIssuance, transfer } from '@autonomys/auto-consensus'
import { address, generateWallet, getNetworkRpcUrls, signAndSendTx } from '@autonomys/auto-utils'
import {
  TEST_CONFIG,
  cleanupChains,
  setupConsensusChain,
  setupWallets,
  waitForBlocks,
} from '../../helpers'

const TRANSFER_AMOUNT = 1_000_000_000_000_000_000n

// totalIssuance() opens its own connection from the network id, so it can only reach the
// localhost network's RPC URL and would hang when CONSENSUS_RPC_URL points anywhere else
const testOnLocalhostRpc = getNetworkRpcUrls(TEST_CONFIG.network).includes(
  TEST_CONFIG.endpoints.consensus,
)
  ? test
  : test.skip

describe('Auto Consensus Balances & Transfers', () => {
  let apis: Awaited<ReturnType<typeof setupConsensusChain>>
  let wallets: Awaited<ReturnType<typeof setupWallets>>

  beforeAll(async () => {
    apis = await setupConsensusChain()
    wallets = await setupWallets(apis.consensus)
  }, 300000)

  afterAll(async () => {
    await cleanupChains(apis)
  })

  describe('balance()', () => {
    test('returns balances for seeded accounts', async () => {
      const aliceAccount = wallets[0].accounts[0]
      const aliceAddress = address(aliceAccount.address)

      const aliceBalance = await balance(apis.consensus, aliceAddress)

      expect(aliceBalance.free).toBeGreaterThan(0n)
      expect(aliceBalance.reserved).toBeGreaterThanOrEqual(0n)
    })
  })

  describe('totalIssuance()', () => {
    testOnLocalhostRpc('returns the consensus total issuance', async () => {
      const issuance = await totalIssuance(TEST_CONFIG.network.networkId)

      expect(BigInt(issuance.toString())).toBeGreaterThan(0n)
    })
  })

  describe('account()', () => {
    test('returns zero balance for an unfunded account', async () => {
      const unfundedAddress = address(generateWallet().address)

      const unfundedAccount = await account(apis.consensus, unfundedAddress)

      expect(unfundedAccount.data.free).toBe(0n)
      expect(unfundedAccount.data.reserved).toBe(0n)
    })
  })

  describe('transfer()', () => {
    test('moves funds between seeded accounts', async () => {
      const aliceAccount = wallets[0].accounts[0]
      const bobAccount = wallets[1].accounts[0]

      const aliceAddress = address(aliceAccount.address)
      const bobAddress = address(bobAccount.address)

      const aliceAccountBefore = await account(apis.consensus, aliceAddress)
      const bobBalanceBefore = await balance(apis.consensus, bobAddress)

      await signAndSendTx(
        aliceAccount,
        await transfer(apis.consensus, bobAccount.address, TRANSFER_AMOUNT),
        {},
        events.transfer,
      )

      await waitForBlocks(apis.consensus, 1)

      const aliceAccountAfter = await account(apis.consensus, aliceAddress)
      const bobBalanceAfter = await balance(apis.consensus, bobAddress)

      expect(aliceAccountAfter.nonce).toBe(aliceAccountBefore.nonce + 1n)
      expect(aliceAccountAfter.data.free).toBeLessThan(aliceAccountBefore.data.free)
      expect(aliceAccountAfter.data.free).toBeLessThanOrEqual(
        aliceAccountBefore.data.free - TRANSFER_AMOUNT,
      )
      expect(bobBalanceAfter.free).toBeGreaterThanOrEqual(bobBalanceBefore.free + TRANSFER_AMOUNT)
    }, 180000)
  })
})
