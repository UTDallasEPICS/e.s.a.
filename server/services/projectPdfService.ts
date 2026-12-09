import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export type ExtractedProjectBrief = {
  name: string
  partner: string
  description: string
  skills: string
  pageStart: number
  pageEnd: number
  term: string
  day: string
  warnings: string[]
}
export type ProjectPdfResult = {
  projects: ExtractedProjectBrief[]
  warnings: string[]
  pages: number
}

/** Pipe bytes to a bounded local reader. No network, persistence, shell, or model calls. */
export function runProjectPdfReader(data: Buffer, script: string, python: string) {
  return new Promise<ProjectPdfResult>((resolveResult, reject) => {
    const child = spawn(python, ['-c', script], { stdio: ['pipe', 'pipe', 'pipe'] })
    let output = '',
      bytes = 0
    child.stdout.setEncoding('utf8')
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('PDF reading timed out. Try a smaller file.'))
    }, 25000)
    child.stdout.on('data', (chunk: string) => {
      bytes += Buffer.byteLength(chunk)
      if (bytes > 2_000_000) {
        child.kill('SIGKILL')
        reject(new Error('The PDF produced too much text. Split it into smaller files.'))
      } else output += chunk
    })
    child.stderr.resume()
    child.stdin.on('error', () => {}) // An early validation exit can close stdin.
    child.on('error', () => {
      clearTimeout(timer)
      reject(new Error('PDF reading needs Python on the server. Configure PROJECT_PDF_PYTHON.'))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      try {
        const result = JSON.parse(output)
        if (code !== 0 || result.error)
          throw new Error(result.error || 'The PDF could not be read.')
        if (!Array.isArray(result.projects) || !result.projects.length)
          throw new Error('No project descriptions were found.')
        resolveResult(result)
      } catch (error) {
        reject(
          error instanceof SyntaxError
            ? new Error('The PDF reader did not return a result. Try a smaller file.')
            : error
        )
      }
    })
    child.stdin.end(data)
  })
}

export async function extractProjectPdf(data: Buffer) {
  const asset = await useStorage('assets:project-pdf').getItemRaw('extract.py')
  if (!asset) throw new Error('The project PDF reader is missing from this server build.')
  const localPython = resolve(
    '.venv-project-pdf',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'
  )
  const python =
    process.env.PROJECT_PDF_PYTHON || (existsSync(localPython) ? localPython : 'python3')
  return runProjectPdfReader(data, Buffer.from(asset).toString('utf8'), python)
}
