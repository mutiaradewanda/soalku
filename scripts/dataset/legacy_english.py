"""Recover an explicitly headed legacy English source with unlabeled choices.

The answer label AND repeated answer text must agree. Reviews are bound to the
exact source text so later edits cannot silently inherit decisions.
"""
import hashlib
import re
import unicodedata

def normalize(text):
    return " ".join(unicodedata.normalize("NFKC",text).casefold().replace("’","'").split())
def digest(stem,opts,key):
    return hashlib.sha256("\x1f".join([normalize(stem),*[normalize(opts[k]) for k in "ABCD"],key]).encode()).hexdigest()
def extract(text):
    # Each grade heading has a matching explicit "kelas N"; questions are
    # numbered 1-5 and exactly four trailing nonblank option lines.
    headers=list(re.finditer(r"(?mi)^5[^\n]*bahasa inggris[^\n]*kelas\s+([1-6])\b[^\n]*$",text))
    if [int(h[1]) for h in headers]!=list(range(1,7)):return []
    rows=[]
    for i,h in enumerate(headers):
        chunk=text[h.end():headers[i+1].start() if i+1<len(headers) else len(text)]
        starts=list(re.finditer(r"(?m)^([1-5])\.\s*",chunk))
        if [int(m[1]) for m in starts]!=list(range(1,6)):return []
        for j,m in enumerate(starts):
            body=chunk[m.end():starts[j+1].start() if j+1<len(starts) else len(chunk)]
            key=re.search(r"(?mi)^Kunci jawaban:\s*\(([A-D])\)\.\s*(.+?)\s*$",body)
            if not key:return []
            lines=[line.strip() for line in body[:key.start()].splitlines() if line.strip()]
            if len(lines)<5:return []
            stem="\n".join(lines[:-4]);opts=dict(zip("ABCD",lines[-4:]));k=key[1]
            if normalize(opts[k]).replace(" ","").rstrip("?!.")!=normalize(key[2]).replace(" ","").rstrip("?!."):return []
            rows.append((int(h[1]),int(m[1]),stem,opts,k))
    return rows

# Independently reviewed exact stem, choices and source key. Changed text
# requires re-review. Some grammatically ambiguous or nonspecific prompts remain held.
REVIEWED = {
"2b87b1d510783a2b705c2bbf44b6ac24fad1bea0d4cfe45a4739de212dcb9579":("Merah means red.",None),
"c571214c62a8b035d33fb2687b84f404784daa71bf8a107483ac9b6851f54e2f":("Saturday follows Friday in the days of the week.",None),
"5a92082c2385877cb2d35446a976e2bb5a274cac4b11b45392faf7e876a27154":("Sepeda means bicycle.",None),
"46a9a699770fee6fae6aa6eeced53778b60c45a8ec00c9eb744f7cd4222e5b5a":("Wood means kayu.","Wood in Indonesian is…"),
"b7bab21dd07aec004bc9d69b2195c172109be929ab6b0c7998528c709fc438bc":("The letters form the correctly spelled color black.",None),
"467486e8997ab2590cb8f1e27fded19fc1725a93cecf5954efdde2de3f9622f0":("A pilot flies an airplane.","My father is a …\nHe flies a plane."),
"3c45db4b32a054a9e928908a7083e18198c0cdb6d36d60fda400aa190ba89dfb":("The third-person singular pronoun she takes is.",None),
"7f5505ce2677d9fbb2566b5b698a0bba858d1935e2a30562173e30768c902a95":("The short answer to Do you…? uses do.",None),
"e61ff84064c495997ce574722aa8569eba49114a0f6b8f73f34321b4e6c0ef72":("The singular demonstrative that takes is.",None),
"508fdc6f8f072379c57088bdba8c427060486f28022bd153444762a10670f937":("Coffee is a drink; the other options are not beverages.",None),
"46be5b61774a91b92ccc4c24ebba5057c1f63d95be632bd34b77491b2359f6cd":("A librarian typically works in a library.",None),
"6e1e663f52116e93ff2adad650157d78f3bcbc60c325a229f96a27c705865a33":("The plus operator denotes addition, and 10 + 5 equals 15.",None),
"98d5186592417ecc964c66ca4e8f3633114ab47713c4128610188976fa6b47b6":("I'm fine too responds appropriately to a greeting and follow-up question.",None),
"88e73e98dc68ce0c1b02649e2d0e4bafc6d4d685bc2f47b20359c9c8d58038f4":("Goodbye is the conventional farewell.",None),
"e9f361bed79ecbc8af4228a2f046696230e38622022474987cd3adc4f4c90cfe":("An age of ten years answers How old are you?",None),
"d95d891e90948e16cc110cee65df4164ac802b861e4d1bc5670a43eebd969de0":("See you tomorrow means sampai jumpa besok.","“See you tomorrow” in Indonesian is…"),
"61ad97a340c393c1b22d709e592803e9b07ad38cd039af99a702015bd27dfb08":("A passenger boards a train at a rail station.",None),
"615e88b3b128693015f0b33c0e180588ca55425ce5c99109c4833828735a64a6":("Send is the conventional verb meaning to transmit an email.",None),
"603244ac8cc4184e1c11551c0ff0860c358cd5263d9b0c0337c7efd513bc9da0":("The proper geographical name is Mount Everest.",None),
"d30351ef99b89dc77494626047b990d720b754473ae655d444a362f956fe6880":("The third-person singular she takes has to express possession.",None),
"bd9c9d37b8fdca3f74286d204508bb200d674c0d356f53ab1f30104695bcfaa7":("May I is a polite request for permission to borrow an item.",None),
"1015bc19325298a5a176c7d4670c67eb6edad78d47fa6047e735eca6a7833d3b":("A ship is the sea transport option associated with a harbor.",None),
"0ef8d18c6fa5b68b9374eca511256bb553b7a1f93f70e836e6ade27fffbfe560":("Sure is an affirmative response to a request for help.",None),
}
HELD = {
"1846336f7b1588426af365a04c1c55c552f78ee399276e55ff84034923ee57a5":"incomplete_grammar",
"dadb7c10b67802df48d7c2b45b54a6edf91b173e9b0ac2ac95edec6741e256ec":"ambiguous_nurse_workplace",
"a5adb520e9f7979eb1c4a98838a397db1fd6060eac76c573ea9adc8090012155":"spelling_and_context_ambiguity",
"d5efaed2f3edb6ded96ed6a7da72b8461ce63222813b02a04c8c74a1b70e269b":"overlapping_mouth_tongue_options",
"075d6acb44cdca448844400b15ed957ebd626e4d16103af4423b9492a24a3fe6":"malformed_stem",
"7aa258c1df1821ec62e76793485984492758e372a3f11c7c193a8df6ce53dda7":"insufficient_context_multiple_locations",
"e73c9e42930ccf74d104a5ba6ed30a53c83a0f95973e56a3e46b0ec373af6e77":"grammatical_and_context_ambiguity",
}
