"""Copy validated exports across the worker/publisher permission boundary."""
import argparse
import fcntl
import os
from pathlib import Path
import tempfile

from team_views_http import read_history, read_view, registry, publication_seal


def stage(args):
    teams = registry(args.registry)
    if not teams:
        raise ValueError('Empty team registry')
    source = os.open(args.source, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        views = {team: read_view(source, team) for team in sorted(teams)}
        # History is optional: a team or an older collector may have none.
        histories = {}
        for team in sorted(teams):
            try:
                histories['history-' + team] = read_history(source, team)
            except FileNotFoundError:
                pass
    finally:
        os.close(source)
    # The collector uses the same lock for its complete export, preventing a
    # staging invocation from reading a mix of two successful export runs.
    for team in teams:
        if 'history-' + team not in histories:
            (args.destination / ('history-' + team + '.json')).unlink(missing_ok=True)
    # Publish the digest last. Partially staged histories cannot seed alerts.
    files = {name + '.json': body for name, body in {**views, **histories}.items()}
    files['portal.seal'] = publication_seal(histories)
    for filename, body in files.items():
        fd, path = tempfile.mkstemp(dir=args.destination, suffix='.pending')
        pending = Path(path)
        try:
            with os.fdopen(fd, 'wb') as stream:
                stream.write(body)
                os.fchmod(stream.fileno(), 0o644)
                stream.flush()
                os.fsync(stream.fileno())
            pending.replace(args.destination / filename)
        finally:
            pending.unlink(missing_ok=True)
    directory = os.open(args.destination, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)
    print(f'Staged {len(views)} validated team views')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('registry', type=Path)
    parser.add_argument('--worker-lock', type=Path, required=True)
    args = parser.parse_args()
    with args.worker_lock.open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        stage(args)


if __name__ == '__main__':
    main()
