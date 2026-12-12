import type { AnyTuple, Api, Codec, StorageKey } from '@autonomys/auto-utils'
import { domainStakingSummary, latestConfirmedDomainBlock } from '../src/domain'
import { domainIdKey, jsonCodec } from './helpers/storageKey'

const apiWithEntries = (storage: string, entries: [StorageKey<AnyTuple>, Codec][]) =>
  ({
    query: { domains: { [storage]: { entries: jest.fn().mockResolvedValue(entries) } } },
  }) as unknown as Api

describe.each([999, 1000])('domain storage key ids: id %i', (id) => {
  test('domainStakingSummary', async () => {
    const api = apiWithEntries('domainStakingSummary', [
      [domainIdKey('DomainStakingSummary', id), jsonCodec({ currentEpochIndex: 5 })],
    ])

    await expect(domainStakingSummary(api)).resolves.toEqual([
      { domainId: String(id), currentEpochIndex: 5 },
    ])
  })

  test('latestConfirmedDomainBlock', async () => {
    const api = apiWithEntries('latestConfirmedDomainBlock', [
      [domainIdKey('LatestConfirmedDomainBlock', id), jsonCodec({ blockNumber: 42 })],
    ])

    await expect(latestConfirmedDomainBlock(api)).resolves.toEqual([{ id, blockNumber: 42 }])
  })
})
