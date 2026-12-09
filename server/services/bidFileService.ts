import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ProjectMeetingDay } from '@@/prisma/generated/client'
import { prisma } from '#server/utils/prisma'
import { parseCsv } from '@@/app/utils/bidCsv'

// The bid file last uploaded for a semester and meeting day, as it came in.
export interface BidFileRead {
  fileName: string
  uploadedAt: Date
  /** Every column in the file, in the order it first appears. */
  columns: string[]
  rows: Record<string, string>[]
}

// Uploads go under UPLOAD_STORAGE_PATH like every other upload (docs/file_upload_and_serve.md).
// Bid files hold student data, so the fallback is a private folder, never public/.
function storageRoot() {
  return path.resolve(process.env.UPLOAD_STORAGE_PATH || 'uploads')
}

const getBidFile = async (
  semesterId: string,
  meetingDay: ProjectMeetingDay
): Promise<BidFileRead | null> => {
  const file = await prisma.bidFile.findUnique({
    where: { semesterId_meetingDay: { semesterId, meetingDay } },
  })
  if (!file) return null
  let rows: Record<string, string>[]
  if (file.storagePath) {
    const text = await readFile(path.join(storageRoot(), file.storagePath), 'utf8').catch(() => null)
    if (text === null) return null
    rows = parseCsv(text)
  } else if (file.rows) {
    rows = JSON.parse(file.rows)
  } else {
    return null
  }
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  return { fileName: file.fileName, uploadedAt: file.updatedAt, columns, rows }
}

// Writes the uploaded CSV to bids/<semester>/<random id>.csv under the storage folder and
// points the day's record at it, replacing (and deleting) the day's previous file.
const saveBidFile = async (
  semesterId: string,
  meetingDay: ProjectMeetingDay,
  fileName: string,
  csvText: string
): Promise<void> => {
  // semesterId becomes a folder name, so it must be a plain id, never a path.
  if (!/^[A-Za-z0-9_-]+$/.test(semesterId)) throw new Error(`Bad semester id: ${semesterId}`)
  const storagePath = path.join('bids', semesterId, `${crypto.randomUUID()}.csv`)
  const fullPath = path.join(storageRoot(), storagePath)
  await mkdir(path.dirname(fullPath), { recursive: true })
  await writeFile(fullPath, csvText, 'utf8')

  const previous = await prisma.bidFile.findUnique({
    where: { semesterId_meetingDay: { semesterId, meetingDay } },
    select: { storagePath: true },
  })
  const data = { fileName, storagePath, rows: null }
  await prisma.bidFile.upsert({
    where: { semesterId_meetingDay: { semesterId, meetingDay } },
    create: { semesterId, meetingDay, ...data },
    update: data,
  })
  if (previous?.storagePath) await rm(path.join(storageRoot(), previous.storagePath), { force: true })
}

export default { getBidFile, saveBidFile }
