"""Independently solved corrections bound to the exact original stem/options/key.
Only the verified alternative is corrected; missing or ambiguous options stay held.
"""
import hashlib
import json

def content_hash(stem,options,key):
    return hashlib.sha256(json.dumps([stem,options,key],ensure_ascii=False,sort_keys=True).encode()).hexdigest()

CORRECTIONS = {
"2ea325b71ae54931990c96d59f84cdf7c153154acdd8e2d4f7d2bb5d9ee05bc3":("B","-125 - (-75) + 50 = -125 + 75 + 50 = 0."),
"e176427e00c633d6752e8b533dab3b74f9d894d565b7c7274925cdf1ffb18d17":("D","Dahulukan pembagian dan perkalian: -14 + (-6) - (-10) = -10."),
"3546eb2b5f1c549de31f4ca0ee6bc594a537c938947d4c90ba06cb31aa8b5a17":("A","125 ÷ (-5) - 15 × (-4) + 8 = -25 + 60 + 8 = 43."),
"4bae6e622217ef15f9bc695b534b46e2661c6ab13bbb5144f87e02a3dd17391d":("A","Kalikan kedua ruas dengan 12: 4(y+1) - 3(y-2) = 12, sehingga y + 10 = 12 dan y = 2."),
"01d6122c712c327925e4596a4b7265a8cd58d41a3b6329cfcba127abf5360abc":("A","5x - 10 - 4x - 2 = 3x - 12; x - 12 = 3x - 12; maka x = 0."),
"48f40cf790028a6cd4b23ccd7784ebef1ebbeae790d8e56fc4a7a208c309aace":("D","(5^4 × 5^(-3)) ÷ 5^2 = 5^(4-3-2) = 5^(-1) = 1/5."),
"6e8c58fd8c1794dd8579114b9be94042d73b9016f7918bdb8d94b524bfbd78b9":("C","Antiturunannya x^3 - 3x^2. Nilai pada 2 = -4 dan pada -1 = -4; selisihnya 0."),
}

# Item-level curriculum review, not a blanket topic rename. Preserve source
# provenance and the verified answer; a changed source must be reviewed again.
CLASSIFICATION_CORRECTIONS = {
    ("19ORjKury90FBZ3wfut4r1NWZ1BviT-aI", 7): {
        "id": "98dfb4b6beeb95dbf16e5d15e1d1eeb4",
        "hash": "d9ad3dde33808a14e5928898d0016c925b3fbb2de4bd76920cd61b4630fb0b8d",
        "before": {"subject": "Matematika", "level": "SD", "grade": 4,
                   "grades": [4], "chapter": "Matematika"},
        "after": {"chapter": "Pecahan"},
    },
    ("1tt-9Xuv6FmrX743c49d7ekJW6AKyVIy1", 40): {
        "id": "08f586db72472049ef0f67e9feffc8ac",
        "hash": "9931406dbe275fa80089da0b74d4b30a376bed23a0cdf5608867d0b81d050672",
        "before": {"subject": "Matematika", "level": "SMP", "grade": 8,
                   "grades": [8, 9], "chapter": "Sistem Persamaan Linear Dua Variabel"},
        "after": {"level": "SMA", "grade": 10, "grades": [10],
                  "chapter": "Sistem Persamaan Linear Tiga Variabel"},
    },
}


def apply_classification_correction(question):
    """Apply only an exact, already verified item; otherwise flag for review."""
    rule = CLASSIFICATION_CORRECTIONS.get((question.get("source_file_id"), question.get("source_number")))
    if rule is None:
        return None
    if (question.get("id") != rule["id"] or question.get("validation_status") != "VERIFIED"
            or any(question.get(k) != v for k, v in rule["before"].items())
            or content_hash(question.get("question"), question.get("options"), question.get("correct_answer")) != rule["hash"]):
        return "review_required"
    question.update(rule["after"])
    question["validation_notes"] = sorted(set(question.get("validation_notes", [])) | {"classification_review:exact_item"})
    return "corrected"
