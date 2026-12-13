import json,csv,sys,datetime as dt,collections
name=sys.argv[1]
o=json.load(open(f'results/final_{name}.json')); t0=o['t0']
rows=list(csv.DictReader(open(f'results/final_{name}_bids.csv')))
P=lambda s:dt.datetime.fromisoformat(s.replace('+00','+00:00')).timestamp()*1000
dl=P(rows[0]['deadline']) if rows else None
amts=[float(r['amount']) for r in rows]; times=[P(r['created_at']) for r in rows]
inc=all(b>a for a,b in zip(amts,amts[1:]))
late=sum(1 for t in times if t>dl)
same=sum(1 for a,b in zip(rows,rows[1:]) if a['bidder_id']==b['bidder_id'])
bids=o['bids']; tries=len(bids); ok=sum(b['ok'] for b in bids)
reasons=collections.Counter(('Bid too low (price moved)' if b['msg'] and str(b['msg']).startswith('Bid at least') else str(b['msg'])[:60]) for b in bids if not b['ok'])
lat=sorted(b['ms'] for b in bids); q=lambda p:lat[min(len(lat)-1,int(len(lat)*p))] if lat else None
dlr=dl-t0
closed_but_sent_before=sum(1 for b in bids if not b['ok'] and 'closed' in str(b['msg']) and b['sent']<dlr)
last10=[b for b in bids if dlr-10000<=b['sent']<dlr]
cl=o['clock']; rtts=sorted(c['rtt'] for c in cl)
polls=o['labels'].get('live:public_bids',o['labels'].get('live:public_bids(top50)',{}))
print(json.dumps(dict(name=name,accepted_in_db=len(rows),attempts=tries,ok=ok,reasons=reasons.most_common(6),
  bid_ms_p50=q(.5),bid_ms_p95=q(.95),bid_ms_max=lat[-1] if lat else None,
  amounts_strictly_rising=inc,bids_after_deadline=late,same_bidder_twice_in_row=same,
  sent_before_deadline_but_rejected_closed=closed_but_sent_before,last10s_attempts=len(last10),last10s_ok=sum(b['ok'] for b in last10),
  clock_rtt_p50=rtts[len(rtts)//2] if rtts else None,clock_rtt_p95=rtts[int(len(rtts)*.95)] if rtts else None,
  poll_p50=polls.get('p50'),poll_p95=polls.get('p95'),poll_pages=polls.get('n')),indent=1))
