#!/usr/bin/env python3
"""Offline roster-linked RSS description replay. Outputs candidates, not published events."""
import argparse,json,re,xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

class Text(HTMLParser):
    def __init__(self): super().__init__(convert_charrefs=True); self.parts=[]
    def handle_data(self,data): self.parts.append(data)

def plain(s):
    p=Text();p.feed(s);return ' '.join(' '.join(p.parts).split())

CLAIM=r'(?:will (?:be )?enter(?:ing)?|(?:plans?|intends?) to enter|is (?:planning on |reportedly )?entering|has announced that he will be entering)\s+(?:the\s+)?(?:NCAA\s+)?transfer portal'
REJECT=re.compile(r'\b(?:not|never|denies|fake account|withdraws?|withdrew|retract\w*|rumou?r)\b',re.I)

def replay(feeds,players,host):
    names={}; found={}
    for p in players:
        if p.get('name') and p.get('espnId'):names.setdefault(p['name'].casefold(),set()).add(str(p['espnId']))
    for raw in feeds:
        if len(raw)>1500000 or re.search(rb'<!\s*(?:DOCTYPE|ENTITY)',raw,re.I):raise ValueError('unsafe feed')
        for item in ET.fromstring(raw).findall('./channel/item'):
            title=item.findtext('title','');url=item.findtext('link','');p=urlsplit(url)
            if p.scheme!='https' or p.netloc!=host or REJECT.search(title):continue
            # Short form is accepted only in a headline explicitly about the transfer portal.
            claim=CLAIM.replace('transfer portal', '(?:transfer )?portal') if re.search(r'\btransfer portal\b',title,re.I) else CLAIM
            desc=plain(item.findtext('description','')[:16000]).split('[…]',1)[0]
            for sentence in re.split(r'(?<=[.!?])\s+(?=[A-Z])|;',desc):
                sentence=re.sub(r'^After [^,]{1,160},\s*','',sentence,flags=re.I)
                if REJECT.search(sentence):continue
                for name,ids in names.items():
                    if len(ids)!=1:continue
                    # Bind the claim to its named subject; do not treat other names in the article as announcements.
                    if re.search(r'(?<!\w)'+re.escape(name)+r'\s+(?:reportedly\s+)?'+claim,sentence,re.I):
                        i=next(iter(ids)); found.setdefault(i,{'name':name,'id':i,'sources':set()})['sources'].add(p.scheme+'://'+p.netloc+p.path)
    return [{**x,'sources':sorted(x['sources'])} for x in sorted(found.values(),key=lambda y:y['name'])]

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--roster',type=Path,required=True);p.add_argument('--host',required=True);p.add_argument('feeds',type=Path,nargs='+');a=p.parse_args();print(json.dumps(replay([x.read_bytes() for x in a.feeds],json.loads(a.roster.read_text())['players'],a.host),indent=2))
