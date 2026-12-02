// file: src/eventSegments.ts

import type { ApiOptions } from '@polkadot/api/types'
import { derive } from '@polkadot/api-derive'
import type { DeriveApi } from '@polkadot/api-derive/types'
import type { Option, TypeRegistry, u32, Vec } from '@polkadot/types'
import type { EventRecord, Hash, SignedBlock } from '@polkadot/types/interfaces'
import { combineLatest, map, of, switchMap, type Observable } from 'rxjs'

// `api.consts` holds the constants of the live runtime, which a runtime upgrade can make differ from
// the ones the block ran under, and the derive API has no block-scoped constants. The registry on a
// `queryAt` entry is the one that decodes the block's storage, so the size is read from its metadata.
const blockSegmentSize = (registry: TypeRegistry): number => {
  const constant = registry.metadata.pallets
    .find(({ name }) => name.eq('System'))
    ?.constants.find(({ name }) => name.eq('EventSegmentSize'))

  return constant ? registry.createType('u32', constant.value.toU8a(true)).toNumber() : 0
}

/**
 * Reads the events of a block, including on Autonomys domains.
 *
 * Domain runtimes set frame-system's `EventSegmentSize` above zero, which stores events in
 * `System.EventSegments` and leaves `System.Events` empty, so the stock Polkadot.js derive sees no
 * events for any domain extrinsic. Segments are overwritten but never cleared: only the first
 * `System.EventCount` events belong to the block, and later segments hold stale events that may not
 * decode with the block's metadata, so they are never read.
 */
export const readBlockEvents = (api: DeriveApi, blockHash: Hash): Observable<EventRecord[]> =>
  api.queryAt(blockHash).pipe(
    switchMap((query): Observable<EventRecord[]> => {
      const segmentSize = blockSegmentSize(
        query.system.eventCount.creator.meta.registry as TypeRegistry,
      )
      if (segmentSize === 0 || !query.system.eventSegments)
        return query.system.events<Vec<EventRecord>>()

      return query.system.eventCount<u32>().pipe(
        switchMap((eventCount) => {
          const count = eventCount.toNumber()
          const segmentIds = Array.from({ length: Math.ceil(count / segmentSize) }, (_, i) => i)
          if (segmentIds.length === 0) return of<EventRecord[]>([])

          return query.system.eventSegments
            .multi<Option<Vec<EventRecord>>>(segmentIds)
            .pipe(
              map((segments) =>
                segments.flatMap((segment): EventRecord[] => segment.unwrapOr([])).slice(0, count),
              ),
            )
        }),
      )
    }),
  )

const events =
  (_instanceId: string, api: DeriveApi) =>
  (blockHash: Hash): Observable<{ block: SignedBlock; events: EventRecord[] }> =>
    combineLatest([api.rpc.chain.getBlock(blockHash), readBlockEvents(api, blockHash)]).pipe(
      map(([block, events]) => ({ block, events })),
    )

/**
 * Replaces `api.derive.tx.events`, which `signAndSend` uses to load the events of the block that
 * includes the extrinsic, so that results from domain chains carry their events and dispatch error.
 * Polkadot.js replaces a whole derive section, so the other `tx` derives are kept here.
 */
export const eventSegmentTxDerives = { ...derive.tx, events } as unknown as NonNullable<
  ApiOptions['derives']
>[string]
