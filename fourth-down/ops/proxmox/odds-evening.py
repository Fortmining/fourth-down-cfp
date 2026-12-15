#!/usr/bin/env python3
"""One authenticated evening request; no retries or redirects."""
import datetime as dt
import fcntl
import json
import os
import re
import sys
from pathlib import Path
from urllib import error, request

URL = 'https://fourth-down-cfp.vercel.app/api/private/odds/capture'


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def run(now, state, credential, opener):
    if now.hour != 23 or now.minute >= 15:
        return 'outside-window', 0
    try:
        key = credential.read_text(encoding='ascii').rstrip('\n')
        if not re.fullmatch(r'[!-~]{16,512}', key):
            return 'invalid-credential', 1
        with (state / 'capture.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            marker = state / 'last-attempt'
            day = now.date().isoformat()
            prior = marker.read_text() if marker.exists() else ''
            if prior and (not re.fullmatch(r'\d{4}-\d{2}-\d{2}', prior) or prior >= day):
                return 'already-attempted-or-state-invalid', 0
            pending = state / 'last-attempt.pending'
            with pending.open('w') as output:
                output.write(day)
                output.flush()
                os.fsync(output.fileno())
            pending.replace(marker)
            fd = os.open(state, os.O_DIRECTORY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
            req = request.Request(URL, headers={'Authorization': 'Bearer ' + key, 'Accept': 'application/json'})
            with opener.open(req, timeout=35) as response:
                body = json.loads(response.read(4096))
                code = body.get('code') if isinstance(body, dict) else None
                if code not in {'captured', 'cache-reused', 'no-confirmed-pregame-games', 'empty-priced-response', 'outside-capture-window'}:
                    return 'unexpected-response', 1
                return code, 0
    except BlockingIOError:
        return 'already-running', 0
    except error.HTTPError as exc:
        return f'http-{exc.code}', 1
    except (OSError, ValueError):
        return 'request-or-local-state-failed', 1


if __name__ == '__main__':
    result, exit_code = run(dt.datetime.now(dt.timezone.utc), Path('/var/lib/fourth-down-odds'),
                            Path(os.environ['CREDENTIALS_DIRECTORY']) / 'cron.secret',
                            request.build_opener(request.ProxyHandler({}), NoRedirect()))
    print(f'Fourth Down evening capture: {result}', flush=True)
    sys.exit(exit_code)
