import copy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock
from jev_client import parse_response, payload_for, run
from test_openrouter import DATA

RESPONSE = {'model': 'typesafe/jev-1.14', 'answers': {'skill_fit': {
    'type': 'score', 'score': 2.8, 'confidence': .8,
    'probabilities': {'0': 0, '1': 0, '2': .2, '3': .8}}},
    'usage': {'cost': .00001}}


class JevTests(unittest.TestCase):
    def test_dry_run_no_network(self):
        transport = Mock(side_effect=AssertionError('Network forbidden'))
        with tempfile.TemporaryDirectory() as directory:
            result = run(DATA, Path(directory), transport=transport)
        self.assertEqual(result['mode'], 'dry-run')
        transport.assert_not_called()

    def test_typed_request(self):
        _, _, payload = payload_for(DATA['students'][0], DATA['projects'][0])
        self.assertEqual(payload['model'], 'typesafe/jev-1.14')
        self.assertEqual(payload['questions']['skill_fit']['type'], 'score')
        self.assertNotIn('messages', payload)
        self.assertNotIn('id', payload['state'])

    def test_cache_and_confidence_preserved(self):
        transport = Mock(return_value=RESPONSE)
        with tempfile.TemporaryDirectory() as directory:
            first = run(DATA, Path(directory), True, 'fake', transport=transport)
            second = run(DATA, Path(directory), True, 'fake', transport=transport)
        self.assertEqual(transport.call_count, 1)
        self.assertEqual(first['records'], second['records'])
        self.assertEqual(first['records'][0]['confidence'], .8)
        self.assertEqual(first['records'][0]['method'], 'jev')

    def test_invalid_distributions(self):
        for field, value in [('score', True), ('confidence', float('nan')),
                             ('probabilities', {'0': .8, '1': .8, '2': 0, '3': 0}),
                             ('score', 1)]:
            response = copy.deepcopy(RESPONSE)
            response['answers']['skill_fit'][field] = value
            with self.assertRaises(ValueError):
                parse_response(response)

    def test_limit_and_no_retries(self):
        transport = Mock(side_effect=RuntimeError('failure'))
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ValueError):
                run(DATA, Path(directory), True, 'fake', max_requests=0, transport=transport)
            transport.assert_not_called()
            with self.assertRaises(RuntimeError):
                run(DATA, Path(directory), True, 'fake', transport=transport)
        self.assertEqual(transport.call_count, 1)
