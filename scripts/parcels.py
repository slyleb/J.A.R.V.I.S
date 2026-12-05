#!/usr/bin/env python3
"""Parcels being tracked in the Parcel app (parcelapp.net), one line each, for JARVIS to report.

  parcels.py          -> active deliveries: name, status, expected date, last event
  parcels.py all      -> recent ones too, delivered included

The key is parcelApiKey in ~/.jarvis/config.json (Parcel web > API). Parcel allows 20 calls an hour.
"""
import json, os, sys, urllib.request

STATUS = {0: 'delivered', 1: 'frozen (no updates)', 2: 'in transit', 3: 'ready for pickup', 4: 'out for delivery',
          5: 'not found by the carrier', 6: 'failed delivery attempt', 7: 'exception (carrier problem)', 8: 'label created, not shipped yet'}


def key():
    try:
        with open(os.path.expanduser('~/.jarvis/config.json')) as f:
            return (json.load(f).get('parcelApiKey') or '').strip()
    except Exception:
        return ''


def line(d):
    out = f"- {d.get('description') or d.get('tracking_number') or 'parcel'} ({d.get('carrier_code', '?')}): {STATUS.get(d.get('status_code'), 'unknown')}"
    when = d.get('date_expected')
    if when and d.get('status_code') != 0:
        end = d.get('date_expected_end')
        out += f", expected {when}" + (f" to {end}" if end and end != when else '')
    ev = (d.get('events') or [{}])[0]
    if ev.get('event'):
        out += f". Last: {ev['event']}" + (f", {ev['location']}" if ev.get('location') else '') + (f" ({ev['date']})" if ev.get('date') else '')
    return out


def main():
    k = key()
    if not k:
        print('No Parcel key: parcelApiKey is missing from ~/.jarvis/config.json.')
        return 1
    mode = 'recent' if sys.argv[1:2] == ['all'] else 'active'
    req = urllib.request.Request(f'https://api.parcel.app/external/deliveries/?filter_mode={mode}', headers={'api-key': k})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            data = json.load(r)
    except Exception as e:
        print(f'Parcel did not answer: {str(e)[:120]}')
        return 1
    if not data.get('success'):
        print(f"Parcel refused: {data.get('error_message', 'unknown error')}")
        return 1
    ds = data.get('deliveries') or []
    print('\n'.join(line(d) for d in ds) if ds else 'No parcels being tracked.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
