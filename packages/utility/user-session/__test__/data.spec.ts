import type { AutoDriveApi } from '@autonomys/auto-drive'
import { AbstractProvider, Contract, TransactionReceipt } from 'ethers'
import { save } from '../src/utils/data'

jest.mock('@autonomys/auto-dag-data', () => ({
  stringToCid: jest.fn((cid: string) => cid),
  blake3HashFromCid: jest.fn(() => new Uint8Array(32).fill(1)),
}))

const cid = 'bafkr6ie-user-session'
const txHash = `0x${'ab'.repeat(32)}`

const receipt = new TransactionReceipt(
  {
    to: `0x${'11'.repeat(20)}`,
    from: `0x${'22'.repeat(20)}`,
    contractAddress: null,
    hash: txHash,
    index: 0,
    blockHash: `0x${'cd'.repeat(32)}`,
    blockNumber: 1,
    logsBloom: `0x${'00'.repeat(256)}`,
    logs: [],
    gasUsed: BigInt(21000),
    cumulativeGasUsed: BigInt(21000),
    type: 2,
    status: 1,
    root: null,
  },
  new AbstractProvider(),
)

const createDeps = () => {
  const wait = jest.fn(async () => receipt)
  const contract = {
    setUserSession: jest.fn(async () => ({ hash: txHash, wait })),
  } as unknown as Contract
  const autoDriveApi = {
    uploadObjectAsJSON: jest.fn(async () => cid),
  } as unknown as AutoDriveApi
  return { autoDriveApi, contract, wait }
}

describe('save', () => {
  it.each([false, true])(
    'returns the transaction hash when waitReceipt is %s',
    async (waitReceipt) => {
      const { autoDriveApi, contract, wait } = createDeps()

      const result = await save({ autoDriveApi, contract, userId: 'user-1', data: {}, waitReceipt })

      expect(result).toEqual({ cid, txHash })
      expect(wait).toHaveBeenCalledTimes(waitReceipt ? 1 : 0)
    },
  )
})
