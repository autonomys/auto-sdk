import path from 'path'
import ts from 'typescript'

// ts-jest doesn't type-check this package (isolatedModules), so the types are checked
// with the TypeScript compiler against the package tsconfig. Only the errors in the checked
// file are returned, as a consumer would see them (src is type-checked by the build).
const typeCheck = (file: string, extraOptions: ts.CompilerOptions = {}) => {
  const configPath = path.join(__dirname, '../../tsconfig.json')
  const { config } = ts.readConfigFile(configPath, ts.sys.readFile)
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, path.dirname(configPath))
  const program = ts.createProgram([file], {
    ...options,
    noEmit: true,
    incremental: false,
    rootDir: undefined,
    ...extraOptions,
  })

  return ts
    .getPreEmitDiagnostics(program, program.getSourceFile(file))
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
}

describe('rpc/definition types', () => {
  it('should type-check definitions built with zod 3, zod 4 and custom schemas', () => {
    expect(typeCheck(path.join(__dirname, 'fixtures/standardSchemaTypes.ts'))).toEqual([])
  }, 60000)

  it('should type-check the same definitions for consumers with exactOptionalPropertyTypes', () => {
    expect(
      typeCheck(path.join(__dirname, 'fixtures/standardSchemaTypes.ts'), {
        exactOptionalPropertyTypes: true,
      }),
    ).toEqual([])
  }, 60000)

  it('should type client params with the schema input and handler params with the output', () => {
    const file = path.join(__dirname, 'fixtures/inputTypes.ts')
    expect(typeCheck(file)).toEqual([])
    expect(typeCheck(file, { exactOptionalPropertyTypes: true })).toEqual([])
  }, 60000)
})
