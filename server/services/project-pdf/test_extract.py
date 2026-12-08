import io
import unittest
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject
from extract import extract


def pdf(pages, password=None):
    writer = PdfWriter()
    for lines in pages:
        page = writer.add_blank_page(width=720, height=540)
        font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): writer._add_object(font)})})
        commands = []
        for text, y, size in lines:
            value = text.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
            commands.append(f'BT /F1 {size} Tf 1 0 0 1 40 {y} Tm ({value}) Tj ET')
        stream = DecodedStreamObject(); stream.set_data('\n'.join(commands).encode())
        page[NameObject('/Contents')] = writer._add_object(stream)
    if password: writer.encrypt(password)
    out = io.BytesIO(); writer.write(out); return out.getvalue()


TITLE = [('Portal', 460, 32), ('New Project - Software', 420, 28), ('Partner', 340, 32)]


class ExtractionTests(unittest.TestCase):
    def test_labeled_sections_even_when_heading_is_last_in_content_order(self):
        data = pdf([[('EPICS Fall 2026 Wednesday', 400, 32)], TITLE,
                    [('Organization Overview', 450, 32), ('Ignore background', 300, 24)],
                    [('Build with Python.', 300, 24), ('Project Objectives, Goals & Deliverables', 450, 32)],
                    [('Python and SQL', 300, 24), ('Requested Skills, Classes, Qualifications', 450, 32)]])
        record = extract(data)['projects'][0]
        self.assertEqual(record['name'], 'Portal')
        self.assertEqual(record['skills'], 'Python and SQL')
        self.assertEqual(record['description'], 'Build with Python.')
        self.assertNotIn('Ignore', record['description'])
        self.assertEqual((record['pageStart'], record['pageEnd']), (2, 5))
        self.assertEqual(record['warnings'], [])

    def test_title_uses_visual_order_not_partner_first_serialization(self):
        title = [('Partner name', 240, 32), ('Wrapped project', 460, 32), ('title', 422, 32), ('Continuing Project - Hardware', 380, 28)]
        self.assertEqual(extract(pdf([title]))['projects'][0]['name'], 'Wrapped project title')

    def test_missing_or_unrecognized_sections_are_flagged_not_invented(self):
        result = extract(pdf([TITLE, [('Unlabeled content', 300, 24)]]))
        self.assertEqual(len(result['projects'][0]['warnings']), 3)
        self.assertEqual(result['projects'][0]['description'], '')

    def test_invalid_encrypted_scanned_and_unrelated_documents(self):
        for data in [b'not a pdf', pdf([TITLE], 'secret'), pdf([[]]), pdf([[('Unrelated text', 400, 32)]])]:
            with self.assertRaises(ValueError): extract(data)

    def test_heading_cannot_assign_skills_to_a_second_project(self):
        result = extract(pdf([TITLE, [('Requested Skills', 450, 32), ('Python', 300, 24)],
                              [('Other', 460, 32), ('New Project - Hardware', 420, 28)]]))
        self.assertEqual(len(result['projects']), 2)
        self.assertEqual(result['projects'][1]['skills'], '')
        self.assertEqual(result['projects'][0]['pageEnd'], 2)


if __name__ == '__main__': unittest.main()
