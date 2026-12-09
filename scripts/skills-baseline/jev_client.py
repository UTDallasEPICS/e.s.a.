"""Explicit opt-in OpenRouter scoring. Default mode only prepares a request plan."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
from urllib import request, error

from benchmark import fingerprint, RUBRIC, INSTRUCTION
from tfidf import validate_records, tokenize, skill_text

MODEL = 'typesafe/jev-1.14'
ENDPOINT = 'https://openrouter.ai/api/alpha/decisions'
VERSION = 'skills-jev-v1'


def load_key(path):
    key = os.environ.get('OPENROUTER_API_KEY')
    if not key and path.exists():
        for line in path.read_text().splitlines():
            name, sep, value = line.strip().partition('=')
            if sep and name.strip() == 'OPENROUTER_API_KEY':
                key = value.strip().strip('\"\'')
                break
    if not key or any(c.isspace() for c in key):
        raise ValueError('OPENROUTER_API_KEY is missing or invalid')
    return key


def payload_for(student, project, max_tokens=64):
    digest, state = fingerprint(student, project)
    payload = {'model': MODEL,
               'state': {'student_skills': state['student_skills'],
                         'project_skills': state['project_skills']},
               'questions': {'skill_fit': {'type': 'score',
                   'instructions': INSTRUCTION, 'criteria': RUBRIC}}}
    cache_key = hashlib.sha256(json.dumps({'version': VERSION, 'payload': payload}, sort_keys=True).encode()).hexdigest()
    return digest, cache_key, payload


def parse_response(response):
    answer = response['answers']['skill_fit']
    if answer.get('type') != 'score':
        raise ValueError('Expected typed Score answer')
    score = answer.get('score')
    confidence = answer.get('confidence')
    def finite(value, lower, upper):
        return (not isinstance(value, bool) and isinstance(value, (int, float))
                and math.isfinite(value) and lower <= value <= upper)
    if not finite(score, 0, 3) or not finite(confidence, 0, 1):
        raise ValueError('Invalid score or confidence')
    probabilities = answer.get('probabilities', {})
    if set(probabilities) != {'0', '1', '2', '3'}:
        raise ValueError('Expected probabilities for all four rubric levels')
    if not all(finite(p, 0, 1) for p in probabilities.values()):
        raise ValueError('Invalid probabilities')
    if not math.isclose(sum(probabilities.values()), 1, abs_tol=0.020001):
        raise ValueError('Probabilities must sum to one')
    expected = sum(int(k)*p for k, p in probabilities.items())
    if not math.isclose(score, expected, abs_tol=0.035001):
        raise ValueError('Score does not match probability-weighted rubric')
    return score, response.get('usage', {})


def send(payload, key):
    req = request.Request(ENDPOINT, data=json.dumps(payload).encode(),
                          headers={'Authorization': 'Bearer '+key, 'Content-Type': 'application/json'})
    # No retries: an ambiguous failure could already have incurred a charge.
    try:
        with request.urlopen(req, timeout=60) as response:
            return json.load(response)
    except error.HTTPError as exc:
        raise RuntimeError(f'OpenRouter HTTP {exc.code}; stopped without retry') from None
    except (error.URLError, TimeoutError):
        raise RuntimeError('OpenRouter connection failed; charge status unknown; no retry') from None


def run(data, cache_dir, live=False, key=None, max_requests=5, max_tokens=64, transport=send):
    validate_records(data['students'])
    validate_records(data['projects'])
    if not 1 <= max_requests <= 100 or not 16 <= max_tokens <= 256:
        raise ValueError('max_requests must be 1–100 and max_tokens 16–256')
    plan, records = [], []
    for student in data['students']:
        for project in data['projects']:
            if not tokenize(skill_text(student.get('skills', ''))) or not tokenize(skill_text(project.get('skills', ''))):
                continue
            digest, cache_key, payload = payload_for(student, project, max_tokens)
            # Byte count is a conservative planning proxy, not provider tokenization.
            if len(json.dumps(payload).encode()) > 8000:
                raise ValueError('Request exceeds 8,000-byte input limit')
            plan.append((student, project, digest, cache_key, payload))
    uncached = [p for p in plan if not (cache_dir/(p[3]+'.json')).exists()]
    if len(uncached) > max_requests:
        raise ValueError('Uncached pairs exceed request limit; reduce input or explicitly raise limit')
    if live and not key:
        raise ValueError('Live mode requires an API key')
    if live:
        cache_dir.mkdir(parents=True, exist_ok=True)
        for student, project, digest, cache_key, payload in plan:
            path = cache_dir/(cache_key+'.json')
            if path.exists():
                saved = json.loads(path.read_text())
                if saved['cache_key'] != cache_key:
                    raise ValueError('Cache identity mismatch')
                score, usage = parse_response(saved['response'])
            else:
                response = transport(payload, key)
                # Persist even malformed replies: avoid automatically charging again.
                saved = {'cache_key': cache_key, 'response': response}
                path.write_text(json.dumps(saved, indent=2)+'\n')
                score, usage = parse_response(response)
            records.append({'method': 'jev', 'student_id': student['id'], 'project_id': project['id'],
                            'fingerprint': digest, 'score': score, 'source': 'live',
                            'model': saved['response'].get('model', MODEL), 'usage': usage,
                            'confidence': saved['response']['answers']['skill_fit']['confidence'],
                            'probabilities': saved['response']['answers']['skill_fit']['probabilities']})
    return {'mode': 'live' if live else 'dry-run', 'model': MODEL,
            'pairs': len(plan), 'uncached_requests': len(uncached),
            'typed_questions_per_request': 1, 'records': records}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--cache-dir', type=Path, default=Path('data/skills-baseline/jev-cache'))
    parser.add_argument('--env-file', type=Path, default=Path('.env'))
    parser.add_argument('--live', action='store_true')
    parser.add_argument('--max-requests', type=int, default=5)
    args = parser.parse_args()
    # Dry runs never open the env file or obtain credentials.
    key = load_key(args.env_file) if args.live else None
    result = run(json.loads(args.input.read_text()), args.cache_dir, args.live, key,
                 args.max_requests)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result['records'] if args.live else result, indent=2)+'\n')
    print(json.dumps({k: v for k, v in result.items() if k != 'records'}, indent=2))


if __name__ == '__main__':
    main()
