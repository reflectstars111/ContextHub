import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import tempfile
import threading
import unittest

from contexthub.evaluation import evaluate


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.source = Path(tmp.name) / 'case.json'
        self.target = Path(tmp.name) / 'result.json'
        self.case = {'format': 'contexthub-eval-v1', 'input': '固定的输入', 'package_id': 'p',
                     'version_id': 'v1', 'required': 'hello', 'excluded': '', 'json': False}
        self.source.write_text(json.dumps(self.case), encoding='utf8')

    def test_identical_inputs_and_pinned_output(self):
        requests = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                req = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                requests.append((self.path, req))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({'choices': [{'message': {'content': req['model'] + '回答'}}]}).encode())

        server = HTTPServer(('127.0.0.1', 0), Handler)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.shutdown)
        evaluate(self.source, ['A', 'B'], server.server_port, self.target)
        result = json.loads(self.target.read_bytes())
        self.assertEqual(result['version_id'], 'v1')
        self.assertEqual([r['answer'] for r in result['results']], ['A回答', 'B回答'])
        self.assertEqual(len(requests), 2)
        for path, req in requests:
            self.assertEqual(path, '/v1/chat/completions')
            self.assertEqual(req['messages'], [{'role': 'user', 'content': self.case['input']}])
        with self.assertRaises(ValueError):
            evaluate(self.source, ['A', 'B'], server.server_port, self.target)

    def test_invalid_case_and_identical_models_rejected_before_network(self):
        with self.assertRaises(ValueError):
            evaluate(self.source, ['A', 'A'], 1, self.target)
        self.source.write_text(json.dumps({**self.case, 'host': 'example.invalid'}), encoding='utf8')
        with self.assertRaises(ValueError):
            evaluate(self.source, ['A', 'B'], 1, self.target)
        self.assertFalse(self.target.exists())
