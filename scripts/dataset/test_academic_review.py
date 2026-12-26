import unittest
from academic_review import review
from academic_corrections import content_hash,CORRECTIONS
from import_dataset import parse_file
from scheduled_sync import stage_candidates, revision, scan

class AcademicReview(unittest.TestCase):
    def test_fraction_equivalence_ambiguous(self):
        self.assertEqual(review("Hasil dari 2/3 dikali 3/4 adalah...",{"A":"5/7","B":"1","C":"6/12","D":"1/2"},"D")[0],"math_key_mismatch_or_ambiguous")
    def test_fraction_division_grouped(self):
        self.assertEqual(review("Hasil dari 3/4 dibagi 1/2 adalah...",{"A":"3/2","B":"1/2","C":"2/3","D":"3/8"},"A")[0],"verified")
    def test_polynomial_integral(self):
        opts={"A":"-4","B":"-6","C":"0","D":"4"}
        self.assertEqual(review("Nilai dari ∫ dari -1 sampai 2 (3x^2 - 6x) dx adalah...",opts,"C")[0],"verified")
        self.assertEqual(review("Nilai dari ∫ dari -1 sampai 2 (3x^2 - 6x) dx adalah...",opts,"B")[0],"math_key_mismatch_or_ambiguous")
    def test_correction_exact_hash(self):
        opts={"A":"-100","B":"0","C":"100","D":"-150"}
        q="Hasil dari -125 - (-75) + 50 adalah..."
        self.assertEqual(CORRECTIONS[content_hash(q,opts,"A")][0],"B")
        self.assertNotIn(content_hash(q.replace("50","51"),opts,"A"),CORRECTIONS)
    def test_ingestion_never_auto_publishes(self):
        meta={"id":"test","title":"Matematika.docx","level":"SD","folder":"Kelas 4","mime":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
        rows,_=stage_candidates(meta,{"text":"1. Hasil dari 2 + 3 x 4 adalah...\nA. 8\nB. 14\nC. 10\nD. 6\nKunci: B"})
        self.assertEqual(rows[0]["status"],"QUARANTINE")
        self.assertEqual(rows[0]["question"]["candidate_validation_status"],"VERIFIED")
    def test_revision_changes_when_moved(self):
        a={"id":"x","modified":"m","version":"1","title":"a","folder":"Kelas 4","mime":"application/pdf"}
        self.assertNotEqual(revision(a),revision({**a,"folder":"Kelas 5"}))
    def test_incomplete_scan_refused(self):
        class Fake:
            def files(self):return self
            def list(self,**kw):return self
            def execute(self):return {"incompleteSearch":True,"files":[]}
        with self.assertRaises(RuntimeError):scan(Fake())
    def test_missing_context_remains_private(self):
        meta={"id":"test","title":"Bahasa Indonesia.docx","level":"SD","folder":"Kelas 4","mime":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
        rows,_=parse_file(meta,{"text":"1. Apa makna kalimat tersebut?\nA. Satu\nB. Dua\nC. Tiga\nD. Empat\nKunci: A"})
        self.assertEqual(rows[0]["status"],"QUARANTINE")
if __name__=="__main__":unittest.main()
