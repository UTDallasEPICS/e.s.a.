"""Build a portable, offline comparison report with blinded human-rating export."""
import itertools
import argparse
import csv
import html
import json
import random
import subprocess
import sys
from pathlib import Path
from benchmark import evaluate

METHODS = ['tfidf','coverage','jaccard','char-tfidf','haiku','jev','gemini']


def detailed_metrics(rows, labels):
    lookup = {(r['student_id'],r['project_id']):r for r in rows if not r['missing_skills']}
    matched = [(l,lookup[(l['student_id'],l['project_id'])]) for l in labels
               if (l['student_id'],l['project_id']) in lookup]
    ties = severe = reversed_severe = total = 0
    for (a,ra),(b,rb) in itertools.combinations(matched,2):
        if a['project_id'] != b['project_id'] or a['rating'] == b['rating']:
            continue
        total += 1
        delta = ra['score']-rb['score']
        tied = abs(delta)<1e-9
        ties += tied
        if abs(a['rating']-b['rating']) >= 2:
            severe += 1
            reversed_severe += not tied and delta*(a['rating']-b['rating'])<0
    return {'pairwise_ties':ties,'pairwise_tie_rate':ties/total if total else None,
            'large_gap_comparisons':severe,'large_gap_reversals':reversed_severe,
            'large_gap_reversal_rate':reversed_severe/severe if severe else None}


def build_report(data, rows, report):
    by_method = {m: [r for r in rows if r['method']==m] for m in METHODS}
    labels = data.get('labels', [])
    metrics = {}
    for method, selected in by_method.items():
        if not selected:
            metrics[method] = {'status': 'pending'}
            continue
        groups = {}
        for row in selected:
            if row['missing_skills']:
                continue
            groups.setdefault(row['student_id'], []).append(row['score'])
        ties = sum(sum(abs(v-max(values)) < 1e-8 for v in values)>1 for values in groups.values())
        metrics[method] = {'status':'evaluated', **evaluate(selected,labels),
                           'students':len(groups),'top_ties':ties, **detailed_metrics(selected,labels),
                           'per_project': {p['id']: {**evaluate([r for r in selected if r['project_id']==p['id']],labels), **detailed_metrics([r for r in selected if r['project_id']==p['id']],labels)} for p in data.get('projects',[])},
                           'elapsed_seconds':report['methods'][method].get('elapsed_seconds')}
    eligible = [(m,s['pairwise_agreement']) for m,s in metrics.items()
                if s.get('ranking_comparisons',0)>=20 and s.get('labeled_pairs',0)>=10]
    winner = None
    if len(eligible) == len(METHODS):
        eligible.sort(key=lambda v:v[1], reverse=True)
        if len(eligible)>1 and eligible[0][1]>eligible[1][1]:
            winner = eligible[0][0]
    return {'metrics':metrics,'provisional_leader':winner,
            'decision':'Provisional leader on this labeled sample only; not statistically established.' if winner else
            'No defensible winner yet. Add human ratings, resolve ties, and evaluate all candidates.',
            'scope':'Real anonymous student skill strings; SYNTHETIC project requirements. Preference overlap is not accuracy.'}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('input',type=Path)
    p.add_argument('--output-dir',type=Path,required=True)
    p.add_argument('--replay',type=Path)
    p.add_argument('--labels',type=Path,help='JSON array exported by the report')
    args=p.parse_args()
    data=json.loads(args.input.read_text())
    if args.labels:data['labels']=json.loads(args.labels.read_text())
    args.output_dir.mkdir(parents=True,exist_ok=True)
    prepared=args.output_dir/'corpus.json'
    prepared.write_text(json.dumps(data,indent=2)+'\n')
    command=[sys.executable,str(Path(__file__).with_name('benchmark.py')),str(prepared),'--output-dir',str(args.output_dir/'results'),'--methods',*METHODS]
    if args.replay:command+=['--replay',str(args.replay)]
    subprocess.run(command,check=True,stdout=subprocess.DEVNULL)
    report=json.loads((args.output_dir/'results/report.json').read_text())
    with (args.output_dir/'results/scores.csv').open() as f:rows=list(csv.DictReader(f))
    for r in rows:r['score']=float(r['score']);r['missing_skills']=r['missing_skills']=='True'
    summary=build_report(data,rows,report)
    (args.output_dir/'comparison.json').write_text(json.dumps(summary,indent=2)+'\n')
    # Embed JSON as data safely: skill text may contain HTML/script fragments.
    embedded=json.dumps({'data':data,'rows':rows,'summary':summary}).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
    page='''<!doctype html><meta charset="utf-8"><title>ESA skills benchmark demo</title>
<style>body{font:16px system-ui;max-width:1200px;margin:32px auto;padding:20px;color:#17283c}h1{color:#164b6e}table{border-collapse:collapse;width:100%;margin:20px 0}td,th{border:1px solid #cbd5df;padding:10px;text-align:left}aside{background:#fff1cf;padding:16px}button,select,input{font:inherit;padding:8px}article{padding:15px;background:#eef4f8;margin:12px 0}.muted{color:#53677b}</style>
<h1>ESA skill matching benchmark</h1><aside id="scope"></aside><h2>Comparison</h2><p id="decision"></p><div id="metrics"></div>
<details><summary>Inspect rankings — open after blind rating</summary><select id="student"></select><div id="ranking"></div></details>
<h2>Blind review</h2><p>Rate skill coverage before looking at rankings. 0: none; 1: related; 2: some direct coverage with gaps; 3: most requirements covered. Ratings stay in this page until exported. Save before closing.</p><button id="export">Export human ratings</button><div id="review"></div>
<script type="application/json" id="payload">PAYLOAD</script><script>
const {data,rows,summary}=JSON.parse(document.getElementById('payload').textContent);
const el=(tag,text)=>{let e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
document.getElementById('scope').textContent=summary.scope;
document.getElementById('decision').textContent=summary.decision;
const t=el('table');let tr=el('tr');['Method','Status','Human ranking agreement','Comparisons','Students with top ties'].forEach(s=>tr.append(el('th',s)));t.append(tr);
for(const [m,s] of Object.entries(summary.metrics)){tr=el('tr');[m,s.status,s.pairwise_agreement==null?'—':(100*s.pairwise_agreement).toFixed(1)+'%',s.ranking_comparisons??'—',s.top_ties??'—'].forEach(v=>tr.append(el('td',v)));t.append(tr)}document.getElementById('metrics').append(t);
const pct=v=>v==null?'—':(100*v).toFixed(1)+'%';
const section=el('section');section.append(el('h2','Ranking errors and ties'));section.append(el('p','Large-gap reversal: a student rated at least 2 points lower is scored higher for the same project. Ties are reported separately. Rates show counts because this sample is small.'));
const detail=el('table');let head=el('tr');['Method','Pairwise ties','Large-gap reversals'].forEach(v=>head.append(el('th',v)));detail.append(head);
for(const [m,s] of Object.entries(summary.metrics)){if(s.status!=='evaluated')continue;let row=el('tr');[m,`${s.pairwise_ties}/${s.ranking_comparisons} (${pct(s.pairwise_tie_rate)})`,`${s.large_gap_reversals}/${s.large_gap_comparisons} (${pct(s.large_gap_reversal_rate)})`].forEach(v=>row.append(el('td',v)));detail.append(row)}section.append(detail);
section.append(el('h2','Agreement by project'));const projectTable=el('table');head=el('tr');['Project','Method','Agreement','Comparisons','Large-gap reversals'].forEach(v=>head.append(el('th',v)));projectTable.append(head);
for(const [m,s] of Object.entries(summary.metrics)){for(const [project,v] of Object.entries(s.per_project||{})){let row=el('tr');[project,m,pct(v.pairwise_agreement),v.ranking_comparisons,`${v.large_gap_reversals}/${v.large_gap_comparisons}`].forEach(x=>row.append(el('td',x)));projectTable.append(row)}}section.append(projectTable);document.getElementById('metrics').after(section);
const select=document.getElementById('student');for(const s of data.students){let o=el('option',s.id);o.value=s.id;select.append(o)}
function render(){let dest=document.getElementById('ranking');dest.replaceChildren();const s=data.students.find(s=>s.id===select.value);dest.append(el('p','Skills: '+JSON.stringify(s.skills)));for(const method of Object.keys(summary.metrics)){let list=rows.filter(r=>r.student_id===s.id&&r.method===method).sort((a,b)=>b.score-a.score);dest.append(el('h3',method));dest.append(el('p',list.length?list.slice(0,3).map(r=>r.project_id+' ('+r.score.toFixed(3)+')').join(' · '):'Pending API results'))}}select.onchange=render;render();
const ratings=new Map((data.labels||[]).map(r=>[JSON.stringify([r.student_id,r.project_id]),r]));
let cases=[];for(const s of data.students)if(s.skills.length)for(const p of data.projects)cases.push([s,p]);
// Stable random order independent of predictions, capped for manageable review.
let seed=42;for(let i=cases.length-1;i>0;i--){seed=(seed*1664525+1013904223)>>>0;let j=seed%(i+1);[cases[i],cases[j]]=[cases[j],cases[i]]}
for(const [s,p] of cases.slice(0,60)){let a=el('article');a.append(el('p',s.id+': '+JSON.stringify(s.skills)));a.append(el('p',p.id+': '+JSON.stringify(p.skills)));let input=el('select');for(const v of ['',0,1,2,3]){let o=el('option',v===''?'Not rated':String(v));o.value=v;input.append(o)}let k=JSON.stringify([s.id,p.id]);if(ratings.has(k))input.value=ratings.get(k).rating;input.onchange=()=>{if(input.value==='')ratings.delete(k);else ratings.set(k,{student_id:s.id,project_id:p.id,rating:Number(input.value)})};a.append(input);document.getElementById('review').append(a)}
document.getElementById('export').onclick=()=>{let blob=new Blob([JSON.stringify([...ratings.values()],null,2)],{type:'application/json'});let a=el('a');a.href=URL.createObjectURL(blob);a.download='human-labels.json';a.click();URL.revokeObjectURL(a.href)};
</script>'''.replace('PAYLOAD',embedded)
    (args.output_dir/'report.html').write_text(page)
    print(json.dumps(summary,indent=2))

if __name__=='__main__':main()
