/* eslint-disable @typescript-eslint/no-explicit-any */
import type { AnyTuple, BN, Codec, SignedBlock, StorageKey } from '@autonomys/auto-utils'
import type { BalanceData, RawBalanceData } from '../types/balance'
import { DomainRegistry } from '../types/domain'
import type { Extrinsic } from '../types/extrinsic'
import {
  Deposit,
  Operator,
  OperatorDetails,
  OperatorPartialStatus,
  RawDeposit,
  RawOperatorDetails,
  RawWithdrawal,
  StringNumberOrBigInt,
  Withdrawal,
  WithdrawalInShares,
} from '../types/staking'

export const parseBN = (value: BN): bigint => BigInt(value.toString())

export const parseBalance = (data: RawBalanceData): BalanceData => {
  try {
    return {
      free: parseBN(data.free),
      reserved: parseBN(data.reserved),
      frozen: parseBN(data.frozen),
      flags: parseBN(data.flags),
    }
  } catch (error) {
    console.error('Error parsing balance:', error)
    throw new Error('Failed to parse balance', { cause: error })
  }
}

export const parseExtrinsic = (extrinsic: Codec): Extrinsic => {
  const hash = extrinsic.hash.toHex()
  const {
    isSigned,
    method: { section, method },
  } = extrinsic.toHuman() as any
  const {
    signature: {
      signer: { id: signer },
      signature,
    },
    method: { callIndex, args },
  } = extrinsic.toPrimitive() as any
  return {
    hash,
    isSigned,
    section,
    method,
    signer,
    signature,
    callIndex,
    args,
  }
}

export const parseBlockExtrinsics = (block: SignedBlock): Extrinsic[] => {
  if (!block.block.extrinsics || block.block.extrinsics.length === 0) return []
  return block.block.extrinsics.map(parseExtrinsic)
}

export const parseBlockTransfers = (block: SignedBlock): Extrinsic[] => {
  const transferTypes = [
    { section: 'balances', methods: ['transferKeepAlive', 'transferAllowDeath', 'transferAll'] },
    { section: 'transporter', methods: ['transfer'] },
  ]

  return parseBlockExtrinsics(block).filter((extrinsic) =>
    transferTypes.some(
      (type) => type.section === extrinsic.section && type.methods.includes(extrinsic.method),
    ),
  )
}

export const parseDomain = (domain: [StorageKey<AnyTuple>, Codec]): DomainRegistry => {
  return {
    domainId: domain[0].args[0].toString(),
    ...(domain[1].toJSON() as Omit<DomainRegistry, 'domainId'>),
  } as DomainRegistry
}

export const parseOperatorDetails = (operatorDetails: Codec): OperatorDetails => {
  const rawOD = operatorDetails.toJSON() as RawOperatorDetails
  return {
    signingKey: rawOD.signingKey,
    currentDomainId: BigInt(rawOD.currentDomainId),
    nextDomainId: BigInt(rawOD.nextDomainId),
    minimumNominatorStake: BigInt(rawOD.minimumNominatorStake),
    nominationTax: rawOD.nominationTax,
    currentTotalStake: BigInt(rawOD.currentTotalStake),
    currentTotalShares: BigInt(rawOD.currentTotalShares),
    partialStatus: rawOD.partialStatus as OperatorPartialStatus,
    depositsInEpoch: BigInt(rawOD.depositsInEpoch),
    withdrawalsInEpoch: BigInt(rawOD.withdrawalsInEpoch),
    totalStorageFeeDeposit: BigInt(rawOD.totalStorageFeeDeposit),
  }
}

export const parseOperator = (operator: [StorageKey<AnyTuple>, Codec]): Operator => {
  return {
    operatorId: BigInt(operator[0].args[0].toString()),
    operatorDetails: parseOperatorDetails(operator[1]),
  }
}

export const parseDeposit = (deposit: [StorageKey<AnyTuple>, Codec]): Deposit => {
  const [operatorId, account] = deposit[0].args
  const parsedDeposit = deposit[1].toJSON() as RawDeposit
  const pending =
    parsedDeposit.pending !== null
      ? {
          effectiveDomainId: parsedDeposit.pending.effectiveDomainEpoch[0],
          effectiveDomainEpoch: parsedDeposit.pending.effectiveDomainEpoch[1],
          amount: BigInt(parsedDeposit.pending.amount),
          storageFeeDeposit: BigInt(parsedDeposit.pending.storageFeeDeposit),
        }
      : null
  return {
    operatorId: parseInt(operatorId.toString()),
    account: account.toString(),
    shares: BigInt(parsedDeposit.known.shares.toString()),
    storageFeeDeposit: BigInt(parsedDeposit.known.storageFeeDeposit.toString()),
    known: {
      shares: BigInt(parsedDeposit.known.shares.toString()),
      storageFeeDeposit: BigInt(parsedDeposit.known.storageFeeDeposit.toString()),
    },
    pending,
  } as Deposit
}

export const parseWithdrawalInShares = (
  withdrawalInShares: NonNullable<RawWithdrawal['withdrawalInShares']>,
): WithdrawalInShares => ({
  domainEpoch: withdrawalInShares.domainEpoch,
  unlockAtConfirmedDomainBlockNumber: withdrawalInShares.unlockAtConfirmedDomainBlockNumber,
  shares: BigInt(withdrawalInShares.shares),
  storageFeeRefund: BigInt(withdrawalInShares.storageFeeRefund),
})

export const parseWithdrawal = (withdrawal: [StorageKey<AnyTuple>, Codec]): Withdrawal => {
  const [operatorId, account] = withdrawal[0].args
  const parsedWithdrawal = withdrawal[1].toJSON() as RawWithdrawal
  return {
    operatorId: parseInt(operatorId.toString()),
    account: account.toString(),
    totalWithdrawalAmount: BigInt(parsedWithdrawal.totalWithdrawalAmount),
    withdrawalInShares:
      parsedWithdrawal.withdrawalInShares !== null
        ? parseWithdrawalInShares(parsedWithdrawal.withdrawalInShares)
        : null,
    withdrawals:
      parsedWithdrawal.withdrawals &&
      Array.isArray(parsedWithdrawal.withdrawals) &&
      parsedWithdrawal.withdrawals.length > 0
        ? parsedWithdrawal.withdrawals.map((w) => ({
            unlockAtConfirmedDomainBlockNumber: w.unlockAtConfirmedDomainBlockNumber,
            amountToUnlock: BigInt(w.amountToUnlock),
            storageFeeRefund: BigInt(w.storageFeeRefund),
          }))
        : [],
  } as Withdrawal
}

export const parseString = (operatorId: StringNumberOrBigInt): string =>
  typeof operatorId === 'string' ? operatorId : operatorId.toString()
