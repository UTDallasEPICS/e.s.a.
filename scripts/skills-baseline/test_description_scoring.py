import copy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from description_scoring import payload_for, run
from test_jev import RESPONSE

DATA = {'students': [{'id': 's', 'skills': ['Python', 'SQL']}],
        'projects': [{'id': 'p', 'description': 'Build a Python service using SQL.'}]}


class DescriptionScoringTests(unittest.TestCase):
    def test_description_payload_and_cache_invalidation(self):
        digest, payload = payload_for(DATA['students'][0], DATA['projects'][0])
        self.assertEqual(payload['state']['project_description'], DATA['projects'][0]['description'])
        self.assertNotIn('project_skills', payload['state'])
        changed = {**DATA['projects'][0], 'description': 'Build an Arduino device.'}
        self.assertNotEqual(digest, payload_for(DATA['students'][0], changed)[0])

    def test_offline_fallback_and_no_project_skills_required(self):
        transport = Mock(side_effect=AssertionError('Network forbidden'))
        data = copy.deepcopy(DATA)
        data['projects'].append({'id': 'other', 'description': 'Arduino sensors C++'})
        with tempfile.TemporaryDirectory() as directory:
            result = run(data, Path(directory), transport=transport)
        self.assertGreater(result['records'][0]['score'], result['records'][1]['score'])
        self.assertEqual(result['records'][0]['method'], 'tfidf')
        transport.assert_not_called()

    def test_success_normalized_and_cached(self):
        transport = Mock(return_value=RESPONSE)
        with tempfile.TemporaryDirectory() as directory:
            first = run(DATA, Path(directory), True, 'fake', transport=transport)
            second = run(DATA, Path(directory), transport=transport)
        self.assertEqual(first['records'], second['records'])
        self.assertAlmostEqual(first['records'][0]['score'], 2.8 / 3)
        self.assertEqual(first['records'][0]['confidence'], .8)
        transport.assert_called_once()

    def test_failure_cached_without_retry(self):
        transport = Mock(side_effect=RuntimeError('failure'))
        with tempfile.TemporaryDirectory() as directory:
            first = run(DATA, Path(directory), True, 'fake', transport=transport)
            second = run(DATA, Path(directory), True, 'fake', transport=transport)
        self.assertEqual(first['records'], second['records'])
        self.assertEqual(first['records'][0]['fallback_reason'], 'jev_request_failed')
        transport.assert_called_once()

    def test_bad_reply_and_partial_failure_continue(self):
        data = copy.deepcopy(DATA)
        data['projects'].append({'id': 'p2', 'description': 'Build a Python tool.'})
        transport = Mock(side_effect=[{'answers': {}}, RESPONSE])
        with tempfile.TemporaryDirectory() as directory:
            result = run(data, Path(directory), True, 'fake', transport=transport)
        self.assertEqual([r['method'] for r in result['records']], ['tfidf', 'jev'])
        self.assertEqual(result['records'][0]['fallback_reason'], 'invalid_jev_response')

    def test_missing_inputs_are_unscored(self):
        data = copy.deepcopy(DATA)
        data['projects'] = [{'id': 'p', 'skills': 'Python'}]
        transport = Mock()
        with tempfile.TemporaryDirectory() as directory:
            result = run(data, Path(directory), True, 'fake', transport=transport)
        self.assertIsNone(result['records'][0]['score'])
        self.assertEqual(result['records'][0]['method'], 'unscored')
        transport.assert_not_called()

    def test_budget_missing_key_and_oversize_fallback(self):
        with tempfile.TemporaryDirectory() as directory:
            for key, cap, reason in [(None, 5, 'missing_api_key'), ('fake', 0, 'request_limit')]:
                result = run(DATA, Path(directory), True, key, cap)
                self.assertEqual(result['records'][0]['fallback_reason'], reason)
            data = copy.deepcopy(DATA)
            data['projects'][0]['description'] = 'Python ' * 2000
            result = run(data, Path(directory), True, 'fake')
            self.assertEqual(result['records'][0]['fallback_reason'], 'input_limit')

    def test_invalid_description_rejected(self):
        data = copy.deepcopy(DATA)
        data['projects'][0]['description'] = ['Python']
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                run(data, Path(directory))
