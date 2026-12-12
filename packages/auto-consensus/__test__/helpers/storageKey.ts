import {
  DEFAULT_SS58_FORMAT,
  type AnyTuple,
  type Codec,
  type StorageKey,
} from '@autonomys/auto-utils'
import { TypeRegistry } from '@polkadot/types'
import type { ChainProperties, StorageEntryMetadataLatest } from '@polkadot/types/interfaces'
import { u8aConcat, u8aToHex } from '@polkadot/util'
import { xxhashAsU8a } from '@polkadot/util-crypto'

const U32 = 0
const U64 = 1
const U8 = 2
const BYTES_32 = 3
const ACCOUNT_ID = 4
const DOMAIN_ID = 5
const OPERATOR_ACCOUNT = 6

// Mirrors the pallet-domains key types: DomainId(u32), OperatorId = u64, NominatorId = AccountId32,
// so the keys decode their args exactly as they do from chain metadata.
const registry = new TypeRegistry()
registry.setLookup(
  registry.createType(
    'PortableRegistry',
    {
      types: [
        { id: U32, type: { def: { Primitive: 'U32' } } },
        { id: U64, type: { def: { Primitive: 'U64' } } },
        { id: U8, type: { def: { Primitive: 'U8' } } },
        { id: BYTES_32, type: { def: { Array: { len: 32, type: U8 } } } },
        {
          id: ACCOUNT_ID,
          type: {
            path: ['sp_core', 'crypto', 'AccountId32'],
            def: { Composite: { fields: [{ type: BYTES_32, typeName: '[u8; 32]' }] } },
          },
        },
        {
          id: DOMAIN_ID,
          type: {
            path: ['sp_domains', 'DomainId'],
            def: { Composite: { fields: [{ type: U32, typeName: 'u32' }] } },
          },
        },
        { id: OPERATOR_ACCOUNT, type: { def: { Tuple: [U64, ACCOUNT_ID] } } },
      ],
    },
    // isContract: there is no runtime Call or Event type to alias in this minimal lookup
    true,
  ),
)
registry.setChainProperties(
  registry.createType('ChainProperties', { ss58Format: DEFAULT_SS58_FORMAT }) as ChainProperties,
)

const storageKey = (method: string, key: number, keyArgs: Codec[]): StorageKey<AnyTuple> => {
  const meta = registry.createType<StorageEntryMetadataLatest>('StorageEntryMetadataLatest', {
    name: method,
    modifier: 'Optional',
    type: {
      Map: { hashers: keyArgs.map(() => 'Identity'), key, value: U32 },
    },
  })
  const raw = u8aConcat(
    xxhashAsU8a('Domains', 128),
    xxhashAsU8a(method, 128),
    ...keyArgs.map((arg) => arg.toU8a()),
  )
  return registry.createType('StorageKey', u8aToHex(raw)).setMeta(meta, 'domains', method)
}

export const domainIdKey = (method: string, domainId: number) =>
  storageKey(method, DOMAIN_ID, [registry.createType('u32', domainId)])

export const operatorIdKey = (operatorId: number) =>
  storageKey('Operators', U64, [registry.createType('u64', operatorId)])

export const operatorAccountKey = (method: string, operatorId: number, account: string) =>
  storageKey(method, OPERATOR_ACCOUNT, [
    registry.createType('u64', operatorId),
    registry.createType('AccountId32', account),
  ])

export const jsonCodec = (json: unknown) => ({ toJSON: () => json }) as unknown as Codec
