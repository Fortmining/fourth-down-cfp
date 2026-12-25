#!/usr/bin/env python3
"""Durable source-specific candidate checkpoint; proposals only, no network or publishing."""
import argparse, json, sqlite3
from pathlib import Path

DDL='''CREATE TABLE IF NOT EXISTS observations (
 source TEXT NOT NULL, player TEXT NOT NULL, url TEXT NOT NULL,
 PRIMARY KEY(source,player,url));'''

def advance(db, source, rows):
    observations=sorted({(str(row['id']),url) for row in rows for url in row['sources']})
    db.execute(DDL)
    with db:
        db.execute('BEGIN IMMEDIATE')
        baseline=db.execute('SELECT 1 FROM sources WHERE name=?',(source,)).fetchone() is None
        new=[]
        for player,url in observations:
            added=db.execute('INSERT OR IGNORE INTO observations VALUES (?,?,?)',(source,player,url)).rowcount
            if added and not baseline:new.append({'playerId':player,'url':url,'state':'candidate'})
        db.execute('INSERT OR IGNORE INTO sources VALUES (?)',(source,))
    return {'baseline':baseline,'new':new}

def main():
    p=argparse.ArgumentParser();p.add_argument('--db',type=Path,required=True);p.add_argument('--source',required=True);p.add_argument('input',type=Path);a=p.parse_args()
    rows=json.loads(a.input.read_text())
    if not isinstance(rows,list):p.error('successful replay array required')
    with sqlite3.connect(a.db) as db:
        db.execute('CREATE TABLE IF NOT EXISTS sources (name TEXT PRIMARY KEY)')
        print(json.dumps(advance(db,a.source,rows)))

if __name__=='__main__': main()
