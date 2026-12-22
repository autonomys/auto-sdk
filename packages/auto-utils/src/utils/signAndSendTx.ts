// file: src/utils/signAndSendTx.ts

import type { SubmittableResult } from '@polkadot/api'
import { KeyringPair } from '@polkadot/keyring/types'
import type {
  AddressOrPair,
  Events,
  EventsValidated,
  ISubmittableResult,
  SignerOptions,
  SubmittableExtrinsic,
  TransactionSignedAndSend,
} from '../types/index.js'
import { detectTxSuccess } from './detectTxSuccess.js'
import { expectSuccessfulTxEvent } from './events.js'
import { formatDispatchError } from './formatDispatchError.js'
import { validateEvents } from './validateEvents.js'

/**
 * Signs and sends a transaction to the Autonomys Network, with comprehensive error handling and event validation.
 *
 * This function handles the complete transaction lifecycle: signing, sending, monitoring for inclusion,
 * and validating expected events. It provides detailed error handling and supports custom error mapping
 * for domain-specific error handling. The function waits for the transaction to be included in a block
 * and validates that expected events were emitted.
 *
 * @param sender - The account to sign and send the transaction. Can be a KeyringPair, address string, or AddressOrPair.
 * @param tx - The submittable extrinsic to sign and send.
 * @param options - Optional signer options including nonce, tip, and other transaction parameters.
 * @param eventsExpected - Array of expected event names to validate. Defaults to successful transaction events.
 * @param log - Whether to log transaction progress to console. Defaults to false.
 * @param mapErrorCodeToEnum - Optional function to map error codes to custom error enums for better error handling.
 * @returns Promise resolving to transaction results including success status, hashes, events, and receipt.
 * `success` is true only when `system.ExtrinsicSuccess` was emitted for the extrinsic. A result that
 * resolves with `success: false` means the outcome could not be verified because no events were
 * loaded for the extrinsic, for example on a domain chain reached through an `ApiPromise` that was
 * not created with `activate`, `activateDomain` or `createConnection`.
 *
 * @example
 * import { signAndSendTx, activate, setupWallet } from '@autonomys/auto-utils'
 *
 * // Basic transaction signing and sending
 * const api = await activate({ networkId: 'taurus' })
 * const wallet = setupWallet({ uri: '//Alice' })
 *
 * const tx = api.tx.balances.transfer('5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', 1000000000000000000n)
 *
 * const result = await signAndSendTx(wallet.keyringPair, tx)
 * if (result.success) {
 *   console.log('Transaction successful')
 *   console.log('Transaction hash:', result.txHash)
 *   console.log('Block hash:', result.blockHash)
 * }
 *
 * // With custom options and event validation
 * const transferTx = api.tx.balances.transfer(receiverAddress, amount)
 * const transferResult = await signAndSendTx(
 *   senderKeyringPair,
 *   transferTx,
 *   { tip: 1000000000000000n }, // Custom tip
 *   ['balances.Transfer'], // Expected events
 *   true // Enable logging
 * )
 *
 * // With error mapping for custom error handling
 * const stakingTx = api.tx.domains.nominateOperator(operatorId, amount)
 * const stakingResult = await signAndSendTx(
 *   nominatorKeyringPair,
 *   stakingTx,
 *   {},
 *   ['domains.OperatorNominated'],
 *   false,
 *   (errorCode) => {
 *     // Map error codes to custom error types
 *     switch (errorCode) {
 *       case '0': return 'InsufficientBalance'
 *       case '1': return 'OperatorNotFound'
 *       default: return undefined
 *     }
 *   }
 * )
 *
 * // Handle Auto-ID registration with identifier extraction
 * const autoIdTx = api.tx.autoId.registerAutoId(autoIdData)
 * const autoIdResult = await signAndSendTx(sender, autoIdTx)
 * if (autoIdResult.identifier) {
 *   console.log('Auto-ID registered with identifier:', autoIdResult.identifier)
 * }
 *
 * @throws {Error} When the transaction fails, times out, or expected events are not found.
 * @throws {Error} When the transaction is retracted, dropped, usurped, or invalid.
 * @throws {Error} When the events of the block that includes the transaction could not be loaded.
 * @throws {Error} When custom error mapping indicates a specific error condition.
 */
export const signAndSendTx = async <TError>(
  sender: AddressOrPair | KeyringPair,
  tx: SubmittableExtrinsic<'promise', ISubmittableResult>,
  options: Partial<SignerOptions> = {},
  eventsExpected: Events = expectSuccessfulTxEvent,
  log: boolean = false,
  mapErrorCodeToEnum?: (errorCode: string) => TError | undefined,
): Promise<
  TransactionSignedAndSend & { receipt: SubmittableResult; identifier?: string | null }
> => {
  let success = false
  let txHashHex: string | undefined = undefined
  let blockHash: string | undefined = undefined
  let eventsValidated: EventsValidated = { expected: [], found: [] }
  let identifier: string | null = null

  const receipt: SubmittableResult = await new Promise((resolve, reject) => {
    let settled = false
    let unsub: (() => void) | undefined

    const tryUnsub = () => {
      if (unsub) {
        try {
          unsub()
        } catch {
          /* ignore */
        }
        unsub = undefined
      }
    }
    const safeResolve = (v: SubmittableResult) => {
      if (!settled) {
        settled = true
        tryUnsub()
        resolve(v)
      }
    }
    const safeReject = (e: unknown) => {
      if (!settled) {
        settled = true
        tryUnsub()
        reject(e)
      }
    }

    try {
      const outerPromise = tx.signAndSend(sender, options, async (result: SubmittableResult) => {
        const { events = [], status, dispatchError } = result

        if (status.isInBlock || status.isFinalized) {
          try {
            txHashHex = result.txHash.toHex()
            blockHash = status.isInBlock ? status.asInBlock.toHex() : status.asFinalized.toHex()

            if (result.internalError) {
              safeReject(
                new Error(
                  `Could not load events for block #${blockHash} to verify the extrinsic: ${result.internalError.message}`,
                ),
              )
              return
            }

            if (log) console.log('Successful tx', txHashHex, 'in block', blockHash)

            success = detectTxSuccess(events)

            // Extract identifier if autoId registered
            events.forEach(({ event: { section, method, data } }) => {
              if (section === 'autoId' && method === 'NewAutoIdRegistered') {
                identifier = data[0].toString()
              }
            })

            // Check for extrinsic failure
            let hasExtrinsicFailed = false
            events.forEach(({ event: { section, method } }) => {
              if (section === 'system' && method === 'ExtrinsicFailed') {
                hasExtrinsicFailed = true
              }
            })

            if (hasExtrinsicFailed || dispatchError) {
              const { errorEnum, formattedError } = formatDispatchError(
                dispatchError,
                mapErrorCodeToEnum,
              )
              const enumLabel = errorEnum !== undefined ? `: ${String(errorEnum)}` : ''
              safeReject(
                new Error(
                  `Extrinsic failed${enumLabel} in block #${blockHash} with error: ${formattedError}`,
                ),
              )
              return
            }

            if (eventsExpected.length > 0) {
              const _events = validateEvents(events, eventsExpected, txHashHex, blockHash, log)
              eventsValidated = _events
              if (_events.expected.length === 0) safeResolve(result)
              else safeReject(new Error('Events not found'))
            } else {
              safeResolve(result)
            }
          } catch (err: unknown) {
            safeReject(
              new Error(
                `Failed to retrieve block information: ${err instanceof Error ? err.message : String(err)}`,
              ),
            )
          }
        } else if (
          status.isRetracted ||
          status.isFinalityTimeout ||
          status.isDropped ||
          status.isInvalid ||
          status.isUsurped
        ) {
          const reason = status.isUsurped ? 'Transaction usurped' : 'Transaction failed'
          if (log) console.error(reason)
          safeReject(new Error(reason))
        }
      })

      // The outer promise resolves to the unsubscribe fn once signing succeeds,
      // but rejects if the wallet denies the signing request.
      outerPromise.then((fn) => {
        // If the promise already settled (fast callback), unsubscribe immediately.
        // Otherwise store it for safeResolve/safeReject to call later.
        if (settled) {
          try {
            fn()
          } catch {
            /* ignore */
          }
        } else unsub = fn
      }, safeReject)
    } catch (err) {
      // Synchronous throw from signAndSend (some wallet extension implementations)
      safeReject(err)
    }
  })

  return { success, txHash: txHashHex, blockHash, events: eventsValidated, receipt, identifier }
}
