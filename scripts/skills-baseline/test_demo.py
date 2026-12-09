import unittest
from demo import build_report, METHODS

class DemoTests(unittest.TestCase):
    def test_no_winner_without_labels(self):
        result=build_report({'labels':[]},[],{'methods':{}})
        self.assertIsNone(result['provisional_leader'])
        self.assertTrue(all(m['status']=='pending' for m in result['metrics'].values()))

    def test_missing_api_results_prevent_overall_winner(self):
        labels=[{'student_id':str(i),'project_id':'p','rating':i%4} for i in range(12)]
        rows=[{**r,'method':'tfidf','score':r['rating']/3,'missing_skills':False} for r in labels]
        result=build_report({'labels':labels},rows,{'methods':{'tfidf':{}}})
        self.assertIsNone(result['provisional_leader'])
        self.assertEqual(result['metrics']['tfidf']['pairwise_agreement'],1)

class DetailTests(unittest.TestCase):
    def test_reversals_ties_and_project_isolation(self):
        from demo import detailed_metrics
        labels=[{'student_id':'a','project_id':'p','rating':3},
                {'student_id':'b','project_id':'p','rating':0},
                {'student_id':'c','project_id':'other','rating':0}]
        rows=[{**r,'score':v,'missing_skills':False} for r,v in zip(labels,[0,1,1])]
        result=detailed_metrics(rows,labels)
        self.assertEqual(result['large_gap_comparisons'],1)
        self.assertEqual(result['large_gap_reversals'],1)
        rows[0]['score']=1
        result=detailed_metrics(rows,labels)
        self.assertEqual(result['pairwise_tie_rate'],1)
        self.assertEqual(result['large_gap_reversals'],0)
        self.assertIsNone(detailed_metrics([],labels)['large_gap_reversal_rate'])
