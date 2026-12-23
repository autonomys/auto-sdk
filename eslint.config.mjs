import { FlatCompat } from '@eslint/eslintrc'
import js from '@eslint/js'
import typescriptEslint from '@typescript-eslint/eslint-plugin'
import tsParser from '@typescript-eslint/parser'
import { defineConfig, globalIgnores } from 'eslint/config'
import importX, { createNodeResolver } from 'eslint-plugin-import-x'
import globals from 'globals'
import { existsSync } from 'node:fs'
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

// The import rule skips anything it cannot resolve. CI lints before building, so workspace packages
// have no dist to resolve to. Falling back to the installed package.json keeps them checked.
const installedPackageResolver = {
  interfaceVersion: 3,
  name: 'installed-package',
  resolve: (specifier) => {
    const packageName = specifier.match(/^(?:@[^/]+\/)?[^/.][^/]*/)?.[0]
    const manifest =
      packageName && path.join(__dirname, 'node_modules', packageName, 'package.json')
    return manifest && existsSync(manifest) ? { found: true, path: manifest } : { found: false }
  },
}

const noUndeclaredImports = ({ devDependencies }) => [
  'error',
  { devDependencies, includeTypes: true },
]

export default defineConfig([
  globalIgnores([
    '.claude',
    '.yarn',
    'scripts',
    '**/node_modules',
    '**/dist',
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
      'import-x': importX,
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
      'import-x/resolver-next': [createNodeResolver(), installedPackageResolver],
    },

    rules: {
      camelcase: 'warn',
      'spaced-comment': 'error',
      quotes: ['error', 'single', { avoidEscape: true }],
      'no-duplicate-imports': 'error',
      'import-x/no-extraneous-dependencies': noUndeclaredImports({
        devDependencies: [
          '**/__test__/**',
          '**/__tests__/**',
          '**/*.config.*',
          'packages/utility/design-tokens/*.js',
        ],
      }),
    },
  },
  {
    files: ['**/*.{js,cjs}'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    // Modal is the only astral component the published entry point reaches.
    files: ['packages/auto-design-system/src/components/astral/**'],
    ignores: ['packages/auto-design-system/src/components/astral/Modal/**'],
    rules: {
      'import-x/no-extraneous-dependencies': noUndeclaredImports({ devDependencies: true }),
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
