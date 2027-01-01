import unittest
import csv
import json
import os
import tempfile
from pathlib import Path
from unittest.mock import patch
from validate_academic_ai import preflight, blind_input, reconcile, parse_answer, select_pilot, main


def fixture(status='STRUCTURE_VALID', **overrides):
    payload={'id':'fixture','level':'SMA','grade':10,'subject':'Matematika','chapter':'Aritmetika','question':'Hasil dari 2 + 2 adalah','options':{'A':'4','B':'3','C':'5','D':'6'},'correct_answer':'A','explanation':'secret source key','validation_notes':[]}
    payload.update(overrides)
    return {'id':'fixture','status':status,'payload':payload,'reasons':[]}

class ValidatorTest(unittest.TestCase):
    def test_no_key_or_explanation_in_blind_request(self):
        item=fixture(); request,mapping=blind_input(item,True)
        self.assertNotIn('correct_answer',request);self.assertNotIn('explanation',request)
        self.assertNotEqual(mapping['A'],'A');self.assertEqual(set(mapping.values()),{'A','B','C','D'})
    def test_quarantine_and_missing_context_not_sent(self):
        self.assertEqual(preflight(fixture('QUARANTINE'))[0],'HOLD_SOURCE')
        self.assertEqual(preflight(fixture(question='Perhatikan gambar di bawah ini.'))[0],'HOLD_SOURCE')
        self.assertEqual(preflight(fixture(grade=None))[0],'HOLD_SOURCE')
        self.assertEqual(preflight(fixture(question='Hubungi person@example.com untuk soal'))[0],'HOLD_SOURCE')
        self.assertEqual(preflight(fixture(options={'A':'4','B':'4','C':'3'}))[0],'HOLD_SOURCE')
    def test_answer_validation_and_mapping(self):
        request,mapping=blind_input(fixture(),True)
        answer=dict(request_id=request['request_id'],selected='D',answerable=True,unique_answer=True,grade_fit=True,needs_context=False,needs_expert=False,explanation='2+2=4',issues=[])
        self.assertEqual(parse_answer(answer,request,mapping)['selected'],'A')
        with self.assertRaises(ValueError):parse_answer(dict(answer,request_id='wrong'),request,mapping)
        with self.assertRaises(ValueError):parse_answer(dict(answer,selected='Z'),request,mapping)
        with self.assertRaises(ValueError):parse_answer(dict(answer,unique_answer='true'),request,mapping)
    def test_no_automatic_publish_even_when_both_agree(self):
        a={'selected':'A','answerable':True,'unique_answer':True,'grade_fit':True,'needs_context':False,'needs_expert':False,'issues':[]}
        self.assertEqual(reconcile(fixture(),a,a),'AI_MATCH_REVIEW')
        self.assertEqual(reconcile(fixture(),dict(a,selected='B'),dict(a,selected='B')),'KEY_CONFLICT')
        self.assertEqual(reconcile(fixture(),a,dict(a,selected='B')),'AMBIGUOUS')
        self.assertEqual(reconcile(fixture(),a,dict(a,needs_context=True)),'HOLD_SOURCE')
    def test_pilot_excludes_quarantine_and_caps(self):
        self.assertEqual(len(select_pilot([fixture(),fixture('QUARANTINE')],1)),1)

    def test_small_pilot_balances_levels_and_reserves_verified_controls(self):
        items=[]
        for level,grade in [('SD',4),('SMP',7),('SMA',10)]:
            for i in range(12):
                item=fixture(level=level,grade=grade,subject=f'Subject {i}',question=f'Example question {i}?')
                item['id']=item['payload']['id']=f'{level}-candidate-{i}'
                items.append(item)
            control=fixture('VERIFIED',level=level,grade=grade,subject='Control',question='Reviewed example?')
            control['id']=control['payload']['id']=f'{level}-control'
            items.append(control)
        sample=select_pilot(items,20)
        self.assertEqual(len(sample),20)
        self.assertEqual(len({item['id'] for item in sample}),20)
        counts={level:sum(i['payload']['level']==level for i in sample) for level in ('SD','SMP','SMA')}
        self.assertLessEqual(max(counts.values())-min(counts.values()),1)
        self.assertEqual({i['payload']['level'] for i in sample if i['status']=='VERIFIED'},{'SD','SMP','SMA'})
        self.assertEqual(sum(i['status']=='STRUCTURE_VALID' for i in sample),17)
        self.assertEqual([i['id'] for i in sample],[i['id'] for i in select_pilot(list(reversed(items)),20)])

    def test_tiny_pilot_prioritizes_candidates_and_redistributes_unused_slots(self):
        items=[]
        for level,grade,status in [('SD',4,'STRUCTURE_VALID'),('SMP',7,'STRUCTURE_VALID'),('SMA',10,'STRUCTURE_VALID'),('SMA',10,'VERIFIED')]:
            item=fixture(status,level=level,grade=grade)
            item['id']=item['payload']['id']=f'{level}-{status}'
            items.append(item)
        selected=select_pilot(items,3)
        self.assertEqual({i['payload']['level'] for i in selected},{'SD','SMP','SMA'})
        self.assertTrue(all(i['status']=='STRUCTURE_VALID' for i in selected))
        self.assertEqual(len(select_pilot(items,10)),4)

    def test_mock_pilot_runs_twice_and_never_publishes(self):
        with tempfile.TemporaryDirectory() as directory:
            inp=Path(directory)/'source.csv';out=Path(directory)/'out';item=fixture()
            with inp.open('w',newline='') as file:
                w=csv.DictWriter(file,fieldnames=['id','status','payload','reasons']);w.writeheader();w.writerow(dict(item,payload=json.dumps(item['payload']),reasons='[]'))
            def fake(req,reverse,key,model):
                self.assertNotIn('correct_answer',req);self.assertNotIn('explanation',req)
                selected=next(k for k,v in req['options'].items() if v=='4')
                return dict(request_id=req['request_id'],selected=selected,answerable=True,unique_answer=True,grade_fit=True,needs_context=False,needs_expert=False,explanation='2+2=4',issues=[])
            with patch.dict(os.environ,{'GEMINI_API_KEY':'fixture-not-real'}),patch('sys.argv',['validate','--input',str(inp),'--output',str(out),'--execute','--model','fixture-model','--limit','1']),patch('validate_academic_ai.call_gemini',side_effect=fake) as api,patch('validate_academic_ai.time.sleep'):
                main();self.assertEqual(api.call_count,2)
            row=json.loads((out/'pilot.jsonl').read_text());self.assertEqual(row['decision'],'AI_MATCH_REVIEW');self.assertEqual(row['answers'][0]['selected'],row['answers'][1]['selected']);self.assertEqual(row['original_status'],'STRUCTURE_VALID')
            self.assertEqual({x.name for x in out.iterdir()},{'preflight.jsonl','pilot.jsonl'})
