import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock
from openrouter_client import run, parse_response, payload_for, load_key

DATA = {'students': [{'id': 's', 'skills': ['SQL']}],
        'projects': [{'id': 'p', 'skills': ['SQL']}]}
RESPONSE = {'model': 'anthropic/claude-haiku-5.5', 'choices': [
    {'finish_reason': 'stop', 'message': {'content': '{"score":3}'}}],
    'usage': {'prompt_tokens': 200, 'completion_tokens': 5, 'cost': .0000225}}


class OpenRouterTests(unittest.TestCase):
    def test_dry_run_never_calls_transport(self):
        transport = Mock(side_effect=AssertionError('Network forbidden'))
        with tempfile.TemporaryDirectory() as d:
            result = run(DATA, Path(d), transport=transport)
        self.assertEqual(result['mode'], 'dry-run')
        transport.assert_not_called()

    def test_cache_prevents_second_charge_and_replay_works(self):
        from benchmark import evaluate
        transport = Mock(return_value=RESPONSE)
        with tempfile.TemporaryDirectory() as d:
            first = run(DATA, Path(d), True, 'fake-test-key', transport=transport)
            second = run(DATA, Path(d), True, 'fake-test-key', transport=transport)
            self.assertEqual(first['records'], second['records'])
            self.assertNotIn('fake-test-key', ''.join(p.read_text() for p in Path(d).iterdir()))
        self.assertEqual(transport.call_count, 1)

    def test_limits_fail_before_transport(self):
        transport = Mock()
        data = {**DATA, 'projects': [{'id': str(i), 'skills': 'SQL'} for i in range(6)]}
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                run(data, Path(d), True, 'fake', transport=transport)
        transport.assert_not_called()

    def test_payload_omits_identity_and_disables_reasoning(self):
        _, _, payload = payload_for({**DATA['students'][0], 'name': 'PRIVATE'}, DATA['projects'][0])
        self.assertNotIn('PRIVATE', json.dumps(payload))
        self.assertEqual(payload['reasoning']['effort'], 'none')
        self.assertEqual(payload['max_tokens'], 64)

    def test_invalid_scores_and_truncation_rejected(self):
        for value in [True, -1, 4, float('nan')]:
            response = {'choices': [{'finish_reason': 'stop', 'message': {
                'content': json.dumps({'score': value})}}]}
            with self.assertRaises(ValueError):
                parse_response(response)
        with self.assertRaises(ValueError):
            parse_response({'choices': [{'finish_reason': 'length'}]})

    def test_failed_transport_not_retried(self):
        transport = Mock(side_effect=RuntimeError('simulated failure'))
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(RuntimeError):
                run(DATA, Path(d), True, 'fake', transport=transport)
        self.assertEqual(transport.call_count, 1)

    def test_gemini_payload_cache_and_replay_identity(self):
        _, haiku_key, _ = payload_for(DATA['students'][0], DATA['projects'][0])
        _, gemini_key, payload = payload_for(DATA['students'][0], DATA['projects'][0], method='gemini')
        self.assertNotEqual(haiku_key, gemini_key)
        self.assertEqual(payload['model'], 'google/gemini-2.5-flash-lite')
        self.assertEqual(payload['reasoning'], {'enabled': False})
        response = {**RESPONSE, 'model': 'google/gemini-2.5-flash-lite'}
        transport = Mock(return_value=response)
        with tempfile.TemporaryDirectory() as directory:
            result = run(DATA, Path(directory), True, 'fake-key', transport=transport, method='gemini')
            again = run(DATA, Path(directory), True, 'fake-key', transport=transport, method='gemini')
        self.assertEqual(result['records'][0]['method'], 'gemini')
        self.assertEqual(result['records'], again['records'])
        self.assertEqual(transport.call_count, 1)
