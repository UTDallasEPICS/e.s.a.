import { createDatabase } from './testDatabase'

export default function setup() {
  process.env.DATABASE_URL = createDatabase('unit')
}
