import unittest
from unittest.mock import patch
from academic_corrections import content_hash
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
    def test_reviewed_classification_is_exact_and_preserves_provenance(self):
        meta={"id":"classification-fixture","title":"Matematika - SMP Kelas 8-9 - Sistem Persamaan Linear Dua Variabel.docx","level":"SMP","folder":"Kelas 8-9","mime":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
        record={"text":"1. Pada sistem persamaan x + y + z = 12, x + y = 7, dan x - y = 1, nilai z adalah...\nA. 2\nB. 3\nC. 4\nD. 5\nKunci: D"}
        original=parse_file(meta,record)[0][0]["question"]
        self.assertEqual(original["validation_status"],"VERIFIED")
        rule={"id":original["id"],"hash":content_hash(original["question"],original["options"],original["correct_answer"]),
              "before":{"subject":"Matematika","level":"SMP","grade":8,"grades":[8,9],"chapter":"Sistem Persamaan Linear Dua Variabel"},
              "after":{"level":"SMA","grade":10,"grades":[10],"chapter":"Sistem Persamaan Linear Tiga Variabel"}}
        with patch("academic_corrections.CLASSIFICATION_CORRECTIONS",{(meta["id"],1):rule},create=True):
            corrected=parse_file(meta,record)[0][0]
            self.assertEqual(corrected["status"],"VERIFIED")
            for key,value in rule["after"].items(): self.assertEqual(corrected["question"][key],value)
            for key in ("id","question","options","correct_answer","source_title","source_folder","source_file_id","source_number"):
                self.assertEqual(corrected["question"][key],original[key])
            self.assertIn("classification_review:exact_item",corrected["question"]["validation_notes"])
            changed=parse_file(meta,{"text":record["text"].replace("A. 2","A. 1")})[0][0]
            self.assertEqual(changed["status"],"QUARANTINE")
            self.assertIn("classification_review_required",changed["reasons"])
            mismatched=parse_file({**meta,"title":meta["title"].replace("Dua Variabel","Lainnya")},record)[0][0]
            self.assertEqual(mismatched["status"],"QUARANTINE")
            self.assertIn("classification_review_required",mismatched["reasons"])
            unrelated=parse_file({**meta,"id":"unrelated"},record)[0][0]
            self.assertEqual(unrelated["status"],"VERIFIED")
            self.assertEqual(unrelated["question"]["level"],"SMP")
    def test_sd_fraction_classification_preserves_grade_and_verified_answer(self):
        meta={"id":"19ORjKury90FBZ3wfut4r1NWZ1BviT-aI","title":"Matematika.docx","level":"SD","folder":"Kelas 4","mime":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
        preamble="\n".join(f"Hasil dari {i} + 1 adalah ...\nA. {i+1}\nB. {i+2}\nC. {i+3}\nD. {i+4}\nKunci: A" for i in range(1,7))
        record={"text":preamble+"\nHasil dari 1/2 + 1/4 adalah ...\nA. 2/6\nB. 3/4\nC. 2/4\nD. 1/8\nKunci: B"}
        rows,_=parse_file(meta,record)
        target=rows[6]["question"]
        self.assertEqual(target["id"],"98dfb4b6beeb95dbf16e5d15e1d1eeb4")
        self.assertEqual(rows[6]["status"],"VERIFIED")
        self.assertEqual((target["level"],target["grade"],target["grades"],target["chapter"],target["correct_answer"]),("SD",4,[4],"Pecahan","B"))
        self.assertEqual(len(target["options"]),4)
        self.assertTrue(all(row["question"]["chapter"]=="Matematika" for row in rows[:6]))
        changed=parse_file(meta,{"text":record["text"].replace("D. 1/8","D. 1/9")})[0][6]
        self.assertEqual(changed["status"],"QUARANTINE")
        self.assertIn("classification_review_required",changed["reasons"])
if __name__=="__main__":unittest.main()
