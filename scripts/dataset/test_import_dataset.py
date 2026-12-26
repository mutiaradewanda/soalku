import unittest
from import_dataset import math_review, parse_file, deduplicate

class DatasetValidation(unittest.TestCase):
    def test_math_keys_are_independently_checked(self):
        opts={"A":"8","B":"14","C":"10","D":"6"}
        self.assertEqual(math_review("Hasil dari 2 + 3 x 4 adalah ...",opts,"B"),"verified")
        self.assertEqual(math_review("Hasil dari 2 + 3 x 4 adalah ...",opts,"A"),"math_key_mismatch_or_ambiguous")
        self.assertIsNone(math_review("Nilai z dari sistem persamaan x+y=4 dan x-y=2 adalah...",opts,"A"))
    def test_extraction_with_four_sma_choices_and_multi_grade(self):
        meta={"id":"test","title":"Matematika - SMA Kelas 10 - Aritmetika.docx","level":"SMA","folder":"Kelas 10-12","mime":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
        rows,_=parse_file(meta,{"text":"1. Hasil dari 2 + 3 x 4 adalah ...\nA. 8\nB. 14\nC. 10\nD. 6\nKunci: B"})
        self.assertEqual(rows[0]["status"],"VERIFIED")
        self.assertEqual(rows[0]["question"]["grades"],[10,11,12])
        self.assertEqual(len(rows[0]["question"]["options"]),4)
    def test_missing_document_is_quarantined(self):
        meta={"id":"test2","title":"Bahasa Inggris.docx","level":"SD","folder":"Kelas 4","mime":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
        rows,_=parse_file(meta,{"text":"No recognizable choices here."})
        self.assertEqual(rows[0]["status"],"QUARANTINE")
        self.assertIn("unparsed_document",rows[0]["reasons"])
    def test_conflicting_duplicates_are_never_published(self):
        a={"id":"a","status":"STRUCTURE_VALID","reasons":[],"question":{"id":"a","level":"SMA","subject":"IPA","question":"Apa ini?","options":{"A":"satu","B":"dua","C":"tiga","D":"empat"},"correct_answer":"A","grades":[10]}}
        import copy
        b=copy.deepcopy(a);b["id"]="b";b["question"]["id"]="b";b["question"]["correct_answer"]="B"
        deduplicate([a,b]);self.assertEqual([a["status"],b["status"]],["QUARANTINE","QUARANTINE"])
if __name__=="__main__":unittest.main()
