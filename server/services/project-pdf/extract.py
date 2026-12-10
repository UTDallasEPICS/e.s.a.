"""Read the EPICS project-slide layout locally. No OCR, model calls or database writes."""
import io
import json
import re
import sys

STATUS = re.compile(r"^(?:New|Continuing|Returning)\s*(?:Project)?\s*[-–—]\s*(?:Software|Hardware|Multidisciplinary)\s*$", re.I)
OBJECTIVES = re.compile(r"Project\s+Objectives,?\s*Goals\s*&\s*Deliverables", re.I)
SKILLS = re.compile(r"(?:Requested|Useful)\s+Skills(?:,?\s*Classes,?\s*Qualifications)?", re.I)


def clean(text):
    return "\n".join(line.strip() for line in text.replace("\u00ad", "").splitlines() if line.strip())


def title_from_page(page, text):
    """Use visual order, not PDF object order (some slides serialize the partner first)."""
    fragments = []

    def visit(value, cm, tm, font, size):
        if value.strip():
            fragments.append((tm[4] * cm[0] + tm[5] * cm[2] + cm[4],
                              tm[4] * cm[1] + tm[5] * cm[3] + cm[5], size, value.strip()))

    page.extract_text(visitor_text=visit)
    lines = []
    for x, y, size, value in sorted(fragments, key=lambda f: (-f[1], f[0])):
        row = next((line for line in lines if abs(line['y'] - y) < 3), None)
        if row is None:
            row = {'y': y, 'parts': [], 'size': size}
            lines.append(row)
        row['parts'].append((x, value))
    for line in lines:
        # Spaces around split dash fragments are normalized below without changing the wording.
        line['text'] = ' '.join(value for _, value in sorted(line['parts']))
    status = next((line for line in lines if STATUS.fullmatch(line['text'])), None)
    if not status:
        return None
    title_lines = [line['text'] for line in lines
                   if line['y'] > status['y'] + 5 and line['size'] >= status['size']]
    if not title_lines:
        return None
    name = re.sub(r'\s*-\s*', '-', ' '.join(title_lines)).strip()
    # Organization name is advisory context only; it never controls database matching.
    partner = next((line['text'] for line in lines
                    if line['y'] < status['y'] - 5 and line['size'] >= 30), '')
    return name, partner


def parse_pages(pages):
    records, warnings = [], []
    cover = ' '.join(text for _, text in pages[:1])
    term = re.search(r'(Spring|Summer|Fall)\s+(20\d{2})', cover, re.I)
    day = re.search(r'\b(Wednesday|Thursday)\b', cover, re.I)
    current = None
    for index, (page, text) in enumerate(pages, 1):
        if any(STATUS.fullmatch(line.strip()) for line in text.splitlines()):
            title = title_from_page(page, text)
            if title is None:
                raise ValueError(f'Could not identify the project title on page {index}. Nothing was saved.')
            if current:
                current['pageEnd'] = index - 1
            current = {'name': title[0], 'partner': title[1], 'description': '', 'skills': '',
                       'pageStart': index, 'pageEnd': len(pages), 'warnings': [],
                       'term': term.group(0) if term else '',
                       'day': day.group(0).title() if day else ''}
            records.append(current)
            continue
        if not current:
            continue
        objective_heading, skills_heading = OBJECTIVES.search(text), SKILLS.search(text)
        if objective_heading and skills_heading:
            raise ValueError(f'Page {index} has mixed section headings. Review this PDF manually.')
        if objective_heading:
            value = clean(OBJECTIVES.sub('', text))
            current['description'] = '\n\n'.join(filter(None, [current['description'], value]))
        elif skills_heading:
            value = clean(SKILLS.sub('', text))
            current['skills'] = '\n\n'.join(filter(None, [current['skills'], value]))
        elif 'Organization Overview' not in text and index > 1:
            current['warnings'].append(f'Page {index} has no recognized section heading and was excluded. Review for omitted text.')
    if not records:
        raise ValueError('No EPICS project slides were recognized. Use PDFs with project title, objectives, and requested-skills sections, or use the spreadsheet import.')
    for record in records:
        for field in ['description', 'skills']:
            if not record[field]:
                record['warnings'].append(f'No {field} text was found. Review before saving.')
        if len(record['description']) + len(record['skills']) > 19000:
            record['warnings'].append('Extracted text is too long. Shorten it before saving.')
    return {'projects': records, 'warnings': warnings, 'pages': len(pages)}


def extract(data):
    from pypdf import PdfReader
    if len(data) > 10_000_000 or not data.startswith(b'%PDF-'):
        raise ValueError('Choose a valid PDF smaller than 10 MB.')
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted:
        raise ValueError('Password-protected PDFs are not supported. Upload an unprotected copy.')
    if not 1 <= len(reader.pages) <= 200:
        raise ValueError('Choose a PDF with between 1 and 200 pages.')
    pages = []
    for index, page in enumerate(reader.pages, 1):
        contents = page.get_contents()
        if contents and len(contents.get_data()) > 8_000_000:
            raise ValueError(f'Page {index} is too complex to read. Upload a smaller PDF.')
        text = page.extract_text() or ''
        if not text.strip():
            raise ValueError(f'Page {index} has no readable text. This PDF may be scanned; run OCR first or use the spreadsheet import.')
        if len(text) > 100000:
            raise ValueError(f'Page {index} contains too much text.')
        pages.append((page, text))
    return parse_pages(pages)


if __name__ == '__main__':
    try:
        # Bound extraction work in addition to the parent process timeout (Unix hosts).
        try:
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024, 768 * 1024 * 1024))
            resource.setrlimit(resource.RLIMIT_CPU, (20, 20))
        except (ImportError, ValueError):
            pass
        result = extract(sys.stdin.buffer.read(10_000_001))
        print(json.dumps(result, ensure_ascii=False))
    except ImportError:
        print(json.dumps({'error': 'PDF reading is not installed on the server. Install server/services/project-pdf/requirements.txt using the configured Python interpreter.'}))
        sys.exit(2)
    except Exception as error:
        message = str(error) if isinstance(error, ValueError) else 'This PDF could not be read. Try an unprotected text-based project PDF.'
        print(json.dumps({'error': message}))
        sys.exit(1)
