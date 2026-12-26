import unittest
from unittest.mock import patch
from academic_corrections import content_hash
from import_dataset import parse_file
from manual_review import REVIEWED, CONTEXT_REVIEWED

class ExactManualReview(unittest.TestCase):
    meta={"id":"review-test","title":"Informatika - SMA Kelas 10 - Dasar.docx","level":"SMA","folder":"Kelas 10","mime":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
    options={"A":"Keyboard","B":"Monitor","C":"Printer","D":"Speaker"}
    stem="Manakah perangkat input?"
    def item(self, stem=None, key="A"):
        return {"text":f"1. {stem or self.stem}\n"+"\n".join(f"{k}. {v}" for k,v in self.options.items())+f"\nKunci: {key}"}
    def test_review_bound_to_exact_content(self):
        ident=(self.meta["id"],1,content_hash(self.stem,self.options,"A"))
        with patch("import_dataset.MANUAL_REVIEWED",{ident:("A","Keyboard menerima masukan.")}):
            r=parse_file(self.meta,self.item())[0][0]
            self.assertEqual(r["status"],"VERIFIED")
            self.assertEqual(r["question"]["explanation"],"Keyboard menerima masukan.")
            self.assertEqual(parse_file(self.meta,self.item("Manakah perangkat output?"))[0][0]["status"],"STRUCTURE_VALID")
            self.assertEqual(parse_file(self.meta,self.item(key="B"))[0][0]["status"],"STRUCTURE_VALID")
    def test_ambiguous_review_is_held(self):
        ident=(self.meta["id"],1,content_hash(self.stem,self.options,"A"))
        with patch("import_dataset.MANUAL_REVIEWED",{ident:(None,"Ambiguous.")}):
            r=parse_file(self.meta,self.item())[0][0]
            self.assertEqual(r["status"],"QUARANTINE")
            self.assertIn("academic_manual_revision_required",r["reasons"])
    def test_manual_review_cannot_bypass_unknown_grade(self):
        ident=(self.meta["id"],1,content_hash(self.stem,self.options,"A"))
        no_grade={**self.meta,"title":"Informatika.docx","folder":"SMA"}
        with patch("import_dataset.MANUAL_REVIEWED",{ident:("A","Keyboard menerima masukan.")}):
            r=parse_file(no_grade,self.item())[0][0]
            self.assertEqual(r["status"],"QUARANTINE")
            self.assertIn("unknown_grade",r["reasons"])
    def test_v3_ledger_has_review_and_hold(self):
        self.assertEqual(len(REVIEWED),150)
        self.assertEqual(sum(a is None for a,_ in REVIEWED.values()),21)
        self.assertEqual(len(CONTEXT_REVIEWED),4)
if __name__=="__main__": unittest.main()
