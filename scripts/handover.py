#!/usr/bin/env python3
"""Hand the conversation over to another of the user's assistants.

  handover.py <name> "<note>"

The switch happens as soon as your current answer has been spoken. The next assistant gets the
whole conversation plus your note, then speaks first and carries on. Write the note for her:
what the user wants, what you already found or did, and what is left to do.
"""
import json
import os
import socket
import sys

STATE = os.environ.get('JARVIS_STATE_DIR') or os.path.expanduser('~/.jarvis')


def main():
    if len(sys.argv) < 2 or sys.argv[1] in ('-h', '--help'):
        print(__doc__.strip())
        return 2
    name, note = sys.argv[1], ' '.join(sys.argv[2:]).strip()
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(30)
    try:
        s.connect(os.path.join(STATE, 'jarvis.sock'))
    except OSError:
        print('JARVIS is not running.')
        return 1
    s.sendall((json.dumps({'op': 'agent', 'name': name, 'note': note, 'after': True}) + '\n').encode())
    buf = b''
    while b'\n' not in buf:
        d = s.recv(65536)
        if not d:
            break
        buf += d
    try:
        out = json.loads(buf.decode().split('\n')[0])
    except ValueError:
        print('No answer from JARVIS.')
        return 1
    print(out.get('text', ''))
    return 0 if out.get('ok') else 1


if __name__ == '__main__':
    sys.exit(main())
