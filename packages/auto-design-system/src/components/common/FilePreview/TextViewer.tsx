import { CodeBracketIcon, DocumentTextIcon } from '@heroicons/react/24/outline'
import React from 'react'
import { cn } from '../../../utils/cn'

// Rendering a whole multi-megabyte file into one text node can hang the tab.
export const MAX_TEXT_PREVIEW_CHARS = 200_000

export interface TextViewerProps {
  content: string
  extension: string
}

export const TextViewer = ({ content, extension }: TextViewerProps) => {
  const isCode = [
    'js',
    'jsx',
    'ts',
    'tsx',
    'html',
    'css',
    'py',
    'java',
    'rb',
    'go',
    'rs',
    'php',
    'json',
  ].includes(extension)
  const isTruncated = content.length > MAX_TEXT_PREVIEW_CHARS
  const shownContent = isTruncated
    ? // Drop a trailing high surrogate, so an emoji on the limit isn't cut in half
      content.slice(0, MAX_TEXT_PREVIEW_CHARS).replace(/[\uD800-\uDBFF]$/, '')
    : content

  if (!content) return <div className='text-center text-gray-500'>File is empty</div>

  return (
    <>
      <div className='relative overflow-hidden rounded-md'>
        <div className='absolute right-2 top-2 z-10'>
          {isCode ? (
            <CodeBracketIcon className='h-5 w-5 text-gray-500 dark:text-gray-400' />
          ) : (
            <DocumentTextIcon className='h-5 w-5 text-gray-500 dark:text-gray-400' />
          )}
        </div>
        <pre
          className={cn(
            'max-h-[50vh] overflow-auto p-4',
            isCode
              ? 'bg-gray-800 text-gray-100 dark:bg-gray-900'
              : 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-100',
          )}
        >
          <code>{shownContent}</code>
        </pre>
      </div>
      {isTruncated && (
        <div className='mt-2 text-sm text-gray-500 dark:text-gray-400'>
          Preview truncated to the first {MAX_TEXT_PREVIEW_CHARS.toLocaleString('en-US')}{' '}
          characters.
        </div>
      )}
    </>
  )
}
