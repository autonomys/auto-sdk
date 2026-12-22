// Type-checked by types.spec.ts, never run. Every definition must compile, and the calls
// marked as expected errors fail the check if the inferred types are lost (e.g. any).
import { z } from 'zod'
import { z as zod4 } from 'zod/v4'
import { createApiDefinition, defineUnvalidatedType, StandardSchemaV1 } from '../../../src'

type Name = { name: string }

const customNameSchema: {
  '~standard': {
    version: 1
    vendor: string
    validate: (value: unknown) => { value: Name } | { issues: Array<{ message: string }> }
    types?: { input: Name; output: Name }
  }
} = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) => ({ value: value as Name }),
  },
}

// Hand-written schemas can be typed with the exported Standard Schema types
export const typedNameSchema: StandardSchemaV1<Name> = customNameSchema

// zod < 3.24 has no '~standard', so its schemas can't be validated and must not compile
const zodName = z.object({ name: z.string() })
const oldZodName = zodName as Omit<typeof zodName, '~standard'>

const definition = createApiDefinition({
  methods: {
    zod3: {
      params: z.object({ name: z.string() }),
      returns: z.object({ name: z.string() }),
    },
    zod4: {
      params: zod4.object({ name: zod4.string() }),
      returns: zod4.object({ name: zod4.string() }),
    },
    custom: {
      params: customNameSchema,
      returns: customNameSchema,
    },
    unvalidated: {
      params: defineUnvalidatedType<Name>(),
      returns: defineUnvalidatedType<Name>(),
    },
  },
  notifications: {},
})

createApiDefinition({
  methods: {
    oldZod: {
      // @ts-expect-error - zod < 3.24 schemas are not Standard Schemas
      params: oldZodName,
      returns: defineUnvalidatedType<Name>(),
    },
  },
  notifications: {},
})

export const createTypedServer = () =>
  definition.createServer({
    zod3: (params) => ({ name: params.name.toUpperCase() }),
    zod4: (params) => ({ name: params.name.toUpperCase() }),
    custom: (params) => ({ name: params.name.toUpperCase() }),
    unvalidated: (params) => ({ name: params.name.toUpperCase() }),
  })

export const callTypedClient = async () => {
  const client = definition.createHttpClient('http://localhost')

  const results: Name[] = [
    await client.zod3({ name: 'test' }),
    await client.zod4({ name: 'test' }),
    await client.custom({ name: 'test' }),
    await client.unvalidated({ name: 'test' }),
  ]

  // @ts-expect-error - name must be a string
  await client.zod4({ name: 1 })
  // @ts-expect-error - name must be a string
  await client.custom({ name: 1 })

  return results
}
