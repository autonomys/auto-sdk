import { FlatCompat } from '@eslint/eslintrc'
import js from '@eslint/js'
import typescriptEslint from '@typescript-eslint/eslint-plugin'
import tsParser from '@typescript-eslint/parser'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
})

const RPC_ZOD_MESSAGE =
  '@autonomys/rpc ships without zod. Accept schemas through the Standard Schema types instead.'

export default defineConfig([
  globalIgnores([
    '**/node_modules',
    '**/dist',
    '**/scripts',
    '**/jest.config.js',
    '**/jest.config.ts',
    '**/examples',
    '**/.next/',
    '**/out/',
    '**/dist/',
  ]),
  {
    extends: compat.extends(
      'eslint:recommended',
      'plugin:@typescript-eslint/recommended',
      'prettier',
    ),

    plugins: {
      '@typescript-eslint': typescriptEslint,
    },

    languageOptions: {
      parser: tsParser,
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },

    settings: {
      'import/resolver': {
        typescript: {},
      },
    },

    rules: {
      camelcase: 'warn',
      'spaced-comment': 'error',
      quotes: ['error', 'single', { avoidEscape: true }],
      'no-duplicate-imports': 'error',
    },
  },
  {
    files: ['packages/utility/rpc/src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'zod', message: RPC_ZOD_MESSAGE }],
          patterns: [{ group: ['zod/*'], message: RPC_ZOD_MESSAGE }],
        },
      ],
    },
  },
])
