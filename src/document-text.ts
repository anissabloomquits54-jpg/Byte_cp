import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { basename, extname } from 'node:path'
import { pathToFileURL } from 'node:url'

export type DocumentAttachmentKind = 'text' | 'document' | 'image' | 'binary'

export interface ExtractedReadableFileText {
  content: string
  lineCount: number
  source: 'plain-text' | 'officeparser'
  fileType?: string
}

const IMAGE_FILE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg',
])

const TEXT_FILE_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonl', '.yaml', '.yml', '.toml', '.xml', '.html', '.css',
  '.js', '.jsx', '.ts', '.tsx', '.py', '.rs', '.go', '.java', '.c', '.cpp', '.h', '.hpp', '.cs',
  '.rb', '.php', '.sh', '.ps1', '.bat', '.sql', '.csv', '.log',
])

const TEXT_FILE_NAMES = new Set([
  '.env',
  '.gitignore',
  '.dockerfile',
  'dockerfile',
])

const DOCUMENT_FILE_EXTENSIONS = new Set([
  '.pdf', '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp', '.rtf',
])

const MIME_BY_EXTENSION: Record<string, string> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.jsonl': 'application/jsonl',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.toml': 'application/toml',
  '.xml': 'application/xml',
  '.html': 'text/html',
  '.css': 'text/css',
  '.csv': 'text/csv',
  '.js': 'text/javascript',
  '.jsx': 'text/javascript',
  '.ts': 'text/typescript',
  '.tsx': 'text/typescript',
  '.py': 'text/x-python',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.rtf': 'application/rtf',
}

let officeParserModulePromise: ReturnType<typeof importOfficeParser> | null = null
let pdfWorkerSrc: string | null | undefined

const require = createRequire(import.meta.url)

function getLowerCaseFileName(pathValue: string): string {
  return basename(pathValue).toLowerCase()
}

function getLowerCaseExtension(pathValue: string): string {
  return extname(pathValue).toLowerCase()
}

function normalizeExtractedText(content: string): string {
  return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function countTextLines(content: string): number {
  return content.length === 0 ? 0 : content.split('\n').length
}

async function loadOfficeParser(): Promise<OfficeParserModule> {
  if (!officeParserModulePromise) {
    officeParserModulePromise = importOfficeParser()
  }
  return await officeParserModulePromise
}

function importOfficeParser() {
  return import('officeparser')
}

type OfficeParserModule = Awaited<ReturnType<typeof importOfficeParser>>

function resolvePdfWorkerSrc(): string | undefined {
  if (pdfWorkerSrc !== undefined) return pdfWorkerSrc ?? undefined
  try {
    pdfWorkerSrc = pathToFileURL(require.resolve('pdfjs-dist/build/pdf.worker.min.mjs')).href
  } catch {
    pdfWorkerSrc = null
  }
  return pdfWorkerSrc ?? undefined
}

export function inferDocumentAttachmentKind(pathValue: string): DocumentAttachmentKind {
  const fileName = getLowerCaseFileName(pathValue)
  const ext = getLowerCaseExtension(pathValue)
  if (IMAGE_FILE_EXTENSIONS.has(ext)) return 'image'
  if (TEXT_FILE_EXTENSIONS.has(ext) || TEXT_FILE_NAMES.has(fileName)) return 'text'
  if (DOCUMENT_FILE_EXTENSIONS.has(ext)) return 'document'
  return 'binary'
}

export function inferDocumentMime(pathValue: string): string {
  const fileName = getLowerCaseFileName(pathValue)
  const ext = getLowerCaseExtension(pathValue)
  if (TEXT_FILE_NAMES.has(fileName)) return 'text/plain'
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream'
}

export function isTextLikeDocumentPath(pathValue: string): boolean {
  const kind = inferDocumentAttachmentKind(pathValue)
  return kind === 'text' || kind === 'document'
}

export async function extractReadableFileText(filePath: string): Promise<ExtractedReadableFileText> {
  const kind = inferDocumentAttachmentKind(filePath)

  if (kind === 'text') {
    const content = normalizeExtractedText(await readFile(filePath, 'utf-8'))
    return {
      content,
      lineCount: countTextLines(content),
      source: 'plain-text',
    }
  }

  if (kind === 'document') {
    const { OfficeParser } = await loadOfficeParser()
    const parseConfig: {
      outputErrorToConsole: boolean
      newlineDelimiter: string
      extractAttachments: boolean
      includeRawContent: boolean
      ocr: boolean
      pdfWorkerSrc?: string
    } = {
      outputErrorToConsole: false,
      newlineDelimiter: '\n',
      extractAttachments: false,
      includeRawContent: false,
      ocr: false,
    }
    if (getLowerCaseExtension(filePath) === '.pdf') {
      const workerSrc = resolvePdfWorkerSrc()
      if (workerSrc) parseConfig.pdfWorkerSrc = workerSrc
    }
    const ast = await OfficeParser.parseOffice(filePath, parseConfig)
    const content = normalizeExtractedText(ast.toText())
    return {
      content,
      lineCount: countTextLines(content),
      source: 'officeparser',
      fileType: ast.type,
    }
  }

  const displayType = getLowerCaseExtension(filePath) || getLowerCaseFileName(filePath)
  throw new Error(`不支持提取文本的文件类型: ${displayType || filePath}`)
}