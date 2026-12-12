const majorAliases: Record<string, string> = {
  CS: 'Computer Science', CE: 'Computer Engineering', SE: 'Software Engineering',
  EE: 'Electrical Engineering', ME: 'Mechanical Engineering', MECH: 'Mechanical Engineering',
  DS: 'Data Science', BME: 'Biomedical Engineering', BMEN: 'Biomedical Engineering',
  'ME/CS': 'Mechanical Engineering / Computer Science',
  'CS/MATHEMATICS': 'Computer Science / Mathematics',
  'CS/DATA SCIENCE CERTIFICATE': 'Computer Science / Data Science Certificate',
  ITS: 'Information Technology and Systems',
  'INFORMATION TECHNOLOGY SYSTEMS': 'Information Technology and Systems',
  'CS/DATA SCIENCE CERT': 'Computer Science / Data Science Certificate',
}

export function normalizeMajorLabel(value?: string | null): string {
  const recorded = value?.trim() || 'Unknown'
  return Object.hasOwn(majorAliases, recorded.toUpperCase()) ? majorAliases[recorded.toUpperCase()]! : recorded
}
