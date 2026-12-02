import { derive } from '@polkadot/api-derive'
import type { DeriveApi } from '@polkadot/api-derive/types'
import { TypeRegistry } from '@polkadot/types'
import type { Hash } from '@polkadot/types/interfaces'
import { firstValueFrom, of } from 'rxjs'
import { eventSegmentTxDerives, readBlockEvents } from '../src/eventSegments'

const BLOCK_HASH = '0xblock' as unknown as Hash

const codec = (value: number) => ({ toNumber: () => value })
const option = (value?: string[]) => ({
  unwrapOr: (fallback: string[]) => value ?? fallback,
})

const registry = new TypeRegistry()

const blockRegistry = (segmentSize?: number) => ({
  createType: registry.createType.bind(registry),
  metadata: {
    pallets: [
      {
        name: registry.createType('Text', 'System'),
        constants:
          segmentSize === undefined
            ? []
            : [
                {
                  name: registry.createType('Text', 'EventSegmentSize'),
                  value: registry.createType(
                    'Bytes',
                    registry.createType('u32', segmentSize).toHex(true),
                  ),
                },
              ],
      },
    ],
  },
})

const mockApi = ({
  segmentSize,
  liveSegmentSize = segmentSize,
  eventCount = 0,
  segments = {},
  events = [],
}: {
  segmentSize?: number
  liveSegmentSize?: number
  eventCount?: number
  segments?: Record<number, string[]>
  events?: string[]
}) => {
  const multi = jest.fn((ids: number[]) => of(ids.map((id) => option(segments[id]))))
  const query = {
    system: {
      events: jest.fn(() => of(events)),
      eventCount: Object.assign(
        jest.fn(() => of(codec(eventCount))),
        { creator: { meta: { registry: blockRegistry(segmentSize) } } },
      ),
      eventSegments: Object.assign(jest.fn(), { multi }),
    },
  }
  const api = {
    consts: {
      system: liveSegmentSize === undefined ? {} : { eventSegmentSize: codec(liveSegmentSize) },
    },
    queryAt: jest.fn(() => of(query)),
    rpc: { chain: { getBlock: jest.fn(() => of('signedBlock')) } },
  }
  return { api: api as unknown as DeriveApi, query, multi }
}

describe('readBlockEvents', () => {
  test('reads only the segments that hold the block events', async () => {
    const { api, multi } = mockApi({
      segmentSize: 2,
      eventCount: 3,
      segments: { 0: ['e0', 'e1'], 1: ['e2'], 2: ['stale from an earlier block'] },
    })

    await expect(firstValueFrom(readBlockEvents(api, BLOCK_HASH))).resolves.toEqual([
      'e0',
      'e1',
      'e2',
    ])
    expect(api.queryAt).toHaveBeenCalledWith(BLOCK_HASH)
    expect(multi).toHaveBeenCalledWith([0, 1])
  })

  test.each([
    ['larger', 4],
    ['smaller', 1],
  ])('uses the segment size the block ran under when the live one is %s', async (_, live) => {
    const { api, multi } = mockApi({
      segmentSize: 2,
      liveSegmentSize: live,
      eventCount: 3,
      segments: { 0: ['e0', 'e1'], 1: ['e2'], 2: ['stale from an earlier block'] },
    })

    await expect(firstValueFrom(readBlockEvents(api, BLOCK_HASH))).resolves.toEqual([
      'e0',
      'e1',
      'e2',
    ])
    expect(multi).toHaveBeenCalledWith([0, 1])
  })

  test('returns no events without reading segments when the block has none', async () => {
    const { api, multi } = mockApi({ segmentSize: 2, eventCount: 0 })

    await expect(firstValueFrom(readBlockEvents(api, BLOCK_HASH))).resolves.toEqual([])
    expect(multi).not.toHaveBeenCalled()
  })

  test.each([
    ['has no EventSegmentSize constant', undefined],
    ['has an EventSegmentSize of zero', 0],
  ])('reads System.Events when the chain %s', async (_, segmentSize) => {
    const { api, query } = mockApi({ segmentSize, events: ['consensus event'] })

    await expect(firstValueFrom(readBlockEvents(api, BLOCK_HASH))).resolves.toEqual([
      'consensus event',
    ])
    expect(query.system.eventCount).not.toHaveBeenCalled()
  })

  test('reads System.Events for a block from before segments were switched on', async () => {
    const { api, multi } = mockApi({
      segmentSize: 0,
      liveSegmentSize: 2,
      eventCount: 1,
      events: ['event from before the upgrade'],
    })

    await expect(firstValueFrom(readBlockEvents(api, BLOCK_HASH))).resolves.toEqual([
      'event from before the upgrade',
    ])
    expect(multi).not.toHaveBeenCalled()
  })
})

describe('eventSegmentTxDerives', () => {
  test('events returns the block with its events', async () => {
    const { api } = mockApi({ segmentSize: 100, eventCount: 1, segments: { 0: ['e0'] } })

    await expect(
      firstValueFrom(eventSegmentTxDerives.events('instance', api)(BLOCK_HASH)),
    ).resolves.toEqual({ block: 'signedBlock', events: ['e0'] })
  })

  test('keeps the default derives of the tx section', () => {
    expect(eventSegmentTxDerives.signingInfo).toBe(derive.tx.signingInfo)
    expect(eventSegmentTxDerives.events).not.toBe(derive.tx.events)
  })
})
