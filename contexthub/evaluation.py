"""Run a pinned, exported prompt against two explicitly chosen local models."""
import http.client
import json
import os
import time


def _generate(port, model, prompt):
    # Never accept a destination from the downloaded file or follow a redirect.
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=180)
    payload = {'model': model, 'messages': [{'role': 'user', 'content': prompt}], 'stream': False}
    start = time.monotonic()
    try:
        conn.request('POST', '/v1/chat/completions', json.dumps(payload, ensure_ascii=False).encode(),
                     {'Content-Type': 'application/json'})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError(f'本机模型服务返回 HTTP {response.status}，请检查模型名称和端口')
        raw = response.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024:
            raise ValueError('模型响应超过 2 MiB')
        answer = json.loads(raw)['choices'][0]['message']['content']
        if not isinstance(answer, str) or not answer.strip() or len(answer.encode('utf-16-le')) > 200000:
            raise ValueError('模型回答为空或超过 100000 字符')
    except (http.client.HTTPException, KeyError, IndexError, TypeError, RecursionError) as exc:
        raise ValueError('模型服务未返回有效的聊天回答') from exc
    finally:
        conn.close()
    return {'model': model, 'answer': answer, 'elapsed_ms': round((time.monotonic() - start) * 1000)}


def evaluate(path, models, port, output):
    if not 1 <= port <= 65535 or len(models) != 2 or models[0].strip() == models[1].strip() or any(
            not name.strip() or len(name) > 128 or not name.isprintable() for name in models):
        raise ValueError('请指定有效端口和两个不同的模型名')
    if output.exists():
        raise ValueError('结果文件已存在，请使用新路径')
    if not path.is_file() or path.stat().st_size > 8 * 1024 * 1024:
        raise ValueError('请选择不超过 8 MiB 的评测用例')
    try:
        data = json.loads(path.read_bytes())
    except RecursionError as exc:
        raise ValueError('评测用例嵌套过深') from exc
    fields = {'format', 'input', 'package_id', 'version_id', 'required', 'excluded', 'json'}
    if (not isinstance(data, dict) or set(data) != fields or data.get('format') != 'contexthub-eval-v1'
            or not all(isinstance(data[k], str) for k in fields - {'json'})
            or not isinstance(data['json'], bool) or not data['input'].strip() or len(data['input']) > 1000000
            or max(len(data[k]) for k in ('required', 'excluded', 'package_id', 'version_id')) > 1000):
        raise ValueError('请使用网页「对比模型」导出的测试用例')
    data['results'] = [_generate(port, name.strip(), data['input']) for name in models]
    raw = json.dumps(data, ensure_ascii=False, indent=2).encode()
    with open(output, 'xb', opener=lambda p, flags: os.open(p, flags, 0o600)) as target:
        target.write(raw)
    return {'output': str(output), 'models': models, 'version_id': data['version_id']}
